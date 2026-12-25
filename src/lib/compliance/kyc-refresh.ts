// =============================================================================
// Phase 93: periodic KYC refresh.
// Due date = last verification (or last accepted "nothing has changed") plus a period set by risk group.
// An overdue refresh is shown to staff and the customer; it blocks nothing (that is a policy decision).
// Reminders: from 30 days before, on the day, then monthly. Each is sent once.
// =============================================================================
import crypto from 'crypto';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { AmlComplianceEngine } from './screening';
import { assessMissingRisk } from './customer-risk';
import { addCalendarMonths, istBusinessDate } from '@/lib/servicing/date-utils';
import { indiaDate } from '@/lib/time/india-date';
import { notify, type LifecycleEvent } from '@/lib/notifications/lifecycle';
import { inTx } from '@/lib/staff/tx';
import { formatIndiaDate } from '@/lib/ui/format';
import { NEEDS_083 } from './registers-http';

export const KYC_REFRESH_REMINDERS_JOB = 'KYC_REFRESH_REMINDERS';
type Db = Pick<DatabaseClient, 'query'>;
export type RiskGroup = 'LOW' | 'MEDIUM' | 'HIGH';
export type RefreshStatus = 'UP_TO_DATE' | 'DUE_SOON' | 'OVERDUE';

/** Years between KYC refreshes under the RBI KYC Directions. CONFIRM WITH COMPLIANCE: not a Board-approved policy. */
export const KYC_REFRESH_YEARS: Record<RiskGroup, number> = { HIGH: 2, MEDIUM: 8, LOW: 10 };
export const KYC_REFRESH_PERIOD_NOTE = 'Every 2 years for high risk, 8 for medium and 10 for low, following the RBI KYC Directions. Draft: confirm with Compliance and the Board.';
export const DUE_SOON_DAYS = 90;
const REMIND_FROM_DAYS = 30;

export const DECLARATION_VERSION = 'v1-draft';
/** The exact words recorded. English is the authoritative text. */
export const DECLARATIONS = {
  NOTHING_CHANGED: 'I confirm that my name, date of birth, address, occupation and source of funds are the same as when Bankscart last checked my identity, and that there is no change in whether I, a family member or a close associate hold or held a prominent public position. I will tell Bankscart if any of this changes.',
  CHANGED: 'Some of my details have changed since Bankscart last checked my identity. I will verify my identity again.',
} as const;

const RANK: Record<RiskGroup, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 };
const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

export async function kycRefreshSchemaReady(db?: Db): Promise<boolean> {
  const c = db || (await PostgresConnectionManager.getClient());
  return Boolean((await c.query<any>(`SELECT to_regclass('public.kyc_refresh_declarations') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

export function refreshStatus(dueDate: string, today: string): { status: RefreshStatus; daysToDue: number } {
  const daysToDue = dayNumber(dueDate) - dayNumber(today);
  return { status: daysToDue < 0 ? 'OVERDUE' : daysToDue <= DUE_SOON_DAYS ? 'DUE_SOON' : 'UP_TO_DATE', daysToDue };
}

export interface RefreshRow {
  participantId: string; authUserId: string | null; name: string; kind: 'BORROWER' | 'LENDER'; risk: RiskGroup; riskKnown: boolean; verifiedOn: string; confirmedOn: string | null;
  dueDate: string; status: RefreshStatus; daysToDue: number; changeReported: boolean; identityEdited: boolean; identityReviewOpen: boolean;
}

/** Verified customers with their due date. The risk group is the higher of the recorded one and what the existing risk rules give today.
 * `withoutMatches` leaves out the sanctions factor: for the customer (dates and reminders), and for staff who may not know that a possible match exists. */
export async function refreshRows(db: Db, opts: { participantId?: string; today?: string; withoutMatches?: boolean } = {}): Promise<RefreshRow[]> {
  const today = opts.today || istBusinessDate(new Date());
  const rows = (await db.query<any>(
    `SELECT p.id, p.participant_type, ${opts.withoutMatches ? 'a.staff_level' : 'a.kyc_risk_category'} AS kyc_risk_category, f.occupation_type, f.source_of_funds, (f.is_politically_exposed OR f.pep_declaration) AS pep,
            COALESCE(NULLIF(btrim(i.full_legal_name), ''), concat_ws(' ', f.first_name, f.last_name)) AS name,
            GREATEST(i.verified_at, a.completed_at) AS verified_at, i.updated_at AS identity_updated_at,
            n.declared_at AS confirmed_at, c.declared_at AS changed_at, u.id AS auth_user_id,
            EXISTS (SELECT 1 FROM compliance_cases k WHERE k.participant_id = p.id AND k.case_type = 'KYC_REVIEW' AND k.status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED')) AS review_open
       FROM participants p
       JOIN LATERAL (SELECT status, kyc_risk_category, to_jsonb(x)->>'kyc_risk_level_for_staff' AS staff_level, completed_at FROM customer_onboarding_applications x WHERE participant_id = p.id ORDER BY id DESC LIMIT 1) a ON a.status = 'KYC_VERIFIED'
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN customer_profiles f ON f.participant_id = p.id
       LEFT JOIN LATERAL (SELECT id FROM auth_users WHERE participant_id = p.id AND role IN ('BORROWER', 'LENDER') ORDER BY id LIMIT 1) u ON TRUE
       LEFT JOIN LATERAL (SELECT declared_at FROM kyc_refresh_declarations WHERE participant_id = p.id AND kind = 'NOTHING_CHANGED' ORDER BY declared_at DESC LIMIT 1) n ON TRUE
       LEFT JOIN LATERAL (SELECT declared_at FROM kyc_refresh_declarations WHERE participant_id = p.id AND kind = 'CHANGED' ORDER BY declared_at DESC LIMIT 1) c ON TRUE
      WHERE p.participant_type <> 'EMPLOYEE' AND p.status IN ('ACTIVE', 'SUSPENDED', 'BLOCKED') AND GREATEST(i.verified_at, a.completed_at) IS NOT NULL
        AND ($1::bigint IS NULL OR p.id = $1::bigint);`,
    [opts.participantId || null]
  )).rows;
  return rows.map((r) => {
    const ruled = AmlComplianceEngine.evaluateRisk({
      participantId: Number(r.id), customerType: r.participant_type === 'BORROWER' ? 'INDIVIDUAL_BORROWER' : 'INDIVIDUAL_LENDER', occupationType: String(r.occupation_type || ''),
      annualIncomePaise: 0n, sourceOfFunds: String(r.source_of_funds || ''), isPoliticallyExposed: Boolean(r.pep), sanctionsMatchStatus: 'NO_MATCH',
    }).riskCategory;
    const recorded = (r.kyc_risk_category || 'LOW') as RiskGroup;
    // Nobody asked about occupation or public position: use the shortest period until the level is known.
    const riskKnown = Boolean(String(r.occupation_type || '').trim());
    const risk = !riskKnown ? 'HIGH' : RANK[ruled] > RANK[recorded] ? ruled : recorded;
    const verified = new Date(r.verified_at);
    const confirmed = r.confirmed_at && new Date(r.confirmed_at) > verified ? new Date(r.confirmed_at) : null;
    const dueDate = addCalendarMonths(indiaDate(confirmed || verified)!, KYC_REFRESH_YEARS[risk] * 12);
    return {
      participantId: String(r.id), authUserId: r.auth_user_id ? String(r.auth_user_id) : null, name: String(r.name || '').trim() || 'No name on record', kind: r.participant_type === 'BORROWER' ? 'BORROWER' : 'LENDER', risk, riskKnown,
      verifiedOn: indiaDate(verified)!, confirmedOn: confirmed ? indiaDate(confirmed) : null, dueDate, ...refreshStatus(dueDate, today),
      changeReported: Boolean(r.changed_at && new Date(r.changed_at) > verified),
      // Identity details edited after they were verified (a minute's grace: both times are written together).
      identityEdited: Boolean(r.identity_updated_at && new Date(r.identity_updated_at).getTime() > verified.getTime() + 60_000),
      identityReviewOpen: Boolean(r.review_open),
    };
  });
}

/** Why "nothing has changed" can't be used, in the same words whatever the cause. Null when it can. */
const mustVerifyAgain = (r: RefreshRow) => r.changeReported || r.identityEdited || r.identityReviewOpen;

/** True when a verified customer's details changed after they were verified, so a finished verification no longer covers them. */
export async function needsNewVerification(db: Db, participantId: string): Promise<boolean> {
  if (!(await kycRefreshSchemaReady(db))) return false;
  const r = (await refreshRows(db, { participantId }))[0];
  return Boolean(r && (r.changeReported || r.identityEdited));
}

export async function customerRefresh(db: Db, participantId: string, today?: string) {
  if (!(await kycRefreshSchemaReady(db))) return { schemaReady: false as const, due: null };
  const r = (await refreshRows(db, { participantId, today, withoutMatches: true }))[0];
  if (!r) return { schemaReady: true as const, due: null };
  return {
    schemaReady: true as const,
    due: {
      dueDate: r.dueDate, status: r.status, lastCheckedOn: r.confirmedOn || r.verifiedOn, changeReported: r.changeReported,
      canConfirmNoChange: r.status !== 'UP_TO_DATE' && !mustVerifyAgain(r), declarations: DECLARATIONS, declarationVersion: DECLARATION_VERSION,
    },
  };
}

export async function declare(p: { participantId: string; authUserId: number; kind: string; accepted: unknown; version: unknown; ip?: string; userAgent?: string }) {
  if (p.kind !== 'NOTHING_CHANGED' && p.kind !== 'CHANGED') throw new Error('VALIDATION_ERROR: Choose whether anything has changed.');
  if (p.accepted !== true) throw new Error('VALIDATION_ERROR: Tick the box to confirm.');
  if (p.version !== DECLARATION_VERSION) throw new Error('RECORD_CHANGED: The wording has been updated. Refresh the page and read it again.');
  const kind = p.kind;
  return inTx(async (tx) => {
    if (!(await kycRefreshSchemaReady(tx))) throw new Error(NEEDS_083);
    await tx.query(`SELECT id FROM participants WHERE id = $1 FOR UPDATE;`, [p.participantId]);
    const r = (await refreshRows(tx, { participantId: p.participantId, withoutMatches: true }))[0];
    if (!r) throw new Error('NOT_ALLOWED_NOW: Finish verifying your identity first.');
    if (r.status === 'UP_TO_DATE') throw new Error('NOT_ALLOWED_NOW: Your details are up to date. There is nothing to confirm yet.');
    if (kind === 'NOTHING_CHANGED' && mustVerifyAgain(r)) throw new Error('NOT_ALLOWED_NOW: Please verify your identity again so we have your latest details.');
    if (kind === 'CHANGED' && r.changeReported) return { kind };
    const text = DECLARATIONS[kind];
    const id = (await tx.query<any>(
      `INSERT INTO kyc_refresh_declarations (participant_id, auth_user_id, kind, declaration_version, declaration_text, declaration_sha256, due_date_before, risk_category, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id;`,
      [p.participantId, p.authUserId, kind, DECLARATION_VERSION, text, crypto.createHash('sha256').update(text).digest('hex'), r.dueDate, r.risk, p.ip?.slice(0, 45) || null, p.userAgent?.slice(0, 300) || null]
    )).rows[0].id;
    await tx.query(
      `INSERT INTO auth_audit_events (event_type, auth_user_id, actor_role, outcome, details_json) VALUES ('KYC_REFRESH_DECLARED', $1, $2, 'SUCCESS', $3);`,
      [p.authUserId, r.kind, JSON.stringify({ declarationId: String(id), kind, version: DECLARATION_VERSION, dueDateBefore: r.dueDate })]
    );
    return { kind };
  });
}

/** Which reminder is due today, if any. A missed day is caught up: the key, not the date, decides what was sent. */
export function reminderFor(daysToDue: number): { event: LifecycleEvent; stage: string } | null {
  if (daysToDue > REMIND_FROM_DAYS) return null;
  if (daysToDue > 0) return { event: 'KYC_REFRESH_DUE_SOON', stage: 'before' };
  if (daysToDue > -30) return { event: 'KYC_REFRESH_DUE', stage: 'due' };
  return { event: 'KYC_REFRESH_OVERDUE', stage: `month-${Math.floor(-daysToDue / 30)}` };
}

export async function sendKycRefreshReminders(opts: { today?: string } = {}): Promise<{ outcome: string; error?: string; summary?: unknown }> {
  const db = await PostgresConnectionManager.getClient();
  if (!(await kycRefreshSchemaReady(db))) return { outcome: 'NOT_DUE', summary: { sent: 0, note: 'Needs database migration 083.' } };
  await assessMissingRisk(db);
  let sent = 0;
  let failed = 0;
  for (const r of await refreshRows(db, { ...opts, withoutMatches: true })) {
    const m = reminderFor(r.daysToDue);
    if (!m) continue;
    const out = await notify(m.event, [r.participantId], { entityKey: `kyc-refresh:${r.participantId}:${r.dueDate}:${m.stage}`, dueDate: formatIndiaDate(r.dueDate), actionUrl: r.kind === 'BORROWER' ? '/borrower/kyc' : '/lender/kyc' }, db as DatabaseClient);
    if (out[0]?.inApp === 'CREATED') sent++;
    if (out[0]?.inApp === 'FAILED') failed++;
  }
  return failed ? { outcome: 'FAILED', error: `${failed} reminder${failed === 1 ? '' : 's'} could not be saved.`, summary: { sent, failed } } : { outcome: 'SUCCEEDED', summary: { sent } };
}
