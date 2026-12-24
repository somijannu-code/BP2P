// Phase 90 — staff income checks by two people, staff access to documents, and the underwriting request page.
// Everything goes through the real route handlers on PGlite with synthetic borrowers, staff and documents.
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { BASE, UatRecorder, call, checkIncomeViaApi, createStaff, disableUatData, newTag, onboardBorrowerViaApi, openDocumentAs, uploadIncomeDocument, type Actor } from '../../scripts/uat/uat-kit';
import { acceptedDeclarations } from '../helpers/borrower-declarations';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { ParticipantEligibilityService } from '../../src/lib/compliance/eligibility/service';
import { MarketplaceService } from '../../src/lib/marketplace/service';
import { INCOME_CHECK_VALID_DAYS, loadIncomeState, loadIncomeStates } from '../../src/lib/income/income-state';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { plainRules } from '../../src/lib/underwriting/rule-plain';
import { getListingInsights } from '../../src/lib/marketplace/listing-insights';
import { POST as recordIncome, GET as listIncome } from '../../src/app/api/v1/admin/income-checks/route';
import { POST as decideIncome } from '../../src/app/api/v1/admin/income-checks/[id]/decision/route';
import { GET as requestDetail } from '../../src/app/api/v1/admin/underwriting/[requestId]/route';
import { GET as queue, POST as review } from '../../src/app/api/v1/admin/underwriting/route';
import { POST as saveApplicationProfile } from '../../src/app/api/v1/underwriting/profile/route';
import { POST as runPolicyCheck } from '../../src/app/api/v1/underwriting/applications/route';
import { PUT as saveProfile, GET as readProfile } from '../../src/app/api/v1/borrower/profile/route';
import { GET as staffBorrower } from '../../src/app/api/v1/admin/borrowers/[id]/route';
import { GET as staffDocuments } from '../../src/app/api/v1/admin/documents/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '..', '..');

async function put(handler: any, url: string, token: string, body: unknown) {
  const res: Response = await handler(new NextRequest(`${BASE}${url}`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json().catch(() => null) };
}

export async function runPhase90IncomeCheckTests(): Promise<SuiteResult> {
  console.log('\n=== Phase 90: income checks, documents and underwriting ===\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`90 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 500)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p90'));
  const today = istBusinessDate();
  const monthStart = new Date(Date.parse(`${today}T00:00:00Z`) - 40 * 86_400_000).toISOString().slice(0, 10);
  try {
    const opsMaker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const maker = await createStaff(db, rec, 'UNDERWRITER');
    const secondUnderwriter = await createStaff(db, rec, 'UNDERWRITER');
    const compliance = await createStaff(db, rec, 'COMPLIANCE');
    const auditor = await createStaff(db, rec, 'AUDITOR');
    const b = await onboardBorrowerViaApi(db, rec, 'borrower', opsMaker, checker, { skipIncomeCheck: true });
    const other = await onboardBorrowerViaApi(db, rec, 'other', opsMaker, checker, { skipIncomeCheck: true });
    check('90.1 the test borrowers were onboarded through the real routes', rec.outcome === 'PASS', rec.steps.filter((s) => s.status === 'FAIL'));

    const saveWork = (a: Actor, net: string, employer = 'Synthetic Works Pvt Ltd') => call(saveApplicationProfile, '/api/v1/underwriting/profile', a.token, {
      employmentType: 'SALARIED', employerName: employer, employmentDurationMonths: 30, grossMonthlyIncomePaise: net, netMonthlyIncomePaise: net,
      monthlyHouseholdExpensesPaise: '2000000', liabilities: [{ lenderName: 'Synthetic Bank', liabilityType: 'PERSONAL_LOAN', outstandingPrincipalPaise: '5000000', monthlyEmiPaise: '500000', remainingTenureMonths: 12 }],
    });
    const newRequest = async (a: Actor, amount: bigint) => {
      const pc = await call(runPolicyCheck, '/api/v1/underwriting/applications', a.token, { requestedAmountPaise: amount.toString(), requestedTenureMonths: 12, loanPurpose: 'Home Renovation' });
      const draft = await BorrowerLoanRequestService.createDraft({ authUserId: a.authUserId, requestedAmountPaise: amount, requestedTenureMonths: 12, loanPurpose: 'Home Renovation' } as any);
      const sent = await BorrowerLoanRequestService.submitRequest({ loanRequestId: draft.id, authUserId: a.authUserId, consentAccepted: true, declaredOtherP2pOutstandingPaise: '0', ...acceptedDeclarations() } as any);
      return { id: sent.id, policyStatus: pc.status };
    };
    // The onboarding fixture declared ₹1,00,000 on the profile; the application says the same.
    await saveWork(b, '10000000');
    const req1 = await newRequest(b, 5000000n);

    // ---- 1. What borrowers type is only ever declared -------------------------------------------------------------
    const p1 = await put(saveProfile, '/api/v1/borrower/profile', b.token, { monthlyIncomePaise: '10000000' });
    const prof = (await db.query(`SELECT declared_monthly_income_paise::text AS d, verified_monthly_income_paise AS v FROM borrower_profiles WHERE participant_id = $1;`, [b.participantId])).rows[0];
    check('90.2 a typed income is saved as declared and never as checked', p1.status === 200 && prof.d === '10000000' && prof.v === null, { p1: p1.status, prof });

    // ---- 2. The migration moves unchecked figures, keeps every old figure, and can run twice ------------------------
    await db.query(`UPDATE borrower_profiles SET verified_monthly_income_paise = 7777700, declared_monthly_income_paise = NULL WHERE participant_id = $1;`, [other.participantId]);
    const sql = fs.readFileSync(path.join(ROOT, 'src/db/migrations/077_income_check_evidence.sql'), 'utf8');
    const run = (c: any) => (typeof c.exec === 'function' ? c.exec(sql) : c.query(sql));
    await run(db);
    await run(db);
    const moved = (await db.query(`SELECT declared_monthly_income_paise::text AS d, verified_monthly_income_paise AS v FROM borrower_profiles WHERE participant_id = $1;`, [other.participantId])).rows[0];
    const kept = (await db.query(`SELECT previous_verified_paise::text AS p FROM income_reclassifications WHERE participant_id = $1;`, [other.participantId])).rows;
    check('90.3 migration 077 turns an unchecked "verified" income into a declared one, keeps the old figure on record, and is safe to run again',
      moved.d === '7777700' && moved.v === null && kept.length === 1 && kept[0].p === '7777700', { moved, kept });
    await db.query(`UPDATE borrower_profiles SET verified_monthly_income_paise = 9999900 WHERE participant_id = $1;`, [other.participantId]);
    const fake = await loadIncomeState(db, other.participantId);
    const staffView = await call(staffBorrower, `/api/v1/admin/borrowers/${other.participantId}`, compliance.token, undefined, { id: other.participantId });
    check('90.4 a figure in the verified column with no confirmed check behind it is not treated or shown as checked',
      fake?.verified === false && fake.verifiedPaise === null && staffView.json?.borrower?.profile?.verifiedMonthlyIncomePaise === '0', { fake, v: staffView.json?.borrower?.profile });
    await db.query(`UPDATE borrower_profiles SET verified_monthly_income_paise = NULL WHERE participant_id = $1;`, [other.participantId]);

    // ---- 3. Opening documents ----------------------------------------------------------------------------------------
    const slip = await uploadIncomeDocument(b);
    const foreign = await uploadIncomeDocument(other);
    const logCount = async (user: number, outcome: string) => Number((await db.query(`SELECT COUNT(*)::int AS n FROM kyc_document_access_log WHERE document_id = $1 AND accessed_by_user_id = $2 AND outcome = $3;`, [slip.documentId, user, outcome])).rows[0].n);
    const reviewerOpen = await openDocumentAs(compliance, slip.documentId!);
    const opsOpen = await openDocumentAs(opsMaker, slip.documentId!);
    const auditorOpen = await openDocumentAs(auditor, slip.documentId!);
    const otherOpen = await openDocumentAs(other, slip.documentId!);
    check('90.5 staff who review can open a customer\u2019s file and it is logged; operations makers, auditors and other customers cannot',
      slip.status === 201 && reviewerOpen === 200 && (await logCount(compliance.authUserId, 'GRANTED')) === 2 && opsOpen === 403 && auditorOpen === 403 && otherOpen === 404 && (await logCount(other.authUserId, 'DENIED')) === 1,
      { slip, opsOpen, auditorOpen, otherOpen });
    const infected = await uploadIncomeDocument(b, 'BANK_STATEMENT');
    await db.query(`UPDATE kyc_documents SET malware_scan_status = 'INFECTED' WHERE id = $1;`, [infected.documentId]);
    check('90.6 a file that failed the malware check stays closed to staff', (await openDocumentAs(checker, infected.documentId!)) === 423);
    const register = await call(staffDocuments, '/api/v1/admin/documents', checker.token);
    const registerAuditor = await call(staffDocuments, '/api/v1/admin/documents', auditor.token);
    check('90.7 the documents screen offers files only to roles that may open them', register.json?.canOpenFiles === true && register.json.documents.some((d: any) => d.has_stored_file === true) && registerAuditor.json?.canOpenFiles === false,
      { a: register.json?.canOpenFiles, b: registerAuditor.json?.canOpenFiles });

    // ---- 4. Maker step -------------------------------------------------------------------------------------------------
    const good = { loanRequestId: req1.id, basis: 'PAYSLIPS', monthlyIncomePaise: '6000000', periodFrom: monthStart, periodTo: today, documentIds: [slip.documentId], note: 'Payslip shows take-home pay of 60,000.' };
    const record = (a: Actor, body: Record<string, unknown> = {}) => call(recordIncome, '/api/v1/admin/income-checks', a.token, { ...good, ...body });
    const refused = [await record(b), await record(compliance), await record(opsMaker), await record(checker), await record(auditor)].map((r) => r.status);
    check('90.8 only staff who review loan requests can record an income', refused.every((s) => s === 403), refused);
    const unopened = await record(maker);
    check('90.9 the maker must open the documents first', unopened.status === 409 && unopened.json.code === 'DOCUMENTS_NOT_OPENED', unopened);
    await openDocumentAs(maker, slip.documentId!);
    await openDocumentAs(maker, foreign.documentId!);
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const bad = {
      foreignDoc: await record(maker, { documentIds: [foreign.documentId] }), infected: await record(maker, { documentIds: [slip.documentId, infected.documentId] }), noDocs: await record(maker, { documentIds: [] }),
      wrongBasis: await record(maker, { basis: 'BANK_STATEMENT' }), zero: await record(maker, { monthlyIncomePaise: '0' }), decimal: await record(maker, { monthlyIncomePaise: '100.5' }), huge: await record(maker, { monthlyIncomePaise: '99999999999' }),
      old: await record(maker, { periodFrom: '2010-01-01', periodTo: '2010-01-31' }), oneDay: await record(maker, { periodFrom: today, periodTo: today }), backwards: await record(maker, { periodFrom: today, periodTo: '2026-01-01' }), future: await record(maker, { periodTo: tomorrow }), note: await record(maker, { note: 'ok' }), noRequest: await record(maker, { loanRequestId: '' }),
    };
    check('90.10 bad input is refused in plain words: another customer\u2019s file, blocked file, no file, wrong kind, bad amounts, bad dates, no note',
      Object.values(bad).every((r) => r.status === 400 && r.json.code === 'VALIDATION_ERROR' && !/_/.test(r.json.error)), Object.fromEntries(Object.entries(bad).map(([k, r]) => [k, [r.status, r.json?.error]])));
    const r1 = await record(maker);
    const again = await record(maker);
    const pendingState = await loadIncomeState(db, b.participantId);
    check('90.11 a recorded income waits for a second person: nothing counts as checked yet, and only one can wait at a time',
      r1.status === 201 && r1.json.check.version === 1 && again.status === 409 && pendingState?.verified === false && pendingState.verificationStatus === 'SELF_DECLARED', { r1, again, pendingState });

    // ---- 5. Checker step -------------------------------------------------------------------------------------------------
    const id1 = String(r1.json.check.id);
    const decide = (a: Actor, id: string, decision: string, note = 'I read the same payslip and agree.') => call(decideIncome, `/api/v1/admin/income-checks/${id}/decision`, a.token, { decision, note }, { id });
    const self = await decide(maker, id1, 'CONFIRM');
    const wrongRole = [await decide(compliance, id1, 'CONFIRM'), await decide(opsMaker, id1, 'CONFIRM'), await decide(b, id1, 'CONFIRM')].map((r) => r.status);
    const blind = await decide(checker, id1, 'CONFIRM');
    const noNote = await decide(checker, id1, 'CONFIRM', 'fine');
    check('90.12 the maker cannot confirm their own figure, other roles cannot, and the checker must open the file and write a reason',
      self.status === 403 && self.json.code === 'INCOME_CHECK_SAME_PERSON' && wrongRole.every((s) => s === 403) && blind.status === 409 && noNote.status === 400, { self, wrongRole, blind, noNote });
    await openDocumentAs(checker, slip.documentId!);
    const before = (await db.query(`SELECT underwriting_assessment_id FROM borrower_loan_requests WHERE id = $1;`, [req1.id])).rows[0].underwriting_assessment_id;
    const ok = await decide(checker, id1, 'CONFIRM');
    const st = await loadIncomeState(db, b.participantId);
    const row = (await db.query(`SELECT status, maker_auth_user_id AS maker_user_id, checker_auth_user_id AS checker_user_id, decided_at, evidence FROM income_verification_reviews WHERE id = $1;`, [id1])).rows[0];
    const audits = (await db.query(`SELECT action_type, actor_id FROM audit_events WHERE target_entity_type = 'INCOME_CHECK' AND target_entity_id = $1 ORDER BY id;`, [id1])).rows;
    check('90.13 a confirmed income is checked at the figure found, with both people, the evidence and an audit trail',
      ok.status === 200 && st?.verified === true && st.verifiedPaise === 6000000n && st.declaredPaise === 10000000n && st.verificationStatus === 'DOCUMENT_VERIFIED' && row.status === 'APPROVED' &&
      Number(row.maker_user_id) === maker.authUserId && Number(row.checker_user_id) === checker.authUserId && JSON.stringify(row.evidence).includes(slip.documentId!) &&
      audits.map((a: any) => a.action_type).join() === 'INCOME_CHECK_RECORDED,INCOME_CHECK_CONFIRMED', { ok, st, row, audits });
    const lr = (await db.query(
      `SELECT lr.underwriting_assessment_id AS a, ua.total_verified_monthly_income_paise::text AS v, ua.recommendation, ua.dti_ratio_bps, ua.rule_results, ua.assessment_version FROM borrower_loan_requests lr JOIN underwriting_assessments ua ON ua.id = lr.underwriting_assessment_id WHERE lr.id = $1;`, [req1.id])).rows[0];
    const rules = typeof lr.rule_results === 'string' ? JSON.parse(lr.rule_results) : lr.rule_results;
    check('90.14 the existing policy check ran again with the checked figure (EMI ₹5,000 of ₹60,000 is 8.33%, not 5% of the declared ₹1,00,000), can now say the request meets policy, and the request points to it',
      lr.a !== before && lr.v === '6000000' && Number(lr.dti_ratio_bps) === 833 && rules.find((x: any) => x.ruleId === 'R-INC-002')?.passed === true && lr.recommendation === 'APPROVE_RECOMMENDATION', { before, lr: { ...lr, rule_results: undefined } });
    const twice = await decide(secondUnderwriter, id1, 'RETURN');
    let blocked = 0;
    for (const q of [`UPDATE income_verification_reviews SET verified_monthly_income_paise = 1 WHERE id = ${id1}`, `UPDATE income_verification_reviews SET status = 'REJECTED' WHERE id = ${id1}`, `DELETE FROM income_verification_reviews WHERE id = ${id1}`]) {
      try { await db.query(q); } catch (e: any) { if (/APPEND_ONLY/.test(e.message)) blocked++; }
    }
    check('90.15 a decided check cannot be decided again, changed or deleted', twice.status === 409 && blocked === 3, { twice, blocked });

    // ---- 6. The request page -----------------------------------------------------------------------------------------------
    const detail = await call(requestDetail, `/api/v1/admin/underwriting/${req1.id}`, checker.token, undefined, { requestId: req1.id });
    const d = detail.json;
    check('90.16 the request page has the borrower, declared and checked income, documents, EMIs, the policy check in plain words and the history',
      detail.status === 200 && d.income.declaredPaise === '10000000' && d.income.verifiedPaise === '6000000' && d.income.checks.length === 1 && d.documents.find((x: any) => x.id === slip.documentId)?.openedByYou === true &&
      d.emis.loans[0].monthlyEmiPaise === '500000' && d.policyCheck.usedCheckedIncome === true && d.policyCheck.rules.length >= 10 && d.policyCheck.rules.every((x: any) => !/_/.test(x.title + x.found + (x.needed || ''))) &&
      d.history.some((h: any) => h.type === 'SUBMITTED') && d.viewer.canDecide === true && d.viewer.canRecordIncome === false, { status: detail.status, income: d?.income, rules: d?.policyCheck?.rules, viewer: d?.viewer });
    const outsiders = [await call(requestDetail, `/x`, b.token, undefined, { requestId: req1.id }), await call(requestDetail, `/x`, opsMaker.token, undefined, { requestId: req1.id }), await call(requestDetail, `/x`, null, undefined, { requestId: req1.id })].map((r) => r.status);
    const auditorDetail = await call(requestDetail, `/x`, auditor.token, undefined, { requestId: req1.id });
    const missing = [await call(requestDetail, `/x`, checker.token, undefined, { requestId: '00000000-0000-4000-8000-000000000000' }), await call(requestDetail, `/x`, checker.token, undefined, { requestId: 'nope' })].map((r) => r.status);
    check('90.17 customers and roles without the underwriting queue are refused, auditors see no documents, unknown requests are not found, and views are audited',
      outsiders.join() === '403,403,401' && auditorDetail.status === 200 && auditorDetail.json.documentsHidden === true && auditorDetail.json.documents.length === 0 && missing.join() === '404,404' &&
      Number((await db.query(`SELECT COUNT(*)::int AS n FROM audit_events WHERE action_type = 'ADMIN_LOAN_REQUEST_VIEWED' AND target_entity_id = $1;`, [req1.id])).rows[0].n) === 2, { outsiders, missing, a: auditorDetail.status });
    const list = await call(queue, '/api/v1/admin/underwriting?limit=100', checker.token);
    check('90.18 the queue says whether each income is checked or declared', list.json.queue.find((q: any) => q.id === req1.id)?.income?.checked === true && !('verified_monthly_income_paise' in (list.json.queue[0] || {})), list.json.queue?.[0]);

    // ---- 7. Approving -------------------------------------------------------------------------------------------------------
    const act = (a: Actor, id: string, body: Record<string, unknown>) => call(review, '/api/v1/admin/underwriting', a.token, { loanRequestId: id, ...body });
    const recommend = async (id: string) => [await act(maker, id, { action: 'START_REVIEW' }), await act(maker, id, { action: 'MAKER_RECOMMENDATION', recommendation: 'APPROVE_RECOMMENDATION', notes: 'Affordable on the figures I saw.' })].map((r) => r.status);
    await recommend(req1.id);
    const approve1 = await act(checker, req1.id, { action: 'CHECKER_DECISION', decision: 'APPROVE_FOR_NEXT_STAGE', notes: 'Income checked, burden is low.' });
    check('90.19 a request with a checked income is approved without an exception', approve1.status === 200 && approve1.json.loanRequest.status === 'APPROVED_FOR_NEXT_STAGE', approve1);
    const elig1 = await ParticipantEligibilityService.evaluateBorrowerEligibility(BigInt(b.participantId), 'LOAN_FORMATION_READINESS', db, { loanRequestId: req1.id });
    const incomeRule = (e: any) => e.ruleEvaluations.find((r: any) => r.ruleId === 'RULE-BRW-INCOME');
    check('90.20 a checked income passes the income rule at loan formation', incomeRule(elig1).passed === true && elig1.isEligible, elig1.blockers);

    await saveWork(other, '5000000');
    await put(saveProfile, '/api/v1/borrower/profile', other.token, { monthlyIncomePaise: '5000000' });
    const req2 = await newRequest(other, 3000000n);
    const eligBefore = await ParticipantEligibilityService.evaluateBorrowerEligibility(BigInt(other.participantId), 'LOAN_FORMATION_READINESS', db, { loanRequestId: req2.id });
    await recommend(req2.id);
    const noCheck = await act(checker, req2.id, { action: 'CHECKER_DECISION', decision: 'APPROVE_FOR_NEXT_STAGE', notes: 'Looks fine to me today.' });
    const shortWhy = await act(checker, req2.id, { action: 'CHECKER_DECISION', decision: 'APPROVE_FOR_NEXT_STAGE', notes: 'Looks fine to me today.', incomeExceptionReason: 'ok' });
    check('90.21 a request whose income nobody checked cannot be approved, and cannot pass the income rule',
      noCheck.status === 409 && noCheck.json.code === 'INCOME_NOT_CHECKED' && shortWhy.status === 409 && incomeRule(eligBefore).passed === false &&
      (await db.query(`SELECT status FROM borrower_loan_requests WHERE id = $1;`, [req2.id])).rows[0].status === 'UNDER_OPERATIONS_REVIEW', { noCheck, shortWhy, rule: incomeRule(eligBefore) });
    const why = 'Employer letter seen at the branch; payslip upload failed twice.';
    const exception = await act(checker, req2.id, { action: 'CHECKER_DECISION', decision: 'APPROVE_FOR_NEXT_STAGE', notes: 'Approving as a recorded exception.', incomeExceptionReason: why });
    const exAudit = (await db.query(`SELECT actor_id, details FROM audit_events WHERE action_type = 'INCOME_EXCEPTION_RECORDED' AND target_entity_id = $1;`, [req2.id])).rows;
    const d2 = (await call(requestDetail, `/x`, compliance.token, undefined, { requestId: req2.id })).json;
    const eligAfter = await ParticipantEligibilityService.evaluateBorrowerEligibility(BigInt(other.participantId), 'LOAN_FORMATION_READINESS', db, { loanRequestId: req2.id });
    const eligOther = await ParticipantEligibilityService.evaluateBorrowerEligibility(BigInt(other.participantId), 'LOAN_FORMATION_READINESS', db);
    check('90.22 a checker can approve with a recorded reason: audited, shown on the request, and good for that request only',
      exception.status === 200 && exAudit.length === 1 && Number(exAudit[0].actor_id) === checker.authUserId && JSON.stringify(exAudit[0].details).includes('Employer letter') && d2.request.incomeException?.reason === why &&
      incomeRule(eligAfter).passed === true && /exception/.test(incomeRule(eligAfter).reason) && incomeRule(eligOther).passed === false, { exception: exception.status, exAudit, ex: d2.request?.incomeException, a: incomeRule(eligAfter), o: incomeRule(eligOther) });

    // ---- 8. What lenders are told ---------------------------------------------------------------------------------------------
    const listed = async (id: string) => {
      const l = await MarketplaceService.createListingFromLoanRequest({ loanRequestId: id, actorUserId: opsMaker.authUserId, actorRole: 'OPERATIONS_MAKER', options: { notes: 'Synthetic listing for the test' } });
      rec.listings.push(String(l.id));
      await db.query(`UPDATE marketplace_listings SET status = 'ACTIVE' WHERE id = $1;`, [String(l.id)]);
      const o = (await MarketplaceService.getOpportunityDetails(String(l.id))).opportunity;
      return { o, insight: (await getListingInsights(db, String(l.id)))!.borrowerProfile };
    };
    const l1 = await listed(req1.id);
    await db.query(`UPDATE borrower_financial_profiles SET employer_name = NULL, occupation_category = NULL WHERE auth_user_id = $1;`, [other.authUserId]);
    const l2 = await listed(req2.id);
    check('90.23 a listing keeps where its income came from: checked by Bankscart (₹60,000 found) or declared by the borrower',
      l1.o.borrowerIncomeBasis === 'DOCUMENTS_CHECKED' && l1.o.borrowerIncomeBracket === '₹50,000 - ₹75,000' && l1.insight.incomeBasis === 'DOCUMENTS_CHECKED' &&
      l2.o.borrowerIncomeBasis === 'DECLARED' && l2.insight.incomeBasis === 'DECLARED', { l1, l2 });
    check('90.24 the loan purpose is never shown as an industry, and no city is invented', l2.o.borrowerIndustry === null && l1.o.borrowerCityTier === null && l1.o.borrowerIndustry !== null, { i: l2.o.borrowerIndustry, c: l1.o.borrowerCityTier });

    // ---- 9. Going out of date ----------------------------------------------------------------------------------------------------
    await saveWork(b, '10000000');
    const same = await loadIncomeState(db, b.participantId);
    await put(saveProfile, '/api/v1/borrower/profile', b.token, { monthlyIncomePaise: '25000000' });
    const stale = await loadIncomeState(db, b.participantId);
    const figure = (await db.query(`SELECT verified_monthly_income_paise::text AS m, out_of_date_reason AS r FROM income_verification_reviews WHERE id = $1;`, [id1])).rows[0];
    const col = (await db.query(`SELECT verified_monthly_income_paise AS v FROM borrower_profiles WHERE participant_id = $1;`, [b.participantId])).rows[0].v;
    const own = await call(readProfile, '/api/v1/borrower/profile', b.token);
    await put(saveProfile, '/api/v1/borrower/profile', b.token, { monthlyIncomePaise: '10000000' });
    const reverted = await loadIncomeState(db, b.participantId);
    check('90.25 saving the same details keeps the check; a changed declared income ends it for good without touching the checked figure',
      same?.verified === true && stale?.verified === false && stale.outOfDate === 'DECLARED_INCOME_CHANGED' && figure.m === '6000000' && figure.r === 'DECLARED_INCOME_CHANGED' && col === null &&
      own.json.profile.employment.incomeVerificationStatus === 'SELF_DECLARED' && reverted?.verified === false, { same: same?.verified, stale, figure, col, own: own.json?.profile?.employment, reverted: reverted?.outOfDate });
    const re = await checkIncomeViaApi(b, maker, checker, '6100000');
    const v2 = await loadIncomeState(db, b.participantId);
    await saveWork(b, '10000000', 'A Different Employer Ltd');
    const moved2 = await loadIncomeState(db, b.participantId);
    check('90.26 a new check makes a new version; changing employer ends that one too', re.ok && v2?.verifiedPaise === 6100000n && v2.check?.version === 2 && moved2?.verified === false && moved2.outOfDate === 'EMPLOYER_CHANGED', { re, v2, moved2 });
    const re3 = await checkIncomeViaApi(b, maker, checker, '6200000');
    const later = new Date(Date.parse(`${today}T00:00:00Z`) + (INCOME_CHECK_VALID_DAYS + 1) * 86400000).toISOString().slice(0, 10);
    const aged = (await loadIncomeStates(db, [b.participantId], later)).get(b.participantId);
    const stillGood = (await loadIncomeStates(db, [b.participantId], new Date(Date.parse(`${today}T00:00:00Z`) + INCOME_CHECK_VALID_DAYS * 86400000).toISOString().slice(0, 10))).get(b.participantId);
    check(`90.27 a check is good for ${INCOME_CHECK_VALID_DAYS} days and then goes out of date`, re3.ok && stillGood?.verified === true && aged?.verified === false && aged.outOfDate === 'TOO_OLD', { re3, aged });
    // Declared after the maker recorded, before the checker decided.
    const slip2 = await uploadIncomeDocument(other);
    for (const a of [maker, checker]) await openDocumentAs(a, slip2.documentId!);
    const r2 = await record(maker, { loanRequestId: req2.id, documentIds: [slip2.documentId] });
    await put(saveProfile, '/api/v1/borrower/profile', other.token, { monthlyIncomePaise: '12000000' });
    const changed = await decide(checker, String(r2.json?.check?.id), 'CONFIRM');
    const returned = await decide(checker, String(r2.json?.check?.id), 'RETURN', 'The borrower changed their income meanwhile.');
    check('90.28 if the borrower changes their income in between, it cannot be confirmed, only returned', r2.status === 201 && changed.status === 409 && changed.json.code === 'INCOME_DECLARATION_CHANGED' && returned.status === 200 && (await loadIncomeState(db, other.participantId))?.verified === false, { r2, changed, returned });
    const hist = await call(listIncome, `/api/v1/admin/income-checks?participantId=${b.participantId}`, auditor.token);
    const histCustomer = await call(listIncome, `/api/v1/admin/income-checks?participantId=${b.participantId}`, b.token);
    check('90.29 the full history is kept for staff and closed to customers', hist.status === 200 && hist.json.checks.length === 3 && hist.json.viewer.canRecord === false && histCustomer.status === 403, { s: hist.status, n: hist.json?.checks?.length, c: histCustomer.status });

    // ---- 10. Before the database update --------------------------------------------------------------------------------------------
    await db.query(`ALTER TABLE income_verification_reviews RENAME COLUMN evidence TO evidence_hidden;`);
    try {
      const d3 = await call(requestDetail, `/x`, checker.token, undefined, { requestId: req2.id });
      const q3 = await call(queue, '/api/v1/admin/underwriting', checker.token);
      const save3 = await put(saveProfile, '/api/v1/borrower/profile', b.token, { monthlyIncomePaise: '10000000' });
      const rec3 = await record(maker);
      const elig3 = await ParticipantEligibilityService.evaluateBorrowerEligibility(BigInt(b.participantId), 'GENERAL_ELIGIBILITY', db);
      check('90.30 before migration 077 the screens and profile saves keep working and the income check says what is missing',
        d3.status === 200 && d3.json.income.schemaReady === false && q3.status === 200 && save3.status === 200 && rec3.status === 503 && /077/.test(rec3.json.error) && !!incomeRule(elig3), { d3: d3.status, q3: q3.status, save3: save3.status, rec3 });
    } finally {
      await db.query(`ALTER TABLE income_verification_reviews RENAME COLUMN evidence_hidden TO evidence;`);
    }
    check('90.31 plain rule text covers every rule and survives unknown ones', plainRules([{ ruleId: 'R-NEW', name: 'A new rule', passed: false, actualValue: 1, thresholdValue: 2 }])[0].title === 'A new rule' && plainRules(null as any).length === 0);
  } catch (e: any) {
    check('90.x the suite ran to the end', false, e?.stack || e?.message);
  } finally {
    await disableUatData(db, rec).catch(() => undefined);
  }
  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  runPhase90IncomeCheckTests().then((r) => { console.log(`\n${r.passed} passed, ${r.failed} failed`); process.exit(r.failed ? 1 : 0); });
}
