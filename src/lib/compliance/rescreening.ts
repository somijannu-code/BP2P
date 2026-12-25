// =============================================================================
// Phase 93: checking every customer again against the sanctions lists.
// - Due when the lists have changed since the last finished run, or 20 days after it started. The job runs weekly, so
//   that means day 21, with one spare week before the 30-day limit.
// - A run finishes only when everyone was checked. Until then it stays open and the 30 days keep counting.
// - A name with letters the lists can't be compared with goes to the same two people.
// - Uses the existing engine. If a list is missing or older than a day the run stops: nobody is counted as checked.
// - One result per customer per run, each saved with its review case in one transaction, so a stopped run carries on
//   where it left off and nobody is checked twice for the same run.
// - Never clears a hit, never blocks anyone and never messages a customer. A possible match opens (or adds to) the
//   existing SANCTIONS_POTENTIAL_MATCH compliance case; a second person decides it.
// - Politically exposed persons: no list is connected, so a repeat check would only repeat what the customer declared.
//   The KYC refresh asks them again instead.
// =============================================================================
import crypto from 'crypto';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { AmlComplianceEngine, EMPTY_LIST_CHECKSUM } from './screening';
import { MakerCheckerEngine } from './maker-checker';
import { normalizeName, unreadableName } from './un-sanctions-refresh';
import { NAME_MATCHING_VERSION } from './name-variants';
import { assessAndSaveRisk } from './customer-risk';
import { inTx } from '@/lib/staff/tx';
import { formatIndiaDate } from '@/lib/ui/format';
import { indiaDate } from '@/lib/time/india-date';

export const CUSTOMER_RESCREENING_JOB = 'CUSTOMER_RESCREENING';
export const RESCREENING_MAX_DAYS = 30;
const RERUN_AFTER_DAYS = 20;
const LEASE_MINUTES = 10;
const BATCH = 50;
const BUDGET_MS = 4 * 60_000;
const SOURCES = ['UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA'];
const LIST_NAMES: Record<string, string> = {
  UNSC_1267: 'UN list (ISIL and Al-Qaida)', UNSC_1988: 'UN list (Taliban)', UNSC_1718: 'UN list (DPRK)', UNSC_OTHER: 'UN list (other)', MHA_UAPA: 'Home Ministry list (UAPA)',
};
export const listName = (code: string) => LIST_NAMES[code] || 'Sanctions list';

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Customers with a relationship to screen: blocked and suspended accounts are still customers. */
const CUSTOMERS = `p.participant_type <> 'EMPLOYEE' AND p.status IN ('ACTIVE', 'SUSPENDED', 'BLOCKED')`;

type Db = Pick<DatabaseClient, 'query'>;

export async function rescreeningSchemaReady(db?: Db): Promise<boolean> {
  const c = db || (await PostgresConnectionManager.getClient());
  return Boolean((await c.query<any>(`SELECT to_regclass('public.customer_rescreening_runs') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

export interface ListState { key: string; version: string; problem: string | null; neverLoaded: boolean; sources: Array<{ name: string; version: string; refreshedAt: string | null; ok: boolean }> }

/** What the lists look like now, and why customers can't be checked against them, if they can't. */
export async function listState(db: Db, now = new Date()): Promise<ListState> {
  const rows = (await db.query<any>(
    `SELECT source_code, version_tag, sha256_checksum, refresh_status, last_refreshed_at,
            EXISTS (SELECT 1 FROM aml_sanctions_entries e WHERE e.source_code = aml_screening_sources.source_code) AS has_entries
       FROM aml_screening_sources WHERE source_code = ANY($1::text[]) ORDER BY source_code;`,
    [SOURCES]
  )).rows;
  const sources = SOURCES.map((code) => {
    const r = rows.find((x) => x.source_code === code);
    // Migration 008 stamped every list as loaded without loading it. No entries means not loaded, whatever the date says.
    const at = r?.last_refreshed_at && r.has_entries && String(r.sha256_checksum).trim() !== EMPTY_LIST_CHECKSUM ? new Date(r.last_refreshed_at) : null;
    return { code, name: listName(code), version: at ? String(r.version_tag) : 'not loaded', refreshedAt: at?.toISOString() || null, ok: Boolean(r && r.refresh_status === 'ACTIVE' && at && now.getTime() - at.getTime() <= 86_400_000) };
  });
  const bad = sources.filter((s) => !s.ok);
  return {
    key: sha([NAME_MATCHING_VERSION, ...rows.map((r) => `${r.source_code}:${r.sha256_checksum}`)].join('|')),
    version: [...new Set(sources.map((s) => s.version))].join(', ').slice(0, 200),
    neverLoaded: bad.some((s) => !s.refreshedAt),
    problem: bad.length
      ? `Not up to date: ${bad.map((s) => `${s.name}${s.refreshedAt ? `, last loaded ${formatIndiaDate(s.refreshedAt)}` : ', not loaded'}`).join('; ')}. A list must have been loaded in the last 24 hours.`
      : null,
    sources: sources.map(({ name, version, refreshedAt, ok }) => ({ name, version, refreshedAt, ok })),
  };
}

const tooOld = (run: { started_at: unknown }, now: Date) => now.getTime() - new Date(run.started_at as string).getTime() >= RERUN_AFTER_DAYS * 86_400_000;

async function lastCompleted(db: Db) {
  return (await db.query<any>(`SELECT * FROM customer_rescreening_runs WHERE status = 'COMPLETED' ORDER BY id DESC LIMIT 1;`)).rows[0] || null;
}

/** Finds the run to carry on with, or starts one if a check is due. Null when nothing is due. */
async function claimRun(list: ListState, now: Date): Promise<any | 'BUSY' | null> {
  return inTx(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(930083);`);
    const lease = new Date(now.getTime() + LEASE_MINUTES * 60_000).toISOString();
    const open = (await tx.query<any>(`SELECT * FROM customer_rescreening_runs WHERE status IN ('RUNNING', 'STOPPED') FOR UPDATE;`)).rows[0];
    if (open) {
      if (open.lease_until && new Date(open.lease_until) > now) return 'BUSY';
      if (String(open.list_key).trim() === list.key && !tooOld(open, now)) {
        return (await tx.query<any>(`UPDATE customer_rescreening_runs SET status = 'RUNNING', stop_reason = NULL, lease_until = $2 WHERE id = $1 RETURNING *;`, [open.id, lease])).rows[0];
      }
      await tx.query(`UPDATE customer_rescreening_runs SET status = 'SUPERSEDED', finished_at = NOW(), lease_until = NULL, stop_reason = $2 WHERE id = $1;`, [open.id, String(open.list_key).trim() === list.key ? 'It never finished, so everyone is checked again.' : 'The lists changed before it finished.']);
    }
    const last = await lastCompleted(tx);
    const sameList = last && String(last.list_key).trim() === list.key;
    // A finished run stays finished. People who joined since were checked when they joined, and are in the next run.
    if (sameList && !tooOld(last, now)) return null;
    const cycle = Number((await tx.query<any>(`SELECT COALESCE(MAX(cycle_no), 0) + 1 AS n FROM customer_rescreening_runs WHERE list_key = $1;`, [list.key])).rows[0].n);
    return (await tx.query<any>(
      `INSERT INTO customer_rescreening_runs (list_key, list_version, cycle_no, reason, lease_until, started_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *;`,
      [list.key, list.version, cycle, sameList || (open && String(open.list_key).trim() === list.key) ? 'THIRTY_DAYS' : 'LIST_CHANGED', lease, now.toISOString()]
    )).rows[0];
  });
}

class ListsUnusable extends Error {}

async function checkOne(runId: string, listKey: string, person: { id: string; name: string | null }): Promise<void> {
  await inTx(async (tx) => {
    const save = (outcome: string, x: { key?: string; matches?: unknown[]; caseId?: string; why?: string } = {}) => tx.query(
      `INSERT INTO customer_rescreening_results (run_id, participant_id, outcome, match_key, matches, screened_name, case_id, failure_reason)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
       ON CONFLICT (run_id, participant_id) DO UPDATE SET outcome = EXCLUDED.outcome, match_key = EXCLUDED.match_key, matches = EXCLUDED.matches,
         screened_name = EXCLUDED.screened_name, case_id = EXCLUDED.case_id, failure_reason = EXCLUDED.failure_reason, checked_at = NOW()
       WHERE customer_rescreening_results.outcome = 'FAILED';`,
      [runId, person.id, outcome, x.key || null, JSON.stringify(x.matches || []), person.name?.slice(0, 400) || null, x.caseId || null, x.why || null]
    );
    if (!person.name) return void (await save('FAILED', { why: 'No name on record' }));
    const r = await AmlComplianceEngine.screenSanctions(Number(person.id), person.name, tx);
    if (['SOURCE_STALE', 'SOURCE_UNAVAILABLE', 'SCREENING_FAILED'].includes(r.outcomeStatus)) throw new ListsUnusable(r.outcomeStatus);
    if (r.matchStatus === 'NO_MATCH') return void (await save('NO_MATCH'));

    const matches = r.matchedDetails.map((m) => ({ list: m.listSource, reference: m.referenceNumber, name: m.matchedName, ...(m.spelledDifferently ? { spelledDifferently: true } : {}), ...(m.matchedAs ? { matchedAs: m.matchedAs } : {}) }));
    // A name that can't be compared in full must not count as "no match": two people compare it by hand, again whenever the lists change.
    const byHand = unreadableName(person.name);
    const key = sha([byHand ? `${person.name.normalize('NFC')}|${listKey}` : normalizeName(person.name), ...matches.map((m) => `${m.list}:${m.reference}:${normalizeName(m.name)}`).sort()].join('|'));
    const earlier = (await tx.query<any>(
      `SELECT r.case_id, c.status, c.maker_recommendation FROM customer_rescreening_results r JOIN compliance_cases c ON c.id = r.case_id
        WHERE r.participant_id = $1 AND r.match_key = $2 ORDER BY r.id DESC LIMIT 1;`, [person.id, key])).rows[0];
    // Two people already agreed this exact name and list entry are not the same person.
    if (earlier?.status === 'CHECKER_APPROVED' && earlier.maker_recommendation === 'APPROVE') return void (await save('ALREADY_REVIEWED', { key, matches, caseId: earlier.case_id }));

    const opened = await MakerCheckerEngine.openOrReuseCase({
      participantId: Number(person.id), caseType: 'SANCTIONS_POTENTIAL_MATCH', priority: 'HIGH', reasons: [matches.length ? 'RESCREENING_POSSIBLE_MATCH' : 'NAME_NOT_COMPARABLE'], source: 'CUSTOMER_RESCREENING',
    }, tx);
    if (!opened.created && String(earlier?.case_id) !== opened.caseId) {
      // A recommendation made before this match was known doesn't cover it.
      await MakerCheckerEngine.resetRecommendation(tx, opened.caseId, 'A new possible match was found after the recommendation');
    }
    await save('POSSIBLE_MATCH', { key, matches, caseId: opened.caseId });
    await assessAndSaveRisk(tx, person.id);
  });
}

export interface RescreeningOutcome { outcome: 'SUCCEEDED' | 'NOT_DUE' | 'PARTIAL' | 'IN_PROGRESS_ELSEWHERE' | 'LISTS_NOT_LOADED' | 'INCOMPLETE' | 'FAILED'; runId?: string; error?: string }

export async function rescreenCustomers(opts: { now?: Date; maxCustomers?: number } = {}): Promise<RescreeningOutcome> {
  const db = await PostgresConnectionManager.getClient();
  if (!(await rescreeningSchemaReady(db))) return { outcome: 'FAILED', error: 'This needs a database update (migration 083).' };
  const now = opts.now || new Date();
  const list = await listState(db, now);
  const run = await claimRun(list, now);
  if (run === null) return { outcome: 'NOT_DUE' };
  if (run === 'BUSY') return { outcome: 'IN_PROGRESS_ELSEWHERE' };
  const runId = String(run.id);
  const stop = async (why: string): Promise<RescreeningOutcome> => {
    await db.query(`UPDATE customer_rescreening_runs SET status = 'STOPPED', stop_reason = $2, lease_until = NULL WHERE id = $1;`, [runId, why]);
    return { outcome: 'FAILED', runId, error: why };
  };
  // A list nobody has ever loaded is a set-up gap, not a failed job: the run still stops and nobody counts as checked.
  if (list.problem) return { ...(await stop(list.problem)), outcome: list.neverLoaded ? 'LISTS_NOT_LOADED' : 'FAILED' };
  await db.query(`UPDATE customer_rescreening_runs SET customers_total = (SELECT COUNT(*) FROM participants p WHERE ${CUSTOMERS}) WHERE id = $1;`, [runId]);

  const until = Date.now() + BUDGET_MS;
  let after = '0';
  let done = 0;
  for (;;) {
    const people = (await db.query<any>(
      `SELECT p.id, COALESCE(NULLIF(btrim(i.full_legal_name), ''), NULLIF(btrim(concat_ws(' ', c.first_name, c.middle_name, c.last_name)), '')) AS name
         FROM participants p
         LEFT JOIN identity_records i ON i.participant_id = p.id
         LEFT JOIN customer_profiles c ON c.participant_id = p.id
         LEFT JOIN customer_rescreening_results r ON r.participant_id = p.id AND r.run_id = $1
        WHERE ${CUSTOMERS} AND p.id > $2 AND (r.id IS NULL OR r.outcome = 'FAILED')
        ORDER BY p.id LIMIT ${BATCH};`, [runId, after])).rows;
    if (!people.length) break;
    for (const p of people) {
      if ((opts.maxCustomers !== undefined && done >= opts.maxCustomers) || Date.now() > until) {
        await db.query(`UPDATE customer_rescreening_runs SET lease_until = NULL WHERE id = $1;`, [runId]);
        return { outcome: 'PARTIAL', runId };
      }
      try {
        await checkOne(runId, String(run.list_key).trim(), { id: String(p.id), name: p.name });
      } catch (e) {
        if (e instanceof ListsUnusable) return stop((await listState(db)).problem || 'The lists could not be searched.');
        await db.query(
          `INSERT INTO customer_rescreening_results (run_id, participant_id, outcome, failure_reason) VALUES ($1, $2, 'FAILED', 'The check could not be saved') ON CONFLICT (run_id, participant_id) DO NOTHING;`, [runId, p.id]);
      }
      after = String(p.id);
      done++;
    }
    await db.query(`UPDATE customer_rescreening_runs SET lease_until = NOW() + INTERVAL '${LEASE_MINUTES} minutes' WHERE id = $1;`, [runId]);
  }
  const failed = Number((await db.query<any>(`SELECT COUNT(*)::int AS n FROM customer_rescreening_results WHERE run_id = $1 AND outcome = 'FAILED';`, [runId])).rows[0].n);
  if (failed) return { ...(await stop(`${failed} ${failed === 1 ? 'customer' : 'customers'} could not be checked. Correct their names, then check again.`)), outcome: 'INCOMPLETE' };
  await db.query(`UPDATE customer_rescreening_runs SET status = 'COMPLETED', finished_at = NOW(), lease_until = NULL WHERE id = $1;`, [runId]);
  return { outcome: 'SUCCEEDED', runId };
}

const COUNTS = `COUNT(r.id)::int AS seen, COUNT(r.id) FILTER (WHERE r.outcome <> 'FAILED')::int AS checked, COUNT(r.id) FILTER (WHERE r.outcome = 'POSSIBLE_MATCH')::int AS possible,
  COUNT(r.id) FILTER (WHERE r.outcome = 'ALREADY_REVIEWED')::int AS reviewed, COUNT(r.id) FILTER (WHERE r.outcome = 'FAILED')::int AS failed`;

export async function listRuns(db: Db, limit = 20) {
  return (await db.query<any>(
    `SELECT u.id, u.list_version, u.reason, u.status, u.customers_total, u.stop_reason, u.started_at, u.finished_at, ${COUNTS}
       FROM customer_rescreening_runs u LEFT JOIN customer_rescreening_results r ON r.run_id = u.id GROUP BY u.id ORDER BY u.id DESC LIMIT $1;`, [limit])).rows.map((x) => ({
    id: String(x.id), listVersion: x.list_version, reason: x.reason, status: x.status, total: Number(x.customers_total), checked: x.checked, possibleMatches: x.possible,
    alreadyReviewed: x.reviewed, failed: x.failed, stopReason: x.stop_reason, startedAt: new Date(x.started_at).toISOString(), finishedAt: x.finished_at ? new Date(x.finished_at).toISOString() : null,
  }));
}

/** Last finished run and whether the 30-day limit has passed (compliance centre). */
export async function rescreeningSummary(db: Db, now = new Date()) {
  if (!(await rescreeningSchemaReady(db))) return { schemaReady: false as const };
  const [last, runs, open] = await Promise.all([
    lastCompleted(db), listRuns(db, 1),
    db.query<any>(`SELECT COUNT(*)::int AS n FROM compliance_cases WHERE case_type = 'SANCTIONS_POTENTIAL_MATCH' AND status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED');`),
  ]);
  const overdue = !last || now.getTime() - new Date(last.started_at).getTime() > RESCREENING_MAX_DAYS * 86_400_000;
  return { schemaReady: true as const, lastCompletedOn: last ? indiaDate(new Date(last.finished_at)) : null, overdue, latest: runs[0] || null, openMatches: open.rows[0].n as number };
}

/** What a person was looking at when they answered: who the customer is on record, the matches and why the case is open. */
const matchesKey = (c: { matches: any; case_details: any; name: any; dob: any }) => sha(JSON.stringify([String(c.name || '').trim(), String(c.dob || ''), ((c.matches || []) as any[]).map((m) => `${m.list}:${m.reference}:${m.name}`).sort(), [...((c.case_details?.reasons || []) as string[])].sort()]));
const CASE_MATCHES = `(SELECT jsonb_agg(DISTINCT e.v) FROM customer_rescreening_results r, jsonb_array_elements(r.matches) AS e(v) WHERE r.case_id = c.id)`;

/** Open review cases with what matched. Names of customers and list entries: ADMIN and COMPLIANCE only. */
export async function openMatchCases(db: Db) {
  const rows = (await db.query<any>(
    `SELECT c.id, c.status, c.created_at, c.maker_user_id, c.maker_recommendation, c.maker_notes, c.maker_timestamp, c.case_details, p.id AS participant_id, p.participant_type,
            COALESCE(i.full_legal_name, concat_ws(' ', f.first_name, f.last_name)) AS name, i.date_of_birth, to_char(COALESCE(i.date_of_birth, f.date_of_birth), 'YYYY-MM-DD') AS dob, m.matches
       FROM compliance_cases c JOIN participants p ON p.id = c.participant_id
       LEFT JOIN identity_records i ON i.participant_id = p.id LEFT JOIN customer_profiles f ON f.participant_id = p.id
       LEFT JOIN LATERAL (SELECT ${CASE_MATCHES} AS matches) m ON TRUE
      WHERE c.case_type = 'SANCTIONS_POTENTIAL_MATCH' AND c.status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED')
      ORDER BY c.created_at DESC LIMIT 100;`)).rows;
  return rows.map((c) => ({
    id: String(c.id), status: c.status, openedAt: new Date(c.created_at).toISOString(), participantId: String(c.participant_id),
    kind: c.participant_type === 'BORROWER' ? 'Borrower' : 'Lender', name: String(c.name || '').trim() || 'No name on record', dateOfBirth: indiaDate(c.date_of_birth),
    nameNotComparable: ((c.case_details?.reasons || []) as string[]).some((x) => x === 'NAME_NOT_COMPARABLE' || x === 'SANCTIONS_REVIEW_REQUIRED'),
    listsUnavailable: ((c.case_details?.reasons || []) as string[]).some((x) => /^SANCTIONS_(SOURCE_|SCREENING_FAILED)/.test(x)),
    seenKey: matchesKey(c),
    matches: ((c.matches || []) as any[]).map((m) => ({ list: listName(m.list), reference: String(m.reference), name: String(m.name), spelledDifferently: Boolean(m.spelledDifferently), matchedAs: m.matchedAs ? String(m.matchedAs) : null })),
    recommendation: c.status === 'MAKER_RECOMMENDED' ? { by: String(c.maker_user_id), outcome: c.maker_recommendation === 'APPROVE' ? 'NOT_SAME_PERSON' : 'SAME_PERSON', at: new Date(c.maker_timestamp).toISOString(), notes: c.maker_notes } : null,
  }));
}

/** Two people decide a possible match. Only the case changes: a confirmed match blocks nothing by itself. */
export async function actOnMatch(p: { caseId: string; userId: number; step: 'RECOMMEND' | 'DECIDE'; samePerson?: boolean; agree?: boolean; seen?: any; seenKey?: unknown; notes: string }, tx: Db): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(p.caseId)) throw new Error('VALIDATION_ERROR: Choose a review item.');
  await tx.query(`SELECT id FROM participants WHERE id = (SELECT participant_id FROM compliance_cases WHERE id = $1) FOR UPDATE;`, [p.caseId]);
  const c = (await tx.query<any>(`SELECT c.id, c.status, c.maker_user_id, c.maker_recommendation, c.maker_timestamp, c.case_details, ${CASE_MATCHES} AS matches,
            COALESCE(i.full_legal_name, concat_ws(' ', f.first_name, f.last_name)) AS name, to_char(COALESCE(i.date_of_birth, f.date_of_birth), 'YYYY-MM-DD') AS dob
       FROM compliance_cases c LEFT JOIN identity_records i ON i.participant_id = c.participant_id LEFT JOIN customer_profiles f ON f.participant_id = c.participant_id
      WHERE c.id = $1 AND c.case_type = 'SANCTIONS_POTENTIAL_MATCH' FOR UPDATE OF c;`, [p.caseId])).rows[0];
  if (!c) throw new Error('RECORD_NOT_FOUND: No such review item.');
  // Both people answer about the matches they read. One added since then needs a fresh look.
  if (p.seenKey !== matchesKey(c)) throw new Error('RECORD_CHANGED: The matches have changed since you opened this page. Refresh and look again.');
  if (p.step === 'RECOMMEND') {
    if (!['OPEN', 'ASSIGNED', 'ESCALATED'].includes(c.status)) throw new Error('RECORD_CHANGED: Someone else has already acted on this. Refresh the page.');
    if (typeof p.samePerson !== 'boolean') throw new Error('VALIDATION_ERROR: Say whether it is the same person.');
    await MakerCheckerEngine.submitMakerRecommendation(p.caseId, p.userId, p.samePerson ? 'REJECT' : 'APPROVE', p.notes, tx);
    return p.samePerson ? 'SAME_PERSON' : 'NOT_SAME_PERSON';
  }
  if (c.status !== 'MAKER_RECOMMENDED') throw new Error('RECORD_CHANGED: Someone else has already acted on this. Refresh the page.');
  if (Number(c.maker_user_id) === p.userId) throw new Error('SELF_APPROVAL_BLOCKED: A different person must decide.');
  if (typeof p.agree !== 'boolean') throw new Error('VALIDATION_ERROR: Agree or send it back.');
  // The decision is about the recommendation the person read, not a newer one.
  const now = { outcome: c.maker_recommendation === 'APPROVE' ? 'NOT_SAME_PERSON' : 'SAME_PERSON', at: new Date(c.maker_timestamp).toISOString() };
  if (p.seen?.outcome !== now.outcome || p.seen?.at !== now.at) throw new Error('RECORD_CHANGED: The recommendation has changed since you opened this page. Refresh and read it again.');
  // "Not the same person" is an approval; "the same person" is a rejection of the customer.
  await MakerCheckerEngine.executeCheckerDecision(p.caseId, p.userId, !p.agree ? 'RETURNED_TO_MAKER' : c.maker_recommendation === 'APPROVE' ? 'APPROVED' : 'OVERRULED_REJECT', p.notes, tx);
  return p.agree ? 'AGREED' : 'SENT_BACK';
}
