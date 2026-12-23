// Phase 82: one onboarding journey — Deepvue identity workflow first, the wizard asks only what it cannot give.
// Fake workflows client (getRun + getRunReport); no live calls. Synthetic identities and accounts only.
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, createParticipantUser } from '../../scripts/uat/uat-kit';
import { WorkflowKycProcessor } from '../../src/lib/kyc/identity/workflow-kyc-processor';
import { BorrowerOnboardingService } from '../../src/lib/onboarding/borrower';
import { LenderOnboardingService } from '../../src/lib/onboarding/lender';
import { onboardingJourney } from '../../src/lib/onboarding/journey';
import { bankFromReport, workflowIdentityState } from '../../src/lib/onboarding/workflow-identity';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const WF = '4b1a1451-6e05-4d86-912d-34f71dfbb051';
const uuid = () => crypto.randomUUID();
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + crypto.randomInt(26))).join('');
const synthPan = () => `${letters(3)}P${letters(1)}${String(crypto.randomInt(1000, 9999))}${letters(1)}`;
const synthAccount = () => {
  let acc = '';
  do {
    acc = `9${String(crypto.randomInt(10_000_000, 99_999_999))}${String(crypto.randomInt(100, 999))}`;
  } while (acc.includes('7788'));
  return acc;
};
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const DOB = '1991-03-14';

function fixtureRun(id: string, fx: { pan: string; name: string; panStatus?: 'passed' | 'review' }): any {
  const panOk = (fx.panStatus || 'passed') === 'passed';
  return {
    id, workflow_id: WF, reference_id: `bc-x-${id.slice(0, 8)}`, status: 'completed', decision: panOk ? 'approve' : 'review',
    started_at: '2026-12-22T07:03:43Z', completed_at: '2026-12-22T07:10:49Z', error: null, action_required: null,
    checks: [
      panOk
        ? { key: 'pan_plus', label: 'PAN — verification', status: 'passed', data: { pan_number: fx.pan, full_name: fx.name.toUpperCase(), dob: dmy(DOB), aadhaar_linked: true, category: 'Individual', status: 'VALID', outcome_class: 'pass' } }
        : { key: 'pan_plus', label: 'PAN — verification', status: 'review', data: { outcome_class: 'review' } },
      { key: 'digilocker_access_token', label: 'DigiLocker User Details', status: 'passed', data: { name: fx.name, dob: dmy(DOB), gender: 'F', eaadhaar: 'Y', outcome_class: 'pass' } },
      { key: 'digilocker_eaadhaar', label: 'Aadhaar — verified via DigiLocker', status: 'passed',
        data: { aadhaar_masked: 'XXXXXXXX7788', name: fx.name, dob: dmy(DOB), gender: 'F', address: { dist: 'Nashik', state: 'Maharashtra', pc: '422001' }, outcome_class: 'pass' } },
      { key: 'liveness_check', label: 'Selfie — liveness check', status: 'passed', data: { is_live: true, score: 0.96, outcome_class: 'pass' } },
      { key: 'face_match', label: 'Selfie — face match', status: 'passed', data: { match: true, confidence: 0.94, liveness: true, outcome_class: 'pass' } },
      { key: 'penny_drop', label: 'Bank account — penny-drop verification', status: 'passed',
        data: { account_exists: true, account_state: 'ACTIVE', name_at_bank: fx.name.toUpperCase(), name_at_bank_cleaned: fx.name, utr: 'SYNTHUTR82', outcome_class: 'pass' } },
    ],
  };
}
const report = (accountShown: string, ifsc: string) => ({
  sections: [
    { key: 'bank', cards: [
      { node_id: 'n_collect_bank', entries: [{ label: 'Account number', value: accountShown }, { label: 'IFSC', value: ifsc }] },
      { node_id: 'n_bank', entries: [{ label: 'Account exists', value: 'Yes' }, { label: 'UTR', value: 'SYNTHUTR82' }] },
    ] },
  ],
});

export async function runPhase82OnboardingTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 82: one onboarding journey (identity workflow → details → submit)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; process.stdout.write(`  ✓ ${name}\n`); }
    else { errors.push(`82 ${name}: ${JSON.stringify(detail ?? '', (_, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 500)}`); process.stdout.write(`  ✗ ${name}\n`); }
  };
  const saved = { ...process.env };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p82'));
  const runs: Record<string, any> = {};
  const reports: Record<string, any> = {};
  let reportCalls = 0;
  const client: any = {
    getRun: async (id: string) => runs[id],
    getRunReport: async (id: string) => { reportCalls++; return reports[id]; },
  };
  const logged: string[] = [];
  const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const spy = (...a: unknown[]) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? v.toString() : v)))).join(' ')); };
  const secrets: string[] = [];

  const seed = async (kind: 'BORROWER' | 'LENDER', label: string, fx: { name: string; panStatus?: 'passed' | 'review' }, status = 'completed', rep?: any) => {
    const p = await createParticipantUser(db, rec, kind, label);
    const id = uuid();
    const pan = synthPan();
    secrets.push(pan);
    runs[id] = fixtureRun(id, { ...fx, pan });
    if (rep) reports[id] = rep;
    await db.query(
      `INSERT INTO identity_workflow_runs (participant_id, auth_user_id, workflow_id, run_id, reference_id, status, decision, checks, started_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
      [p.participantId, p.authUserId, WF, id, runs[id].reference_id, status, runs[id].decision]
    );
    if (status === 'completed') await WorkflowKycProcessor.process(id, { db, client });
    return { ...p, runId: id, pid: Number(p.participantId) };
  };
  const borrowerDetails = (pid: number, extra: Record<string, unknown> = {}): any => ({
    participantId: pid, firstName: 'Typed', lastName: 'Wrongname', dateOfBirth: '2001-01-01', gender: 'FEMALE',
    occupationType: 'SALARIED', sourceOfFunds: 'SALARY', annualIncomePaise: 120000000n,
    addressLine1: 'Sandbox Test Address 82', city: 'Nashik', state: 'Maharashtra', pincode: '422001', isPoliticallyExposed: false, ...extra,
  });
  const count = async (sql: string, args: unknown[]) => Number((await db.query(sql, args)).rows[0].n);
  const errOf = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e: any) { return String(e?.message || e); } };

  try {
    Object.assign(process.env, { FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'development', KYC_PROVIDER: 'sandbox' });
    console.log = spy as any; console.info = spy as any; console.warn = spy as any; console.error = spy as any;

    // ---- pure: report parsing
    const full = bankFromReport(report('50100012345678', 'hdfc0000123'));
    const masked = bankFromReport(report('XXXXXXXXXX5678', 'HDFC0000123'));
    const none = bankFromReport({ sections: [] });

    // (A) verified run; report gives the full account number → adopted as the payout account
    const accA = synthAccount(); secrets.push(accA);
    const a = await seed('BORROWER', 'jv', { name: 'Ritika Anand Joshi' }, 'completed', report(accA, 'HDFC0000123'));
    const decBeforeA = await count('SELECT COUNT(*)::int AS n FROM identity_verification_decisions WHERE participant_id = $1;', [a.pid]);
    const jA = await onboardingJourney(db, a.pid, 'BORROWER', { workflowAvailable: true, client });
    const jA2 = await onboardingJourney(db, a.pid, 'BORROWER', { workflowAvailable: true, client });
    const caseA = (await db.query(`SELECT to_jsonb(v) AS j FROM verification_cases v WHERE auth_user_id = $1 AND verification_type = 'BANK_ACCOUNT';`, [a.authUserId])).rows;
    const resA = await BorrowerOnboardingService.completeBorrowerOnboarding(borrowerDetails(a.pid), db, { workflowClient: client });
    const profA = (await db.query('SELECT first_name, last_name, date_of_birth FROM customer_profiles WHERE participant_id = $1;', [a.pid])).rows[0];
    const appA = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;', [a.pid])).rows[0];
    const decAfterA = await count('SELECT COUNT(*)::int AS n FROM identity_verification_decisions WHERE participant_id = $1;', [a.pid]);
    const panReqA = await count(`SELECT COUNT(*)::int AS n FROM identity_verification_requests WHERE participant_id = $1;`, [a.pid]);
    const jA3 = await onboardingJourney(db, a.pid, 'BORROWER', { workflowAvailable: true, client });
    const reportCallsAfterA = reportCalls;

    // (B) review run; report shows only a masked number → customer enters the account; must be the same one
    const accB = `${synthAccount().slice(0, 8)}4321`; secrets.push(accB);
    const b = await seed('BORROWER', 'jr', { name: 'Sameer Kulkarni Rao', panStatus: 'review' }, 'completed', report('XXXXXXXX4321', 'ICIC0000011'));
    const appB0 = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;', [b.pid])).rows[0];
    const jB = await onboardingJourney(db, b.pid, 'BORROWER', { workflowAvailable: true, client });
    const noBankErr = await errOf(() => BorrowerOnboardingService.completeBorrowerOnboarding(borrowerDetails(b.pid), db, { workflowClient: client }));
    const wrongAcc = `${synthAccount().slice(0, 8)}9999`; secrets.push(wrongAcc);
    const mismatchErr = await errOf(() => BorrowerOnboardingService.completeBorrowerOnboarding(borrowerDetails(b.pid, { bankAccountNumber: wrongAcc, bankIfsc: 'ICIC0000011' }), db, { workflowClient: client }));
    const resB = await BorrowerOnboardingService.completeBorrowerOnboarding(
      borrowerDetails(b.pid, { firstName: 'Sameer', lastName: 'Kulkarni Rao', dateOfBirth: DOB, bankAccountNumber: accB, bankIfsc: 'ICIC0000011' }), db, { workflowClient: client });
    const appB = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;', [b.pid])).rows[0];
    const casesB = await count(`SELECT COUNT(*)::int AS n FROM compliance_cases WHERE participant_id = $1 AND status = 'OPEN';`, [b.pid]);
    const bankB = (await db.query(`SELECT input_identifier_masked, status FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'BANK_ACCOUNT';`, [b.authUserId])).rows[0];
    const jB2 = await onboardingJourney(db, b.pid, 'BORROWER', { workflowAvailable: true, client });

    // (C) failed / still-running runs → submit blocked with a retry path
    const c1 = await seed('BORROWER', 'jf', { name: 'Pooja Menon Nair' }, 'failed');
    const c2 = await seed('BORROWER', 'jp', { name: 'Vikram Sethi Arora' }, 'running');
    const jC1 = await onboardingJourney(db, c1.pid, 'BORROWER', { workflowAvailable: true, client });
    const jC2 = await onboardingJourney(db, c2.pid, 'BORROWER', { workflowAvailable: true, client });
    const failErr = await errOf(() => BorrowerOnboardingService.completeBorrowerOnboarding(borrowerDetails(c1.pid, { pan: synthPan(), bankAccountNumber: synthAccount(), bankIfsc: 'HDFC0000123' }), db, { workflowClient: client }));
    const runErr = await errOf(() => BorrowerOnboardingService.completeBorrowerOnboarding(borrowerDetails(c2.pid), db, { workflowClient: client }));
    const profC1 = await count('SELECT COUNT(*)::int AS n FROM customer_profiles WHERE participant_id = $1;', [c1.pid]);

    // (D) lender with a verified run (report without account) → enters the account; no PAN re-check
    const accD = synthAccount(); secrets.push(accD);
    const d = await seed('LENDER', 'jl', { name: 'Anjali Deshmukh Patil' }, 'completed', { sections: [] });
    const resD = await LenderOnboardingService.completeLenderOnboarding({
      participantId: d.pid, firstName: 'X', lastName: 'Y', dateOfBirth: '2000-01-01', occupationType: 'SALARIED', sourceOfFunds: 'SALARY',
      bankAccountNumber: accD, bankIfsc: 'SBIN0001234', plannedP2pExposurePaise: 50000000n, declaredOutsideP2pExposurePaise: 0n, hasCaNetWorthCert: false,
      isPoliticallyExposed: false,
    } as any, db, { workflowClient: client });
    const panReqD = await count(`SELECT COUNT(*)::int AS n FROM identity_verification_requests WHERE participant_id = $1;`, [d.pid]);
    const lpD = await count('SELECT COUNT(*)::int AS n FROM lender_profiles WHERE participant_id = $1;', [d.pid]);

    // (E) existing non-workflow path is unchanged
    const e = await createParticipantUser(db, rec, 'BORROWER', 'jlegacy');
    const ePid = Number(e.participantId);
    const jE = await onboardingJourney(db, ePid, 'BORROWER', { workflowAvailable: false, client: null });
    const ePan = synthPan(); secrets.push(ePan);
    const resE = await BorrowerOnboardingService.completeBorrowerOnboarding(
      borrowerDetails(ePid, { firstName: 'Uat', lastName: 'Borrower', dateOfBirth: '1992-01-01', pan: ePan, bankAccountNumber: '50100087654321', bankIfsc: 'ICIC0000011', aadhaarConsent: true, livePhotoCaptureRef: `LIVE-${rec.tag}-e` }), db);
    const panReqE = await count(`SELECT COUNT(*)::int AS n FROM identity_verification_requests WHERE participant_id = $1;`, [ePid]);
    const stE = await workflowIdentityState(db, ePid);

    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.error = orig.error;

    // ---- assertions
    check('report parser takes the full account + IFSC; a masked number gives only the last 4', full.accountNumber === '50100012345678' && full.ifsc === 'HDFC0000123'
      && masked.accountNumber === null && masked.maskedLast4 === '5678' && none.accountNumber === null && none.ifsc === null, { full: full.ifsc, masked, none });
    check('verified run: journey skips identity (Identity done, Details current) with verified name/DOB to prefill', jA.mode === 'WORKFLOW' && jA.identity.state === 'VERIFIED'
      && jA.steps.map((s) => s.state).join(',') === 'DONE,DONE,CURRENT,UPCOMING' && jA.next === 'ENTER_DETAILS'
      && jA.identity.verified?.dateOfBirth === DOB && jA.identity.verified?.lastName === 'Joshi', jA);
    const jAText = JSON.stringify(jA);
    check('journey never returns PAN, Aadhaar or the full account number', !jAText.includes(accA) && !secrets.some((s) => jAText.includes(s)) && !/7788/.test(jAText), jAText);
    const cj = caseA[0]?.j || {};
    const caseText = JSON.stringify(cj);
    check('workflow bank adopted once: VERIFIED, masked, blind-indexed, encrypted, tied to the run', caseA.length === 1 && cj.status === 'VERIFIED' && cj.provider_name === 'DEEPVUE_WORKFLOW'
      && cj.input_identifier_masked === `XXXX-XXXX-${accA.slice(-4)}` && Boolean(cj.blind_index) && Boolean(cj.encrypted_data) && !caseText.includes(accA)
      && cj.normalized_result?.workflowRunId === a.runId && cj.normalized_result?.verifiedBy === 'PENNY_DROP' && cj.normalized_result?.ifscCode === 'HDFC0000123' && cj.is_simulated === false
      && jA.bank.status === 'VERIFIED' && jA.bank.fromIdentityCheck && jA2.bank.maskedAccount === jA.bank.maskedAccount, { caseLen: caseA.length, status: cj.status, bank: jA.bank });
    check('verified submit: no PAN/Aadhaar re-check, no new identity decision, KYC stays verified', resA.status === 'KYC_VERIFIED' && appA?.status === 'KYC_VERIFIED'
      && decAfterA === decBeforeA && panReqA === 0 && resA.panVerification?.status === 'VERIFIED_BY_IDENTITY_WORKFLOW' && ['WORKFLOW', 'ALREADY_VERIFIED'].includes((resA.bankVerification as any)?.source)
      && (resA.bankVerification as any)?.accountNumberMasked === `XXXX-XXXX-${accA.slice(-4)}`, { bank: resA.bankVerification, status: resA.status, appA, decBeforeA, decAfterA, panReqA });
    check('verified submit saves the verified name/DOB, not the typed ones', profA?.first_name === 'Ritika Anand' && profA?.last_name === 'Joshi'
      && String(profA?.date_of_birth instanceof Date ? profA.date_of_birth.toISOString() : profA?.date_of_birth).startsWith(DOB), profA);
    check('after submit the journey is Done; the report is not re-read once the account is verified', jA3.next === 'DONE' && jA3.steps.every((s) => s.state === 'DONE') && reportCallsAfterA === 1, { jA3: jA3.steps, reportCallsAfterA });

    check('review run: identity waiting, details allowed, account must match last 4', appB0?.status === 'KYC_REVIEW_REQUIRED' && jB.identity.state === 'UNDER_REVIEW'
      && jB.steps[1].state === 'WAITING' && jB.steps[2].state === 'CURRENT' && jB.next === 'ENTER_DETAILS' && jB.bank.status === 'NEEDED' && jB.bank.mustMatchLast4 === '4321', jB);
    check('review run: no account → asked for it; a different account is refused', /^BANK_DETAILS_REQUIRED/.test(noBankErr || '') && /^BANK_ACCOUNT_MISMATCH/.test(mismatchErr || ''), { noBankErr, mismatchErr });
    check('review submit allowed and waits for the KYC case (no reset, case still open)', resB.status === 'KYC_REVIEW_REQUIRED' && appB?.status === 'KYC_REVIEW_REQUIRED' && casesB >= 1
      && bankB?.status === 'VERIFIED' && bankB?.input_identifier_masked === 'XXXX-XXXX-4321' && jB2.next === 'WAIT_FOR_REVIEW' && jB2.steps[3].state === 'WAITING', { status: resB.status, appB, casesB, bankB, next: jB2.next });

    check('failed run: journey asks to retry identity; submit blocked with retry message, nothing saved', jC1.identity.state === 'FAILED' && jC1.next === 'RETRY_IDENTITY'
      && jC1.steps[1].state === 'ACTION_NEEDED' && jC1.steps[2].state === 'UPCOMING' && /^IDENTITY_RETRY_REQUIRED/.test(failErr || '') && profC1 === 0, { jC1, failErr, profC1 });
    check('running run: journey points to identity; submit blocked until it finishes', jC2.identity.state === 'IN_PROGRESS' && jC2.next === 'VERIFY_IDENTITY' && /^IDENTITY_IN_PROGRESS/.test(runErr || ''), { jC2: jC2.identity, runErr });

    check('lender verified run: no PAN re-check, account entered and penny-dropped, KYC verified, profile saved', resD.status === 'KYC_VERIFIED' && panReqD === 0 && lpD === 1
      && (resD.bankVerification as any)?.source === 'CUSTOMER_ENTERED' && (resD.bankVerification as any)?.accountNumberMasked === `XXXX-XXXX-${accD.slice(-4)}`, { status: resD.status, panReqD, lpD, bank: resD.bankVerification });

    check('non-workflow path unchanged: journey LEGACY, PAN checked at submit', jE.mode === 'LEGACY' && jE.next === 'ENTER_DETAILS' && stE.state === 'NONE'
      && panReqE === 1 && ['KYC_VERIFIED', 'KYC_REVIEW_REQUIRED'].includes(resE.status), { mode: jE.mode, panReqE, status: resE.status });

    const leaks = secrets.filter((v) => v && logged.some((l) => l.includes(v)));
    check('no PAN, Aadhaar or account number in any log line', leaks.length === 0 && !logged.some((l) => /\b\d{11,18}\b/.test(l) && secrets.some((s) => l.includes(s))), { leaks: leaks.length });
  } catch (err: any) {
    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.error = orig.error;
    errors.push(`82 UNEXPECTED_ERROR: ${String(err?.stack || err).slice(0, 800)}`);
    process.stdout.write(`  ✗ 82 unexpected error: ${String(err?.message || err).slice(0, 300)}\n`);
  } finally {
    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.error = orig.error;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  const failed = errors.length;
  console.log(`\nPhase 82: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase82OnboardingTests().then((r) => {
    if (r.failed) console.log(r.errors.join('\n'));
    process.exit(r.failed ? 1 : 0);
  });
}
