// Phase 93: customers checked again against the sanctions lists, KYC refresh, suspicious-activity register, provider
// register and the compliance centre block. Through the real route handlers. Synthetic data only.
import { PostgresConnectionManager } from '../../src/db/client';
import { call, createParticipantUser, disableUatData, issueSession, newTag, UatRecorder } from '../../scripts/uat/uat-kit';
import { rescreenCustomers } from '../../src/lib/compliance/rescreening';
import { KYC_REFRESH_YEARS, DECLARATIONS, DECLARATION_VERSION, refreshRows, reminderFor, sendKycRefreshReminders } from '../../src/lib/compliance/kyc-refresh';
import { complianceAttention } from '../../src/lib/compliance/attention';
import { MakerCheckerEngine } from '../../src/lib/compliance/maker-checker';
import { PrivacyGovernanceService } from '../../src/lib/security/privacy-governance';
import { addCalendarMonths, istBusinessDate } from '../../src/lib/servicing/date-utils';
import { indiaDate } from '../../src/lib/time/india-date';
import { GET as rescreenGet, POST as rescreenPost } from '../../src/app/api/v1/admin/rescreening/route';
import { POST as jobRun } from '../../src/app/api/v1/admin/jobs/run/route';
import { GET as refreshGet } from '../../src/app/api/v1/admin/kyc-refresh/route';
import { GET as meGet, POST as mePost } from '../../src/app/api/v1/me/kyc-refresh/route';
import { GET as saGet, POST as saPost } from '../../src/app/api/v1/admin/suspicious-activity/route';
import { GET as caseGet, POST as casePost } from '../../src/app/api/v1/admin/suspicious-activity/[id]/route';
import { POST as concernPost } from '../../src/app/api/v1/admin/concerns/route';
import { GET as provGet, POST as provPost } from '../../src/app/api/v1/admin/providers-register/route';
import { POST as assessPost } from '../../src/app/api/v1/admin/providers-register/assessments/route';
import { GET as centreGet } from '../../src/app/api/v1/admin/compliance-centre/route';
import { GET as auditGet } from '../../src/app/api/v1/admin/audit-logs/route';
import { GET as overviewGet } from '../../src/app/api/v1/admin/overview/route';
import { GET as activityGet } from '../../src/app/api/v1/admin/customers/[id]/activity/route';
import { GET as exportGet } from '../../src/app/api/v1/admin/exports/[kind]/route';
import { GET as oldCasesGet, POST as oldCasesPost } from '../../src/app/api/v1/admin/compliance/cases/route';
import { POST as oldDecision } from '../../src/app/api/v1/admin/compliance/cases/[id]/decision/route';
import { GET as lendersGet } from '../../src/app/api/v1/admin/lenders/route';
import { GET as lenderGet } from '../../src/app/api/v1/admin/lenders/[id]/route';
import { AmlComplianceEngine } from '../../src/lib/compliance/screening';
import { unreadableName } from '../../src/lib/compliance/un-sanctions-refresh';
import { openIndicators } from '../../src/lib/compliance/suspicious-indicators';
import { IdentityWorkflowService } from '../../src/lib/kyc/identity/identity-workflow-service';
import { loadSyntheticSanctionsLists } from '../../scripts/uat/synthetic-sanctions';
import { NextRequest } from 'next/server';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const WHY = 'Synthetic test reason, written in full.';
const SOURCES = `source_code IN ('UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA')`;

export async function runPhase93OngoingChecksTests(): Promise<SuiteResult> {
  console.log('\n Phase 93: ongoing customer checks and compliance registers\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`93 ${name}: ${JSON.stringify(detail ?? '').slice(0, 500)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p93'));
  const savedSources = (await db.query(`SELECT * FROM aml_screening_sources WHERE ${SOURCES};`)).rows;
  const staff = async (role: string, n = 0) => {
    const id = Number((await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`, [rec.email(`${role.toLowerCase()}${n}`), role])).rows[0].id);
    rec.staff.push(String(id));
    return { id, token: await issueSession(db, id, String(id), role) };
  };
  const customer = async (kind: 'BORROWER' | 'LENDER', label: string, name: string, verifiedOn: string, opts: { pep?: boolean } = {}) => {
    const a = await createParticipantUser(db, rec, kind, label);
    await db.query(`UPDATE participants SET status = 'ACTIVE' WHERE id = $1;`, [a.participantId]);
    const [first, ...rest] = name.split(' ');
    await db.query(`INSERT INTO customer_profiles (participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds, is_politically_exposed) VALUES ($1, $2, $3, '1990-01-01', 'SALARIED', 'SALARY', $4);`, [a.participantId, first, rest.join(' ') || 'X', Boolean(opts.pep)]);
    await db.query(`INSERT INTO customer_onboarding_applications (participant_id, application_type, current_stage, status, completed_at) VALUES ($1, $2, 'VERIFIED', 'KYC_VERIFIED', $3::timestamptz);`, [a.participantId, kind === 'BORROWER' ? 'BORROWER_INDIVIDUAL' : 'LENDER_INDIVIDUAL', `${verifiedOn}T12:00:00+05:30`]);
    return a;
  };
  const caseOf = async (pid: string) => (await db.query(`SELECT id, status FROM compliance_cases WHERE participant_id = $1 AND case_type = 'SANCTIONS_POTENTIAL_MATCH' ORDER BY created_at DESC;`, [pid])).rows;
  const setList = (sum: string) => db.query(`UPDATE aml_screening_sources SET sha256_checksum = $1, refresh_status = 'ACTIVE', last_refreshed_at = NOW() WHERE ${SOURCES};`, [sum.padEnd(64, '0')]);

  // Everyone the other suites left behind without a name would keep every run open; these runs are about our customers.
  const parkedPeople = (await db.query(`UPDATE participants p SET status = 'DEACTIVATED' WHERE status IN ('ACTIVE', 'SUSPENDED', 'BLOCKED') RETURNING id;`)).rows.map((r: any) => r.id);

  try {
    await loadSyntheticSanctionsLists(db);
    const today = istBusinessDate(new Date());
    const comp = await staff('COMPLIANCE'); const comp2 = await staff('COMPLIANCE', 1); const admin = await staff('ADMIN');
    const others = { ops: await staff('OPERATIONS_CHECKER'), auditor: await staff('AUDITOR'), kyc: await staff('KYC_OFFICER'), maker: await staff('OPERATIONS_MAKER') };
    const plain = await customer('BORROWER', 'plain', 'Asha Verma', today);
    const listed = await customer('LENDER', 'listed', `Zoravar Quillfeather`, today);

    // ---- Re-screening --------------------------------------------------------------------------------------
    await setList('a1');
    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW() - INTERVAL '3 days' WHERE source_code = 'MHA_UAPA';`);
    const stale = await rescreenCustomers();
    const stoppedRun = (await db.query(`SELECT * FROM customer_rescreening_runs WHERE id = $1;`, [stale.runId])).rows[0];
    check('93R.1 a list older than a day stops the check, names the list and counts nobody as checked', stale.outcome === 'FAILED' && /Home Ministry/.test(stale.error || '') && stoppedRun?.status === 'STOPPED'
      && (await db.query(`SELECT COUNT(*)::int AS n FROM customer_rescreening_results WHERE run_id = $1;`, [stale.runId])).rows[0].n === 0, { stale, stoppedRun });

    await setList('a1');
    const part = await rescreenCustomers({ maxCustomers: 1 });
    const full = await rescreenCustomers();
    const perCustomer = (await db.query(`SELECT COUNT(*)::int AS n, COUNT(DISTINCT participant_id)::int AS d FROM customer_rescreening_results WHERE run_id = $1;`, [full.runId])).rows[0];
    const total = (await db.query(`SELECT customers_total::int AS n FROM customer_rescreening_runs WHERE id = $1;`, [full.runId])).rows[0].n;
    check('93R.2 a part-done check carries on in the same run and gives each customer one result', part.outcome === 'PARTIAL' && full.outcome === 'SUCCEEDED' && part.runId === full.runId && part.runId === stale.runId && perCustomer.n === perCustomer.d && perCustomer.n === total, { part, full, perCustomer, total });
    const again = await rescreenCustomers();
    check('93R.3 the same lists are not checked twice', again.outcome === 'NOT_DUE', again);
    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW() - INTERVAL '3 days' WHERE source_code = 'MHA_UAPA';`);
    const newcomer = await customer('BORROWER', 'newcomer', 'Nila Bose', today);
    const idle = await rescreenCustomers();
    check('93R.3b a finished run is never reopened, even with old lists and a new customer', idle.outcome === 'NOT_DUE' && (await db.query(`SELECT status FROM customer_rescreening_runs WHERE id = $1;`, [full.runId])).rows[0].status === 'COMPLETED', [idle, newcomer.participantId]);
    await setList('a1');

    await db.query(`INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, normalized_names, list_version) VALUES ('UNSC_OTHER', 'Test', $1, 'INDIVIDUAL', 'QUILLFEATHER ZORAVAR', ARRAY['QUILLFEATHER ZORAVAR'], 'TEST');`, [rec.tag]);
    await setList('b2');
    const changed = await rescreenCustomers();
    const c1 = await caseOf(listed.participantId);
    check('93R.4 when the list changes everyone is checked again and a new match opens one review case', changed.outcome === 'SUCCEEDED' && changed.runId !== full.runId && c1.length === 1 && c1[0].status === 'OPEN' && (await caseOf(plain.participantId)).length === 0, { changed, c1 });
    const stillFree = (await db.query(`SELECT p.status, (SELECT COUNT(*)::int FROM customer_account_blocks b WHERE b.participant_id = p.id) AS blocks, (SELECT COUNT(*)::int FROM in_app_notifications n WHERE n.recipient_id = p.id) AS told FROM participants p WHERE id = $1;`, [listed.participantId])).rows[0];
    check('93R.5 a possible match blocks nothing and tells the customer nothing', stillFree.status === 'ACTIVE' && stillFree.blocks === 0 && stillFree.told === 0, stillFree);

    const view = await call(rescreenGet, '/api/v1/admin/rescreening', comp.token);
    const seen = view.json.matches.find((m: any) => m.participantId === listed.participantId);
    check('93R.6 compliance sees the run and what matched; every other role is refused', view.status === 200 && seen?.matches[0]?.reference === rec.tag && view.json.runs[0].possibleMatches >= 1
      && (await Promise.all(Object.values(others).map((o) => call(rescreenGet, '/api/v1/admin/rescreening', o.token)))).every((r) => r.status === 403), view.json);
    const act = async (t: string, b: object) => call(rescreenPost, '/api/v1/admin/rescreening', t, { caseId: c1[0].id, seenKey: (await call(rescreenGet, '/api/v1/admin/rescreening', t)).json.matches?.find((x: any) => x.id === c1[0].id)?.seenKey, ...b });
    const old = (t: string, b?: object) => call(b ? oldCasesPost : oldCasesGet, '/api/v1/admin/compliance/cases', t, b);
    const gro = await staff('GRO');
    const hidden = await Promise.all([others.maker, others.ops, gro].map(async (o) => ({
      list: (await old(o.token)).json, assign: (await old(o.token, { action: 'ASSIGN', caseId: c1[0].id })).status,
      decide: (await call(oldDecision, '/x', o.token, { decision: 'APPROVED', notes: WHY }, { id: String(c1[0].id).toUpperCase() })).status,
    })));
    check('93R.6b the older case routes hide sanctions cases from operations and the grievance officer, and refuse them', hidden.every((h, n) => h.list.success && !h.list.cases.some((c: any) => c.case_type === 'SANCTIONS_POTENTIAL_MATCH') && h.assign === 403 && h.decide === 403 && n >= 0)
      && (await old(comp.token)).json.cases.some((c: any) => c.id === c1[0].id), hidden.map((h) => [h.assign, h.decide]));
    const flags = async (t: string) => [(await call(lendersGet, `/api/v1/admin/lenders?q=${listed.participantId}`, t)).json.lenders.find((l: any) => l.participantId === listed.participantId)?.complianceFlagsCount,
      (await call(lenderGet, `/api/v1/admin/lenders/${listed.participantId}`, t, undefined, { id: listed.participantId })).json.complianceFlags?.length];
    const [fc, fo] = [await flags(comp.token), await flags(others.maker.token)];
    check('93R.6c lender screens show a sanctions case to compliance only', fc.join() === '1,1' && fo.join() === '0,0', [fc, fo]);
    const seenNow = async () => { const m = (await call(rescreenGet, '/api/v1/admin/rescreening', comp.token)).json.matches.find((x: any) => x.id === c1[0].id); return { outcome: m.recommendation.outcome, at: m.recommendation.at }; };
    const short = await act(comp.token, { step: 'RECOMMEND', samePerson: false, notes: 'no' });
    const r1 = await act(comp.token, { step: 'RECOMMEND', samePerson: false, notes: WHY });
    const self = await act(comp.token, { step: 'DECIDE', agree: true, seen: await seenNow(), notes: WHY });
    const page = await seenNow();
    await act(comp2.token, { step: 'DECIDE', agree: false, seen: page, notes: WHY });
    await act(comp.token, { step: 'RECOMMEND', samePerson: true, notes: WHY });
    const staleYes = await act(comp2.token, { step: 'DECIDE', agree: true, seen: page, notes: WHY });
    const stillWaiting = (await caseOf(listed.participantId))[0].status;
    check('93R.7b a page showing an older recommendation cannot decide the newer, opposite one', staleYes.status === 409 && stillWaiting === 'MAKER_RECOMMENDED', [staleYes.json, stillWaiting]);
    await act(comp2.token, { step: 'DECIDE', agree: false, seen: await seenNow(), notes: WHY });
    await act(comp.token, { step: 'RECOMMEND', samePerson: false, notes: WHY });
    await db.query(`UPDATE participants SET status = 'SUSPENDED' WHERE id = $1;`, [listed.participantId]);
    const r2 = await act(comp2.token, { step: 'DECIDE', agree: true, seen: await seenNow(), notes: WHY });
    const after = (await db.query(`SELECT status FROM participants WHERE id = $1;`, [listed.participantId])).rows[0].status;
    check('93R.7 two different people decide, each with a reason, and clearing a match does not reactivate a suspended account', short.status === 400 && r1.status === 200 && self.status === 403 && r2.status === 200 && after === 'SUSPENDED', [short.json, r1.json, self.json, r2.json, after]);
    check('93R.8 every accepted step is in the audit log', (await db.query(`SELECT COUNT(*)::int AS n FROM audit_events WHERE target_entity_id = $1 AND action_type LIKE 'SANCTIONS_MATCH_%';`, [String(c1[0].id)])).rows[0].n === 6);

    await setList('c3');
    await rescreenCustomers();
    const afterReview = (await db.query(`SELECT outcome FROM customer_rescreening_results WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [listed.participantId])).rows[0];
    check('93R.9 the same name and entry, already cleared by two people, does not open another case', afterReview.outcome === 'ALREADY_REVIEWED' && (await caseOf(listed.participantId)).length === 1, afterReview);
    // An open hit survives a later run in which the entry has gone.
    await db.query(`UPDATE aml_sanctions_entries SET reference_number = $1 WHERE reference_number = $2;`, [`${rec.tag}-B`, rec.tag]);
    await setList('d4'); await rescreenCustomers();
    await db.query(`DELETE FROM aml_sanctions_entries WHERE reference_number = $1;`, [`${rec.tag}-B`]);
    await setList('e5'); await rescreenCustomers();
    const kept = await caseOf(listed.participantId);
    check('93R.10 a different entry opens a new case, and a later clean check never closes it', kept.length === 2 && kept[0].status === 'OPEN', kept);
    // Approved by a second person, but on a "same person" recommendation: that is not a clearance.
    await db.query(`UPDATE compliance_cases SET status = 'CHECKER_APPROVED', maker_user_id = 1, maker_recommendation = 'REJECT' WHERE id = $1;`, [kept[0].id]);
    await db.query(`INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, normalized_names, list_version) VALUES ('UNSC_OTHER', 'Test', $1, 'INDIVIDUAL', 'QUILLFEATHER ZORAVAR', ARRAY['QUILLFEATHER ZORAVAR'], 'TEST');`, [`${rec.tag}-B`]);
    await setList('e6'); await rescreenCustomers();
    check('93R.10b a match approved as "same person" is never treated as already cleared', (await caseOf(listed.participantId)).length === 3 && (await caseOf(listed.participantId))[0].status === 'OPEN');

    check('93R.10c names with any letter the lists cannot compare need a person', ['Asha \u0935\u0930\u094d\u092e\u093e', '\u0410sha Verma', 'S\u00f8ren Rao', 'Ash4 Verma', 'As\u2800ha Verma', 'As|ha', 'As\ufffdha Verma', '\u0905\u0928\u093f\u0932'].every((n) => unreadableName(n)) && ['Asha Verma', "Jos\u00e9 D'Souza", 'R. K. Rao-Nair'].every((n) => !unreadableName(n)));
    const lastDone = async () => (await db.query(`SELECT id FROM customer_rescreening_runs WHERE status = 'COMPLETED' ORDER BY id DESC LIMIT 1;`)).rows[0].id;
    const doneBefore = await lastDone();
    await db.query(`UPDATE customer_profiles SET first_name = '', last_name = '' WHERE participant_id = $1;`, [plain.participantId]);
    await setList('e7');
    const unfinished = await rescreenCustomers();
    const doneDuring = await lastDone();
    // Mixed letters: two people compare it by hand, so the run can finish; the same lists do not ask again, new lists do.
    await db.query(`UPDATE customer_profiles SET first_name = 'Asha', last_name = '\u0935\u0930\u094d\u092e\u093e' WHERE participant_id = $1;`, [plain.participantId]);
    const finished = await rescreenCustomers();
    check('93R.10d a run with a customer who could not be checked stays open, keeps the 30 days counting, and finishes once they can be', unfinished.outcome === 'INCOMPLETE' && doneBefore === doneDuring && finished.outcome === 'SUCCEEDED' && finished.runId === unfinished.runId, { unfinished, finished });
    const mixed = await caseOf(plain.participantId);
    const shown = (await call(rescreenGet, '/api/v1/admin/rescreening', comp.token)).json.matches.find((m: any) => m.id === mixed[0]?.id);
    await MakerCheckerEngine.submitMakerRecommendation(mixed[0].id, comp.id, 'APPROVE', WHY, db);
    await MakerCheckerEngine.executeCheckerDecision(mixed[0].id, comp2.id, 'APPROVED', WHY, db);
    await setList('e8'); await rescreenCustomers();
    const mixedAgain = await caseOf(plain.participantId);
    check('93R.10f a name with mixed letters goes to two people, says why, and is asked again when the lists change', mixed.length === 1 && shown?.nameNotComparable === true && shown.matches.length === 0 && mixedAgain.length === 2, [mixed, shown, mixedAgain]);
    await db.query(`UPDATE compliance_cases SET status = 'CLOSED' WHERE id = $1;`, [mixedAgain[0].id]);
    await db.query(`UPDATE customer_profiles SET last_name = 'Verma' WHERE participant_id = $1;`, [plain.participantId]);
    const at = (d: number) => rescreenCustomers({ now: new Date(Date.now() + d * 86_400_000) });
    const [d14, d21] = [await at(14), await at(21)];
    check('93R.10e on a weekly schedule the next check is due on day 21, not day 35', d14.outcome === 'NOT_DUE' && d21.outcome === 'FAILED', [d14, d21]);
    await db.query(`UPDATE customer_rescreening_runs SET status = 'SUPERSEDED' WHERE status = 'STOPPED';`);
    const month = await rescreenCustomers({ now: new Date(Date.now() + 29.5 * 86_400_000) });
    check('93R.11 after 29 days the same lists are due again (and stop if they are old)', month.outcome === 'FAILED' && /24 hours/.test(month.error || ''), month);
    await setList('f6');
    const viaJob = await call(jobRun, '/api/v1/admin/jobs/run', comp.token, { job: 'CUSTOMER_RESCREENING' });
    const refused = await call(jobRun, '/api/v1/admin/jobs/run', others.ops.token, { job: 'CUSTOMER_RESCREENING' });
    check('93R.12 compliance can run it by hand; operations cannot', viaJob.json?.result?.outcome === 'SUCCEEDED' && refused.status === 403, [viaJob.json, refused.status]);

    await setList('g7');
    await db.query(`UPDATE aml_screening_sources SET sha256_checksum = encode(sha256(''::bytea), 'hex') WHERE source_code = 'MHA_UAPA';`);
    const empty = await rescreenCustomers();
    check('93R.13 a list that was never loaded stops the check, however fresh its date looks', empty.outcome === 'LISTS_NOT_LOADED' && /Home Ministry.*not loaded/.test(empty.error || '')
      && (await db.query(`SELECT COUNT(*)::int AS n FROM customer_rescreening_results WHERE run_id = $1;`, [empty.runId])).rows[0].n === 0, empty);

    const clearName = async () => (await AmlComplianceEngine.screenSanctions(Number(plain.participantId), 'Asha Verma', db)).outcomeStatus;
    const emptyStamp = await clearName();
    await setList('g8');
    const loaded = await clearName();
    await db.query(`UPDATE aml_sanctions_entries SET source_code = 'UNSC_OTHER' WHERE source_code = 'MHA_UAPA';`);
    const noEntries = await clearName();
    const noRows = await rescreenCustomers();
    await loadSyntheticSanctionsLists(db);
    await db.query(`DELETE FROM aml_sanctions_entries WHERE source_code = 'UNSC_OTHER' AND reference_number = 'SYNTHETIC-MHA_UAPA';`);
    check('93R.14 onboarding and re-checks clear nobody against a list with no entries, whatever its date or fingerprint', emptyStamp === 'SOURCE_UNAVAILABLE' && loaded === 'CLEAR' && noEntries === 'SOURCE_UNAVAILABLE' && noRows.outcome === 'LISTS_NOT_LOADED', [emptyStamp, loaded, noEntries, noRows]);

    // ---- KYC refresh ---------------------------------------------------------------------------------------
    const over = await customer('BORROWER', 'over', 'Ravi Nair', addCalendarMonths(today, -121));
    const pep = await customer('LENDER', 'pep', 'Meera Iyer', addCalendarMonths(today, -23), { pep: true });
    const row = async (id: string) => (await refreshRows(db, { participantId: id }))[0];
    const [ro, rp, rn] = [await row(over.participantId), await row(pep.participantId), await row(plain.participantId)];
    check('93K.1 due dates follow the risk group: 2, 8 and 10 years', KYC_REFRESH_YEARS.HIGH === 2 && KYC_REFRESH_YEARS.MEDIUM === 8 && KYC_REFRESH_YEARS.LOW === 10 && ro.status === 'OVERDUE' && ro.risk === 'LOW'
      && rp.risk === 'HIGH' && rp.status === 'DUE_SOON' && rp.dueDate === addCalendarMonths(rp.verifiedOn, 24) && rn.status === 'UP_TO_DATE', [ro, rp, rn]);
    check('93K.2 reminders: 30 days before, on the day, then monthly', reminderFor(31) === null && reminderFor(30)?.event === 'KYC_REFRESH_DUE_SOON' && reminderFor(0)?.event === 'KYC_REFRESH_DUE' && reminderFor(-29)?.stage === 'due' && reminderFor(-30)?.stage === 'month-1' && reminderFor(-61)?.stage === 'month-2');
    await sendKycRefreshReminders(); await sendKycRefreshReminders();
    const told = (await db.query(`SELECT recipient_id, action_url FROM in_app_notifications WHERE event_key LIKE 'KYC_REFRESH_%' AND recipient_id = ANY($1::bigint[]);`, [[over.participantId, plain.participantId]])).rows;
    check('93K.3 each reminder is sent once, and only when due', told.length === 1 && String(told[0].recipient_id) === over.participantId && told[0].action_url === '/borrower/kyc', told);
    const say = (t: string, b: object = {}) => call(mePost, '/api/v1/me/kyc-refresh', t, { kind: 'NOTHING_CHANGED', accepted: true, version: DECLARATION_VERSION, ...b });
    const mine = await call(meGet, '/api/v1/me/kyc-refresh', over.token);
    const noTick = await say(over.token, { accepted: false });
    const early = await say(plain.token);
    const asStaff = await say(comp.token);
    const ok = await say(over.token);
    const stored = (await db.query(`SELECT * FROM kyc_refresh_declarations WHERE participant_id = $1;`, [over.participantId])).rows;
    check('93K.4 "nothing has changed" needs the tick, records the exact words and restarts the period', mine.json.due.canConfirmNoChange === true && noTick.status === 400 && early.status === 409 && asStaff.status === 403 && ok.status === 200
      && stored.length === 1 && stored[0].declaration_text === DECLARATIONS.NOTHING_CHANGED && (await row(over.participantId)).dueDate === addCalendarMonths(today, 120), [mine.json, noTick.json, early.json, ok.json]);
    const changedSay = await say(pep.token, { kind: 'CHANGED' });
    const thenNo = await say(pep.token);
    // Their first verification is long finished; it must not stop them verifying again.
    await db.query(`WITH d AS (INSERT INTO identity_verification_decisions (participant_id, decision, verification_mode, checks) VALUES ($1, 'AUTO_VERIFIED', 'SANDBOX', '[]'), ($3, 'AUTO_VERIFIED', 'SANDBOX', '[]') RETURNING id, participant_id)
      INSERT INTO identity_workflow_runs (participant_id, auth_user_id, workflow_id, run_id, reference_id, status, decision, checks, started_at, completed_at, kyc_processed_at, kyc_decision, kyc_decision_id)
      SELECT p, u, gen_random_uuid(), gen_random_uuid(), 'bc-test-' || p, 'completed', 'approve', '[]'::jsonb, NOW(), NOW(), NOW(), 'AUTO_VERIFIED', d.id FROM (VALUES ($1::bigint, $2::bigint), ($3::bigint, $4::bigint)) v(p, u) JOIN d ON d.participant_id = p;`, [pep.participantId, pep.authUserId, over.participantId, over.authUserId]);
    const [canStart, noNeed] = [await IdentityWorkflowService.current(pep.participantId, { db }), await IdentityWorkflowService.current(over.participantId, { db })];
    check('93K.5b a customer who reported a change can start a new verification; one who did not still sees the finished one', canStart.state === 'NOT_STARTED' && noNeed.state === 'COMPLETED', [canStart.state, noNeed.state]);
    await db.query(`UPDATE customer_onboarding_applications SET completed_at = NOW() + INTERVAL '1 second' WHERE participant_id = $1;`, [pep.participantId]);
    check('93K.5 after "something has changed" only verifying again restarts the period', changedSay.status === 200 && changedSay.json.due.changeReported === true && changedSay.json.due.canConfirmNoChange === false && thenNo.status === 409 && (await row(pep.participantId)).status === 'UP_TO_DATE', [changedSay.json, thenNo.json]);
    const edd = async (label: string, decision: 'APPROVED' | 'OVERRULED_REJECT') => {
      const x = await customer('BORROWER', label, 'Tara Sen', today);
      await db.query(`UPDATE customer_onboarding_applications SET status = 'EDD_PENDING' WHERE participant_id = $1;`, [x.participantId]);
      const k = await MakerCheckerEngine.openOrReuseCase({ participantId: Number(x.participantId), caseType: 'KYC_REVIEW', priority: 'HIGH', reasons: ['TEST'], source: 'TEST' }, db);
      await MakerCheckerEngine.submitMakerRecommendation(k.caseId, comp.id, 'APPROVE', WHY, db);
      await MakerCheckerEngine.executeCheckerDecision(k.caseId, comp2.id, decision, WHY, db);
      return (await db.query(`SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;`, [x.participantId])).rows[0].status;
    };
    const eddOut = [await edd('edd1', 'APPROVED'), await edd('edd2', 'OVERRULED_REJECT')];
    check('93K.5c deciding the case moves on a customer whose new verification went to due diligence', eddOut.join() === 'KYC_VERIFIED,KYC_REJECTED', eddOut);
    const edited = await customer('BORROWER', 'edited', 'Kiran Das', addCalendarMonths(today, -121));
    await MakerCheckerEngine.openOrReuseCase({ participantId: Number(edited.participantId), caseType: 'KYC_REVIEW', priority: 'HIGH', reasons: ['TEST'], source: 'TEST' }, db);
    const editedNo = await say(edited.token);
    check('93K.6 with an identity question open the customer must verify again, in neutral words', editedNo.status === 409 && !/review|case|compliance/i.test(editedNo.json.error), editedNo.json);
    const list = await call(refreshGet, `/api/v1/admin/kyc-refresh?status=OVERDUE&q=${edited.participantId}`, others.kyc.token);
    check('93K.7 staff can filter the list; customers cannot open it', list.json.rows.length === 1 && list.json.rows[0].participantId === edited.participantId && list.json.counts.overdue >= 1 && (await call(refreshGet, '/api/v1/admin/kyc-refresh', over.token)).status === 403, list.json);

    // ---- Suspicious activity --------------------------------------------------------------------------------
    const secret = `Synthetic concern ${rec.tag} about quick repayments`;
    const badNo = await call(concernPost, '/api/v1/admin/concerns', others.maker.token, { concern: secret, customers: '999999999999' });
    const sent = await call(concernPost, '/api/v1/admin/concerns', others.maker.token, { concern: secret, customers: over.participantId });
    check('93S.1 any staff role may submit a concern and gets nothing back to follow; a customer may not', badNo.status === 400 && sent.status === 201 && JSON.stringify(sent.json) === '{"success":true}' && (await call(concernPost, '/api/v1/admin/concerns', over.token, { concern: secret })).status === 403, [badNo.json, sent.json]);
    const id = String((await db.query(`SELECT id FROM suspicious_activity_cases WHERE concern = $1;`, [secret])).rows[0].id);
    const url = `/api/v1/admin/suspicious-activity/${id}`;
    const denied = await Promise.all([...Object.values(others).map((o) => o.token), over.token].flatMap((t) => [call(saGet, '/api/v1/admin/suspicious-activity', t), call(caseGet, url, t, undefined, { id }), call(casePost, url, t, { action: 'START_REVIEW' }, { id })]));
    check('93S.2 the submitter, auditors, operations and customers are all refused', denied.every((r) => r.status === 403), denied.map((r) => r.status));
    const step = (t: string, b: object) => call(casePost, url, t, b, { id });
    const s1 = await step(comp.token, { action: 'START_REVIEW' });
    const early2 = await step(comp.token, { action: 'RECORD_FILING', reference: 'TEST-REF', date: today });
    const s2 = await step(comp.token, { action: 'PROPOSE', outcome: 'REPORT_TO_FILE', grounds: WHY });
    const seenCase = async () => { const c = (await call(caseGet, url, admin.token, undefined, { id })).json.case; return { outcome: c.proposedOutcome, at: c.proposedAt }; };
    const oldPage = await seenCase();
    const s3 = await step(comp.token, { action: 'DECIDE', agree: true, seen: oldPage, reason: WHY });
    await step(admin.token, { action: 'DECIDE', agree: false, seen: oldPage, reason: WHY });
    await step(comp.token, { action: 'PROPOSE', outcome: 'CLOSED_NO_REPORT', grounds: WHY });
    const wrongWay = [await step(admin.token, { action: 'DECIDE', agree: true, seen: oldPage, reason: WHY }), await step(admin.token, { action: 'DECIDE', agree: true, reason: WHY })];
    check('93S.2b a page showing an older recommendation cannot approve the newer, opposite one', wrongWay.every((r) => r.status === 409), wrongWay.map((r) => r.json));
    await step(admin.token, { action: 'DECIDE', agree: false, seen: await seenCase(), reason: WHY });
    await step(comp.token, { action: 'PROPOSE', outcome: 'REPORT_TO_FILE', grounds: WHY });
    const s4 = await step(admin.token, { action: 'DECIDE', agree: true, seen: await seenCase(), reason: WHY });
    const s5 = await step(comp.token, { action: 'RECORD_FILING', reference: 'TEST-REF', date: '2099-01-01' });
    const s6 = await step(comp.token, { action: 'RECORD_FILING', reference: 'TEST-REF', date: today });
    const final = await call(caseGet, url, comp.token, undefined, { id });
    check('93S.3 open, review, proposal, a different person decides, then the filing is typed in', [s1, s2, s4, s6].every((r) => r.status === 200) && early2.status === 409 && s3.status === 403 && s5.status === 400
      && final.json.case.status === 'REPORT_FILED' && final.json.case.filingDate === today && final.json.case.history.length === 9, [early2.json, s3.json, s5.json, final.json]);
    const looks = (await db.query(`SELECT action_type, details::text AS d, target_entity_id FROM audit_events WHERE target_entity_type = 'SUSPICIOUS_ACTIVITY';`)).rows;
    check('93S.4 every look is recorded, with no customer or narrative in the audit log', looks.some((a: any) => a.action_type === 'SUSPICIOUS_ACTIVITY_VIEWED' && a.target_entity_id === id) && looks.every((a: any) => !a.d.includes(rec.tag) && !a.d.includes('customer')), looks.slice(0, 3));
    const [aud, audC, ovr] = [await call(auditGet, '/api/v1/admin/audit-logs?limit=100&action=SUSPICIOUS', others.auditor.token), await call(auditGet, '/api/v1/admin/audit-logs?limit=100&action=SUSPICIOUS', comp.token), await call(overviewGet, '/api/v1/admin/overview', others.maker.token)];
    const feed = await call(activityGet, `/api/v1/admin/customers/${over.participantId}/activity`, others.auditor.token, undefined, { id: over.participantId });
    const auditFile = async (t: string) => (await (await exportGet(new NextRequest('http://localhost:3000/api/v1/admin/exports/audit-logs', { headers: { authorization: `Bearer ${t}` } }), { params: Promise.resolve({ kind: 'audit-logs' }) })).text());
    const file = await auditFile(others.auditor.token);
    check('93S.5b nor do the customer activity feed or the audit log file', feed.status === 200 && !/SUSPICIOUS/.test(JSON.stringify(feed.json)) && file.length > 100 && !/SUSPICIOUS_ACTIVITY/.test(file), [feed.status, file.slice(0, 200)]);
    check('93S.5 the general audit log and the overview hide these events from everyone else', aud.status === 200 && aud.json.pagination.total === 0 && audC.json.pagination.total > 0 && ovr.status === 200 && !/SUSPICIOUS/.test(JSON.stringify(ovr.json)), [aud.json?.pagination, audC.json?.pagination]);
    const exported = JSON.stringify(await PrivacyGovernanceService.exportCustomerData(Number(over.participantId), db));
    const msgs = (await db.query(`SELECT title || message AS t FROM in_app_notifications WHERE recipient_id = $1;`, [over.participantId])).rows;
    check('93S.6 a customer data export and messages carry no trace of the case or of re-screening', !/suspicious|SA-0|concern|sanction|rescreen/i.test(exported) && !exported.includes(rec.tag + ' about') && msgs.every((m: any) => !/suspicious|sanction|compliance/i.test(m.t)), exported.slice(0, 300));

    const twin = await customer('LENDER', 'twin', 'Leela Rao', today);
    for (const p of [over, twin]) await db.query(`INSERT INTO verification_cases (auth_user_id, participant_id, verification_type, provider_name, status, input_identifier_masked, blind_index) VALUES ($1, $2, 'BANK_ACCOUNT', 'TEST', 'VERIFIED', 'XXXX4321', $3);`, [p.authUserId, p.participantId, rec.tag]);
    const patterns = await call(saGet, '/api/v1/admin/suspicious-activity', comp.token);
    const shared = patterns.json.indicators.find((i: any) => i.title === 'Shared bank account' && i.customers.includes(twin.participantId));
    const cleared = await call(saPost, '/api/v1/admin/suspicious-activity', comp.token, { key: shared?.key, outcome: 'NOT_SUSPICIOUS', reason: WHY });
    const later = await call(saGet, '/api/v1/admin/suspicious-activity', comp.token);
    check('93S.7 a shared bank account is shown as one plain sentence, and a person’s answer removes it', shared?.customers.length === 2 && !/score|risk/i.test(shared.explanation) && cleared.status === 200 && !later.json.indicators.some((i: any) => i.key === shared.key), [patterns.json, cleared.json]);

    // 101 shared accounts, all but one reviewed: the one left must still be shown.
    for (const p of [over, twin]) await db.query(
      `WITH u AS (INSERT INTO auth_users (email, password_hash, password_salt, role, status) SELECT $1 || n || $2, 'uat-disabled', 'uat', 'BORROWER', 'DISABLED' FROM generate_series(1, 101) n RETURNING id)
       INSERT INTO verification_cases (auth_user_id, participant_id, verification_type, provider_name, status, input_identifier_masked, blind_index)
       SELECT id, $3::bigint, 'BANK_ACCOUNT', 'TEST', 'VERIFIED', 'XXXX4321', $4 || '-' || row_number() OVER (ORDER BY id) FROM u;`, [`p${p.participantId}n`, rec.email('x'), p.participantId, rec.tag]);
    const many = (await openIndicators(db)).filter((i) => i.title === 'Shared bank account' && i.customers.includes(twin.participantId));
    for (const i of many.slice(0, 100)) await db.query(`INSERT INTO suspicious_indicator_reviews (indicator_key, outcome, reason, reviewed_by_user_id) VALUES ($1, 'NOT_SUSPICIOUS', $2, 1);`, [i.key, WHY]);
    const leftOver = (await call(saGet, '/api/v1/admin/suspicious-activity', comp.token)).json.indicators.filter((i: any) => i.customers.includes(twin.participantId) && i.title === 'Shared bank account');
    check('93S.8 reviewed patterns do not crowd out one nobody has looked at', many.length === 101 && leftOver.length === 1 && leftOver[0].key === many[100].key, [many.length, leftOver.length]);

    // ---- Providers ------------------------------------------------------------------------------------------
    const reg = await call(provGet, '/api/v1/admin/providers-register', others.auditor.token);
    const dv = reg.json.providers.find((p: any) => p.name === 'Deepvue');
    check('93P.1 only names and services are filled in; everything else is not recorded', reg.json.canEdit === false && reg.json.providers.length >= 6 && reg.json.providers.every((p: any) => p.agreementStatus === 'NOT_ON_FILE' && !p.agreementReference && !p.dueDiligenceDate && !p.riskRating && !p.nextReviewDate && p.inUse === null && !p.dataShared && !p.dataLocation), reg.json.providers);
    const save = (t: string, b: object) => call(provPost, '/api/v1/admin/providers-register', t, b);
    const noRef = await save(comp.token, { name: 'Test Provider', service: 'Testing', agreementStatus: 'SIGNED' });
    const added = await save(comp.token, { name: `=Test ${rec.tag}`, service: 'Testing', nextReviewDate: '2020-01-31', inUse: true });
    check('93P.2 a signed agreement needs its reference; auditors cannot edit', noRef.status === 400 && added.status === 200 && (await save(others.auditor.token, { name: 'Test', service: 'Testing' })).status === 403, [noRef.json, added.json]);
    const assess = (t: string, b: object) => call(assessPost, '/api/v1/admin/providers-register/assessments', t, b);
    const answers = { serviceAsAgreed: true, dataProtected: true, dataInIndia: false, auditAccess: true, exitPlan: true };
    const a0 = await assess(comp.token, { providerId: added.json.id, year: Number(today.slice(0, 4)), pricingKeptInHouse: false, answers, findings: WHY });
    const idOf = async () => (await call(provGet, '/api/v1/admin/providers-register', comp.token)).json.providers.find((p: any) => p.id === added.json.id).assessments[0];
    const x0 = await idOf();
    const own = await assess(comp.token, { assessmentId: x0.id, approve: true, reason: WHY });
    const pricing = await assess(admin.token, { assessmentId: x0.id, approve: true, reason: WHY });
    const rej = await assess(admin.token, { assessmentId: x0.id, approve: false, reason: WHY });
    await assess(comp.token, { providerId: added.json.id, year: Number(today.slice(0, 4)), pricingKeptInHouse: true, answers, findings: WHY });
    const good = await assess(admin.token, { assessmentId: (await idOf()).id, approve: true, reason: WHY });
    check('93P.3 a different person approves, and never when pricing decisions are outsourced', a0.status === 200 && own.status === 403 && pricing.status === 409 && rej.status === 200 && good.status === 200, [a0.json, own.json, pricing.json, rej.json, good.json]);
    const csvRes: Response = await provGet(new NextRequest('http://localhost:3000/api/v1/admin/providers-register?format=csv', { headers: { authorization: `Bearer ${others.auditor.token}` } }));
    const csv = await csvRes.text();
    check('93P.4 the CSV says "Not recorded" and cannot run formulas', csv.includes('"Not recorded"') && csv.includes(`"'=Test ${rec.tag}"`) && /Deepvue/.test(csv) && Boolean(dv), csv.slice(0, 300));

    // ---- Compliance centre ----------------------------------------------------------------------------------
    const [full1, narrow] = [await call(centreGet, '/api/v1/admin/compliance-centre', comp.token), await call(centreGet, '/api/v1/admin/compliance-centre', others.maker.token)];
    const hrefs = (r: any) => r.json.attention.items.map((i: any) => i.href);
    check('93C.1 the centre shows each role only the lines it may open', hrefs(full1).length === 4 && hrefs(narrow).join() === '/admin/kyc-refresh' && !/uspicious|sanctions lists|possible match/.test(JSON.stringify(narrow.json.attention)) && full1.json.attention.items.some((i: any) => /1 review overdue/.test(i.text)), [full1.json.attention, narrow.json.attention]);

    // ---- Before migration 083 ---------------------------------------------------------------------------------
    const ROLLBACK = new Error('P93_ROLLBACK');
    let before: any = null;
    try {
      await db.withTransaction(async (tx: any) => {
        await tx.query(`ALTER TABLE kyc_refresh_declarations RENAME TO kyc_refresh_declarations_off;`);
        before = await complianceAttention(tx, 'COMPLIANCE');
        throw ROLLBACK;
      });
    } catch (e) { if (e !== ROLLBACK) throw e; }
    check('93C.2 before the database update the centre still opens', before?.schemaReady === false && before.items.length === 0, before);
    check('93C.3 dates are Indian calendar dates', indiaDate(new Date('2026-12-23T20:00:00Z')) === '2026-12-24');
  } catch (e: any) {
    errors.push(`93 suite crashed: ${String(e?.stack || e).slice(0, 700)}`);
    console.log(errors[errors.length - 1]);
  } finally {
    await db.query(`UPDATE participants SET status = 'ACTIVE' WHERE id = ANY($1::bigint[]);`, [parkedPeople]);
    // Leave the shared test database as it was for the suites that follow.
    for (const s of savedSources) await db.query(`UPDATE aml_screening_sources SET sha256_checksum = $2, refresh_status = $3, last_refreshed_at = $4 WHERE source_code = $1;`, [s.source_code, s.sha256_checksum, s.refresh_status, s.last_refreshed_at]);
    await db.query(`DELETE FROM aml_sanctions_entries WHERE reference_number LIKE $1;`, [`${rec.tag}%`]);
    await disableUatData(db, rec);
  }
  return { passed, failed: errors.length, errors };
}
