// Phase 80: Deepvue hosted identity workflow outcome → Bankscart KYC decision.
// Fake workflows client and fake PAN lookup — no live calls. Synthetic identities only.
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, createParticipantUser } from '../../scripts/uat/uat-kit';
import { WorkflowKycProcessor, mapWorkflowRun, safeChecks, normaliseDob } from '../../src/lib/kyc/identity/workflow-kyc-processor';
import { IdentityWorkflowService } from '../../src/lib/kyc/identity/identity-workflow-service';
import { MakerCheckerEngine } from '../../src/lib/compliance/maker-checker';
import { resolveKycDisplayStatus } from '../../src/lib/onboarding/kyc-display-status';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const WF = '4b1a1451-6e05-4d86-912d-34f71dfbb051';
const uuid = () => crypto.randomUUID();
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + crypto.randomInt(26))).join('');
const synthPan = () => `${letters(3)}P${letters(1)}${String(crypto.randomInt(1000, 9999))}${letters(1)}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

interface Fx { pan: string; name: string; dob: string; bankName?: string; panStatus?: 'passed' | 'review' | 'failed'; face?: 'passed' | 'failed' }
function fixtureRun(id: string, fx: Fx): any {
  const panCheck =
    (fx.panStatus || 'passed') === 'passed'
      ? { key: 'pan_plus', label: 'PAN — verification', status: 'passed', data: { pan_number: fx.pan, full_name: fx.name.toUpperCase(), dob: dmy(fx.dob), aadhaar_linked: true, category: 'Individual', status: 'VALID', outcome_class: 'pass' } }
      : { key: 'pan_plus', label: 'PAN — verification', status: fx.panStatus, data: { outcome_class: fx.panStatus === 'review' ? 'review' : 'source_failure' } };
  const faceOk = (fx.face || 'passed') === 'passed';
  return {
    id, workflow_id: WF, reference_id: `bc-x-${id.slice(0, 8)}`, status: 'completed', decision: fx.panStatus === 'review' ? 'review' : 'approve',
    started_at: '2026-12-22T07:03:43Z', completed_at: '2026-12-22T07:10:49Z', error: null, action_required: null,
    checks: [
      panCheck,
      { key: 'digilocker_pull', label: 'Connect your DigiLocker', status: 'passed', data: { consent_status: 'granted', hosted_url: 'https://hosted.deepvue.link/x', code: 'abc' } },
      { key: 'digilocker_access_token', label: 'DigiLocker User Details', status: 'passed', data: { name: fx.name, dob: dmy(fx.dob), gender: 'M', mobile: '98XXXXXX10', digilockerid: 'dl-123', eaadhaar: 'Y', outcome_class: 'pass' } },
      { key: 'digilocker_eaadhaar', label: 'Aadhaar — verified via DigiLocker', status: 'passed',
        data: { aadhaar_masked: 'XXXXXXXX4321', name: fx.name, dob: dmy(fx.dob), gender: 'M', address: { house: '12 Test Lane', dist: 'Pune', state: 'Maharashtra', pc: '411001' }, photo: 'SYNTHETICBASE64PHOTO', document_pdf: 'JVBERi0xLjQK', outcome_class: 'pass' } },
      { key: 'liveness_check', label: 'Selfie — liveness check', status: 'passed', data: { is_live: true, score: 0.97, outcome_class: 'pass' } },
      { key: 'face_match', label: 'Selfie — face match', status: faceOk ? 'passed' : 'failed',
        data: { match: faceOk, confidence: faceOk ? 0.93 : 0.21, liveness: true, raw: { vendor: 'x' }, message: faceOk ? 'ok' : 'Faces do not match', outcome_class: faceOk ? 'pass' : 'mismatch' } },
      { key: 'penny_drop', label: 'Bank account — penny-drop verification', status: 'passed',
        data: { account_exists: true, account_state: 'ACTIVE', name_at_bank: (fx.bankName || fx.name).toUpperCase(), name_at_bank_cleaned: fx.bankName || fx.name, utr: 'SYNTHUTR123', outcome_class: 'pass' } },
    ],
  };
}

export async function runPhase80WorkflowKycTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 80: identity workflow outcome → KYC decision');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; process.stdout.write(`  ✓ ${name}\n`); }
    else { errors.push(`80 ${name}: ${JSON.stringify(detail ?? '').slice(0, 400)}`); process.stdout.write(`  ✗ ${name}\n`); }
  };
  const saved = { ...process.env };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p80'));
  const runs: Record<string, any> = {};
  const client: any = { getRun: async (id: string) => runs[id] };

  // Capture everything logged while processing: no personal value may appear.
  const logged: string[] = [];
  const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const spy = (...a: unknown[]) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };
  const piiValues: string[] = [];

  const seedRun = async (fx: Fx) => {
    const p = await createParticipantUser(db, rec, 'BORROWER', `wf${Object.keys(runs).length}`);
    const id = uuid();
    runs[id] = fixtureRun(id, fx);
    piiValues.push(fx.pan, fx.name, fx.name.toUpperCase(), dmy(fx.dob), fx.dob, 'SYNTHETICBASE64PHOTO', 'SYNTHUTR123', '12 Test Lane');
    await db.query(
      `INSERT INTO identity_workflow_runs (participant_id, auth_user_id, workflow_id, run_id, reference_id, status, decision, checks, started_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, 'completed', $6, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
      [p.participantId, p.authUserId, WF, id, runs[id].reference_id, runs[id].decision]
    );
    return { ...p, runId: id };
  };
  const adultDob = '1990-05-10';
  const minorDob = (() => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - 16); return d.toISOString().slice(0, 10); })();

  try {
    Object.assign(process.env, { FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'development' });
    console.log = spy as any; console.info = spy as any; console.warn = spy as any; console.error = spy as any;

    // ---- pure mapping
    const m = mapWorkflowRun(fixtureRun(uuid(), { pan: 'ABCPE1234F', name: 'Asha Verma', dob: adultDob }), 'Asha Verma');
    const stored = safeChecks(fixtureRun(uuid(), { pan: 'ABCPE1234F', name: 'Asha Verma', dob: adultDob }).checks);
    const storedText = JSON.stringify(stored);

    // (a) all passed
    const a = await seedRun({ pan: synthPan(), name: 'Ishaan Prakash Varadkarr', dob: adultDob });
    const ra = await WorkflowKycProcessor.process(a.runId, { db, client });
    const recA = (await db.query('SELECT pan_masked, aadhaar_masked, address_summary, date_of_birth, identity_source FROM identity_records WHERE participant_id = $1;', [a.participantId])).rows[0];
    const rowA = (await db.query('SELECT to_jsonb(r) AS j FROM identity_workflow_runs r WHERE run_id = $1;', [a.runId])).rows[0].j;
    const decA = (await db.query('SELECT workflow_run_id, decision FROM identity_verification_decisions WHERE participant_id = $1;', [a.participantId])).rows;
    const dispA = await resolveKycDisplayStatus(db, a.participantId);
    const viewA = await IdentityWorkflowService.current(String(a.participantId), { db, client });

    // (b) live-like: PAN source unavailable, everything else passed; webhook + poll race
    const b = await seedRun({ pan: synthPan(), name: 'Meera Kulkarni Deshpande', dob: adultDob, panStatus: 'review' });
    const [rb1, rb2] = await Promise.all([
      WorkflowKycProcessor.process(b.runId, { db, client }),
      IdentityWorkflowService.handleWebhook({ run_id: b.runId }, { db, client }).then(() => ({ processed: false, skipped: 'VIA_WEBHOOK' as const })),
    ]);
    const rb3 = await WorkflowKycProcessor.process(b.runId, { db, client });
    await IdentityWorkflowService.refresh(b.runId, { db, client });
    const decB = (await db.query('SELECT COUNT(*)::int AS n FROM identity_verification_decisions WHERE workflow_run_id = $1;', [b.runId])).rows[0].n;
    const casesB = (await db.query(`SELECT id, status, case_details FROM compliance_cases WHERE participant_id = $1 AND case_type = 'KYC_REVIEW';`, [b.participantId])).rows;
    const appB = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [b.participantId])).rows[0];
    const viewB = await IdentityWorkflowService.current(String(b.participantId), { db, client });
    const recB = (await db.query('SELECT COUNT(*)::int AS n FROM identity_records WHERE participant_id = $1;', [b.participantId])).rows[0].n;

    // (c) bank name mismatch, underage, face match failed
    const c1 = await seedRun({ pan: synthPan(), name: 'Kavya Raghunathan Iyer', dob: adultDob, bankName: 'Rohit Sharma' });
    const rc1 = await WorkflowKycProcessor.process(c1.runId, { db, client });
    const c2 = await seedRun({ pan: synthPan(), name: 'Arjun Venkatesh Pillai', dob: minorDob });
    const rc2 = await WorkflowKycProcessor.process(c2.runId, { db, client });
    const c3 = await seedRun({ pan: synthPan(), name: 'Neha Bhattacharya Sen', dob: adultDob, face: 'failed' });
    const rc3 = await WorkflowKycProcessor.process(c3.runId, { db, client });

    // (d) staff maker-checker on b's case
    const caseId = casesB[0]?.id;
    await MakerCheckerEngine.submitMakerRecommendation(caseId, 980001, 'APPROVE', 'PAN source down; DigiLocker, selfie and bank all passed.', db);
    let selfErr: any; try { await MakerCheckerEngine.executeCheckerDecision(caseId, 980001, 'APPROVED', 'Self approval attempt here', db); } catch (e) { selfErr = e; }
    await MakerCheckerEngine.executeCheckerDecision(caseId, 980002, 'APPROVED', 'Checked evidence independently; approve.', db);
    const appB2 = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [b.participantId])).rows[0];

    // (e) Re-check PAN resolves a PAN-unavailable exception
    const ePan = synthPan();
    const e = await seedRun({ pan: ePan, name: 'Farhan Siddiqui Qureshi', dob: adultDob, panStatus: 'review' });
    const re1 = await WorkflowKycProcessor.process(e.runId, { db, client });
    const panLookup = async () => ({ status: 'FOUND' as const, panStatus: 'ACTIVE' as const, holderType: 'INDIVIDUAL' as const, nameOnPan: 'FARHAN SIDDIQUI QURESHI', dateOfBirth: adultDob, aadhaarSeeded: true, providerReference: 'DEEPVUE-PILOT:test', mode: 'SANDBOX' as const });
    let shortErr: any; try { await WorkflowKycProcessor.recheckPan({ participantId: String(e.participantId), staffUserId: 980003, staffRole: 'KYC_OFFICER', reason: 'short', pan: ePan }, { db, client, panLookup }); } catch (x) { shortErr = x; }
    let roleErr: any; try { await WorkflowKycProcessor.recheckPan({ participantId: String(e.participantId), staffUserId: 980003, staffRole: 'OPERATIONS_MAKER', reason: 'PAN service back up; re-checking now.', pan: ePan }, { db, client, panLookup }); } catch (x) { roleErr = x; }
    const re2 = await WorkflowKycProcessor.recheckPan({ participantId: String(e.participantId), staffUserId: 980003, staffRole: 'KYC_OFFICER', reason: 'PAN service back up; re-checking now.', pan: ePan }, { db, client, panLookup });
    const caseE = (await db.query(`SELECT status FROM compliance_cases WHERE participant_id = $1 AND case_type = 'KYC_REVIEW';`, [e.participantId])).rows[0];
    const recheckRow = (await db.query('SELECT pan_masked, pan_result, decision FROM identity_pan_rechecks WHERE participant_id = $1;', [e.participantId])).rows[0];
    const dispE = await resolveKycDisplayStatus(db, e.participantId);

    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.error = orig.error;

    // ---- assertions
    check('80.1 mapping: DOB from DigiLocker normalised, Aadhaar last 4 only, district/state address, PAN found, face score 93 with liveness',
      normaliseDob('10-05-1990') === '1990-05-10' && m.evidence.aadhaar.aadhaarLast4 === '4321' && m.evidence.aadhaar.addressSummary === 'Pune, Maharashtra'
        && m.evidence.pan.status === 'FOUND' && m.panNumber === 'ABCPE1234F' && m.evidence.face?.score === 93 && m.evidence.face?.livenessPassed === true, m.evidence);
    check('80.2 stored check data keeps outcomes and scores only (no names, DOB, PAN, UTR, photos, links)',
      !/Asha|VERMA|1990|ABCPE|SYNTHUTR|BASE64|hosted\.deepvue|JVBER|98XXX|dl-123/i.test(storedText) && /"score":0.97/.test(storedText), storedText);
    check('80.3 (a) all passed → AUTO_VERIFIED, KYC verified', ra.processed && ra.decision === 'AUTO_VERIFIED' && ra.kycStatus === 'KYC_VERIFIED' && dispA === 'VERIFIED', ra);
    check('80.4 (a) identity record: PAN masked, Aadhaar last 4 only, district/state only, DigiLocker source',
      recA && /^[A-Z]{5}\*{4}[A-Z]$|\*/.test(recA.pan_masked) && recA.aadhaar_masked === 'XXXX-XXXX-4321' && recA.address_summary === 'Pune, Maharashtra' && recA.identity_source === 'AADHAAR_DIGILOCKER', recA);
    check('80.5 (a) run marked processed with the decision; decision records its workflow run; stored checks scrubbed',
      Boolean(rowA.kyc_processed_at) && rowA.kyc_decision === 'AUTO_VERIFIED' && decA.length === 1 && decA[0].workflow_run_id === a.runId
        && !JSON.stringify(rowA.checks).includes('SYNTHETICBASE64PHOTO') && !/Varadkarr/i.test(JSON.stringify(rowA)), { rowA, decA });
    check('80.6 (a) customer sees Verified', viewA.state === 'COMPLETED' && viewA.kycDecision === 'AUTO_VERIFIED', viewA);
    check('80.7 (b) PAN unavailable → EXCEPTION with PAN_PROVIDER_UNAVAILABLE and no misleading name/DOB mismatch',
      rb1.processed && rb1.decision === 'EXCEPTION' && (rb1.reasons || []).includes('PAN_PROVIDER_UNAVAILABLE')
        && !(rb1.reasons || []).some((r) => ['NAME_MISMATCH', 'DOB_MISMATCH', 'PAN_NOT_INDIVIDUAL', 'PAN_INOPERATIVE'].includes(r)), rb1);
    check('80.8 (b) processed exactly once under webhook + poll race and re-sync', decB === 1 && rb3.skipped === 'ALREADY_PROCESSED' && rb2.processed === false, { decB, rb3 });
    check('80.9 (b) one KYC review case; application in review; no identity record without a verified PAN',
      casesB.length === 1 && appB?.status === 'KYC_REVIEW_REQUIRED' && recB === 0, { casesB: casesB.length, appB, recB });
    check('80.10 (b) customer sees Under review', viewB.state === 'UNDER_REVIEW' && viewB.kycDecision === 'EXCEPTION', viewB);
    check('80.11 (c) bank name mismatch → NAME_MISMATCH_BANK', rc1.decision === 'EXCEPTION' && (rc1.reasons || []).includes('NAME_MISMATCH_BANK'), rc1);
    check('80.12 (c) underage → AGE_BELOW_MINIMUM', rc2.decision === 'EXCEPTION' && (rc2.reasons || []).includes('AGE_BELOW_MINIMUM'), rc2);
    check('80.13 (c) face match failed → FACE_MISMATCH', rc3.decision === 'EXCEPTION' && (rc3.reasons || []).includes('FACE_MISMATCH'), rc3);
    check('80.14 (d) maker cannot approve their own recommendation', /Segregation of Duties/.test(String(selfErr?.message)), selfErr?.message);
    check('80.15 (d) independent checker approval → KYC verified', appB2?.status === 'KYC_VERIFIED', appB2);
    check('80.16 (e) re-check refuses short reasons and non-KYC roles', /VALIDATION_ERROR/.test(String(shortErr?.message)) && /ADMIN_RBAC_DENIED/.test(String(roleErr?.message)));
    check('80.17 (e) PAN re-check success → AUTO_VERIFIED, case closed, KYC verified, audit row with masked PAN',
      re1.decision === 'EXCEPTION' && re2.decision === 'AUTO_VERIFIED' && re2.caseClosed && caseE?.status === 'CLOSED' && re2.kycStatus === 'KYC_VERIFIED' && dispE === 'VERIFIED'
        && recheckRow?.pan_result === 'FOUND' && recheckRow?.decision === 'AUTO_VERIFIED' && recheckRow?.pan_masked !== ePan && recheckRow?.pan_masked?.includes('*'), { re2, caseE, recheckRow, dispE });
    const leaks = piiValues.filter((v) => v && logged.some((l) => l.includes(v)));
    check('80.18 (f) nothing logged contains a name, PAN, date of birth, UTR, photo or address', leaks.length === 0 && logged.length > 0, { leaks, lines: logged.length });
  } catch (err: any) {
    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.error = orig.error;
    errors.push(`80 UNEXPECTED_ERROR: ${String(err?.stack || err).slice(0, 600)}`);
    process.stdout.write(`  ✗ 80 unexpected error: ${String(err?.message || err).slice(0, 300)}\n`);
  } finally {
    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.error = orig.error;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  const failed = errors.length;
  console.log(`\nPhase 80: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase80WorkflowKycTests().then((r) => process.exit(r.failed ? 1 : 0));
}
