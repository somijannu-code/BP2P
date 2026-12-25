// =============================================================================
// Phase 58 (ADR-001): KYC Identity from PAN + Aadhaar e-Document, STP + Exceptions
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { nameMatchScore, ageInYearsIst } from '../../src/lib/kyc/identity/name-match';
import { SandboxIdentityProvider, SANDBOX_SCENARIO_PANS, syntheticIdentityFor } from '../../src/lib/kyc/identity/sandbox-identity-provider';
import { getIdentityProvider } from '../../src/lib/kyc/identity/provider-registry';
import { IdentityVerificationService } from '../../src/lib/kyc/identity/identity-verification-service';
import { MakerCheckerEngine } from '../../src/lib/compliance/maker-checker';
import { LenderOnboardingService } from '../../src/lib/onboarding/lender';
import { AmlComplianceEngine } from '../../src/lib/compliance/screening';
import { ParticipantEligibilityService } from '../../src/lib/compliance/eligibility/service';
import { SecurityCrypto } from '../../src/lib/security/crypto';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

function randomIndividualPan(): string {
  const L = 'ABCDEFGHJKLMNQRTUVWY'; // excludes 'S' prefix used by scenario PANs
  const b = crypto.randomBytes(8);
  return `${L[b[0] % L.length]}${L[b[1] % L.length]}${L[b[2] % L.length]}P${L[b[3] % L.length]}${String(1000 + (b.readUInt16BE(4) % 9000))}${L[b[6] % L.length]}`;
}

export async function runPhase58IdentityVerificationTests(): Promise<SuiteResult> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] ${label}`);
    } else {
      failed++;
      errors.push(label);
      console.error(`  [FAIL] ${label}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 58: KYC Identity from PAN + Aadhaar (DigiLocker), STP & Exception Review');
  console.log('=============================================================================\n');

  // ---------------------------------------------------------------------------
  // A. Pure rules
  // ---------------------------------------------------------------------------
  assert(nameMatchScore('Rohan Mehta', 'ROHAN MEHTA') === 100, '58.A identical names (case-insensitive) score 100');
  assert(nameMatchScore('Mr. Rohan K Mehta', 'ROHAN KUMAR MEHTA') >= 80, '58.A honorific + initial tolerated');
  assert(nameMatchScore('MEHTA ROHAN', 'ROHAN MEHTA') === 100, '58.A token order tolerated');
  assert(nameMatchScore('ROHAN MEHTA', 'PRIYA SHARMA') === 0, '58.A different names score 0');
  assert(nameMatchScore('', 'ROHAN') === 0, '58.A empty name scores 0');
  const now = new Date('2026-12-05T06:00:00Z');
  assert(ageInYearsIst('2008-12-05', now) === 18, '58.A age boundary: 18th birthday today (IST) → 18');
  assert(ageInYearsIst('2008-12-06', now) === 17, '58.A age boundary: birthday tomorrow → 17');
  assert(ageInYearsIst('bad-date', now) === -1, '58.A malformed DOB → -1');

  // ---------------------------------------------------------------------------
  // B. Sandbox provider behaviour
  // ---------------------------------------------------------------------------
  const sp = new SandboxIdentityProvider();
  const panA = randomIndividualPan();
  const p1 = await sp.verifyPanDetailed(panA);
  const p2 = await sp.verifyPanDetailed(panA);
  const a1 = await sp.fetchAadhaarEDocument({ pan: panA, consentGranted: true });
  assert(JSON.stringify(p1) === JSON.stringify(p2), '58.B sandbox PAN lookup is deterministic');
  assert(p1.nameOnPan === a1.fullName && p1.dateOfBirth === a1.dateOfBirth, '58.B synthetic PAN and Aadhaar identities are consistent');
  assert(p1.mode === 'SANDBOX' && a1.mode === 'SANDBOX', '58.B sandbox results are labelled SANDBOX');
  assert(/^\d{4}$/.test(a1.aadhaarLast4 || '') && !JSON.stringify(a1).match(/\b\d{12}\b/), '58.B e-document exposes only Aadhaar last 4, never 12 digits');
  assert((await sp.fetchAadhaarEDocument({ pan: panA, consentGranted: false })).status === 'CONSENT_DECLINED', '58.B no DigiLocker fetch without consent');
  assert((await sp.verifyPanDetailed('ABCDE1234F')).holderType === 'NON_INDIVIDUAL', '58.B 4th PAN char ≠ P → non-individual holder');
  assert(syntheticIdentityFor(panA).dateOfBirth === p1.dateOfBirth, '58.B identity derived from PAN only (typed input never echoed)');
  assert(Object.keys(SANDBOX_SCENARIO_PANS).length === 9, '58.B nine exception scenarios are available');

  // ---------------------------------------------------------------------------
  // C. Service + persistence
  // ---------------------------------------------------------------------------
  const db = await PostgresConnectionManager.getClient(true);
  const mkParticipant = async (type: 'INDIVIDUAL_LENDER' | 'BORROWER') => {
    const tag = crypto.randomBytes(4).toString('hex');
    const r = await db.query(
      // Explicit id: other suites insert participants with fixed ids, so the sequence can lag.
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), $1, $2, $3, 'PENDING_VERIFICATION') RETURNING id;`,
      [type, `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p58.${tag}@sandbox.test`]
    );
    return Number(r.rows[0].id);
  };

  // C1. Happy path
  const pid = await mkParticipant('INDIVIDUAL_LENDER');
  const panHappy = randomIndividualPan();
  const ok = await IdentityVerificationService.verifyAndRecord(
    { participantId: pid, pan: panHappy, aadhaarConsent: true, livePhotoCaptureRef: 'SBX-SELFIE-1' },
    db
  );
  assert(ok.decision === 'AUTO_VERIFIED' && ok.exceptionReasons.length === 0, '58.C1 clean identity → AUTO_VERIFIED (straight-through)');
  assert(ok.checks.length === 10 && ok.checks.every((c) => c.outcome === 'PASS'), '58.C1 all 10 identity checks pass');
  assert(!ok.complianceCaseId, '58.C1 no compliance case for a clean identity');
  const ir = await db.query('SELECT * FROM identity_records WHERE participant_id = $1;', [pid]);
  const row = ir.rows[0] || {};
  const expected = syntheticIdentityFor(panHappy);
  assert(ir.rows.length === 1, '58.C1 exactly one identity record written');
  assert(String(row.date_of_birth).slice(0, 10) === expected.dateOfBirth || new Date(row.date_of_birth).toISOString().slice(0, 10) === expected.dateOfBirth, '58.C1 DOB stored from verified source');
  assert(row.full_legal_name === expected.fullName, '58.C1 legal name stored from verified source');
  assert(row.pan_masked === SecurityCrypto.maskPan(panHappy), '58.C1 PAN stored masked');
  const enc = JSON.parse(Buffer.from(row.pan_encrypted).toString('utf8'));
  assert(SecurityCrypto.decrypt(enc) === panHappy, '58.C1 PAN stored AES-256-GCM encrypted (decrypts correctly)');
  assert(/^XXXX-XXXX-\d{4}$/.test(row.aadhaar_masked || ''), '58.C1 Aadhaar stored masked (last 4 only)');
  assert(row.identity_source === 'AADHAAR_DIGILOCKER' && row.verification_mode === 'SANDBOX' && row.verification_status === 'AUTO_VERIFIED', '58.C1 source / mode / status recorded');

  // C2. Privacy: no raw PAN or 12-digit Aadhaar in clear text anywhere
  const dump = JSON.stringify([
    // Text / identity fields only (numeric surrogate ids are excluded: other suites use 12+ digit ids).
    (await db.query('SELECT pan_masked, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, address_summary FROM identity_records WHERE participant_id = $1;', [pid])).rows,
    (await db.query('SELECT pan_masked, aadhaar_masked, checks, exception_reasons FROM identity_verification_decisions WHERE participant_id = $1;', [pid])).rows,
  ]);
  assert(!dump.includes(panHappy), '58.C2 raw PAN absent from clear-text identity columns and decision log');
  assert(!/\b\d{12}\b/.test(dump), '58.C2 no 12-digit Aadhaar-like number persisted');

  // C3. Each exception scenario → EXCEPTION + KYC_REVIEW case with the right reason
  const scenarioReason: Record<string, string> = {
    DOB_MISMATCH: 'DOB_MISMATCH',
    NAME_MISMATCH: 'NAME_MISMATCH',
    MINOR: 'AGE_BELOW_MINIMUM',
    PAN_INOPERATIVE: 'PAN_INOPERATIVE',
    AADHAAR_NOT_SEEDED: 'PAN_AADHAAR_NOT_LINKED',
    FACE_MISMATCH: 'FACE_MISMATCH',
    SIGNATURE_INVALID: 'AADHAAR_SIGNATURE_INVALID',
    PROVIDER_UNAVAILABLE: 'PAN_PROVIDER_UNAVAILABLE',
    PAN_NOT_FOUND: 'PAN_NOT_FOUND',
  };
  for (const [scPan, sc] of Object.entries(SANDBOX_SCENARIO_PANS)) {
    // Scenario PANs are shared; clear any earlier holder so PAN_UNIQUE does not mask the scenario.
    await db.query('DELETE FROM identity_records WHERE pan_blind_index = $1;', [SecurityCrypto.generateBlindIndex(scPan)]);
    const sp2 = await mkParticipant('BORROWER');
    const out = await IdentityVerificationService.verifyAndRecord(
      { participantId: sp2, pan: scPan, aadhaarConsent: true, livePhotoCaptureRef: 'SBX-SELFIE-X' },
      db
    );
    const caseRow = out.complianceCaseId
      ? (await db.query('SELECT case_type, status, priority, case_details FROM compliance_cases WHERE id = $1;', [out.complianceCaseId])).rows[0]
      : null;
    assert(
      out.decision === 'EXCEPTION' && out.exceptionReasons.includes(scenarioReason[sc]) && caseRow?.case_type === 'KYC_REVIEW' && caseRow?.status === 'OPEN',
      `58.C3 scenario ${sc} → EXCEPTION (${scenarioReason[sc]}) with open KYC_REVIEW case`
    );
    if (sc === 'MINOR') assert(caseRow?.priority === 'HIGH', '58.C3 under-age exception is HIGH priority');
  }

  // C4. Consent declined → alternate KYC route, PAN-only record, no Aadhaar data
  const pidNoConsent = await mkParticipant('BORROWER');
  const nc = await IdentityVerificationService.verifyAndRecord({ participantId: pidNoConsent, pan: randomIndividualPan(), aadhaarConsent: false }, db);
  const ncRow = (await db.query('SELECT identity_source, aadhaar_masked, uidai_ref_token FROM identity_records WHERE participant_id = $1;', [pidNoConsent])).rows[0];
  assert(nc.decision === 'EXCEPTION' && nc.exceptionReasons.includes('ALTERNATE_KYC_ROUTE_REQUIRED'), '58.C4 declining Aadhaar → officer-reviewed alternate route (Aadhaar stays voluntary)');
  assert(!nc.exceptionReasons.includes('NAME_MISMATCH') && !nc.exceptionReasons.includes('DOB_MISMATCH'), '58.C4 no misleading mismatch reasons when Aadhaar was not provided');
  assert(ncRow?.identity_source === 'PAN_ONLY' && ncRow?.aadhaar_masked === null && ncRow?.uidai_ref_token === null, '58.C4 PAN-only record holds no Aadhaar data');

  // C5. Live photo missing → exception
  const pidNoPhoto = await mkParticipant('BORROWER');
  const np = await IdentityVerificationService.verifyAndRecord({ participantId: pidNoPhoto, pan: randomIndividualPan(), aadhaarConsent: true }, db);
  assert(np.decision === 'EXCEPTION' && np.exceptionReasons.includes('LIVE_PHOTO_NOT_CAPTURED'), '58.C5 missing live photo → exception');

  // C6. Duplicate PAN across participants
  const pidDup = await mkParticipant('BORROWER');
  const dup = await IdentityVerificationService.verifyAndRecord({ participantId: pidDup, pan: panHappy, aadhaarConsent: true, livePhotoCaptureRef: 'SBX-SELFIE-2' }, db);
  const dupRows = (await db.query('SELECT COUNT(*)::int AS n FROM identity_records WHERE participant_id = $1;', [pidDup])).rows[0].n;
  assert(dup.decision === 'EXCEPTION' && dup.exceptionReasons.includes('PAN_ALREADY_REGISTERED') && !dup.identityRecordWritten && dupRows === 0, '58.C6 PAN already registered to another participant → exception, no identity record');

  // C7. Idempotent case: re-running keeps exactly one open KYC_REVIEW case
  const again = await IdentityVerificationService.verifyAndRecord({ participantId: pidDup, pan: panHappy, aadhaarConsent: true, livePhotoCaptureRef: 'SBX-SELFIE-2' }, db);
  const openCases = (await db.query(`SELECT COUNT(*)::int AS n FROM compliance_cases WHERE participant_id = $1 AND case_type = 'KYC_REVIEW' AND status IN ('OPEN','ASSIGNED','MAKER_RECOMMENDED','ESCALATED');`, [pidDup])).rows[0].n;
  assert(again.complianceCaseId === dup.complianceCaseId && openCases === 1, '58.C7 repeated exception reuses the single open case');

  // C8. Decision log is append-only
  let updBlocked = false;
  let delBlocked = false;
  try {
    await db.query('UPDATE identity_verification_decisions SET decision = $1 WHERE participant_id = $2;', ['AUTO_VERIFIED', pidDup]);
  } catch (e: any) {
    updBlocked = String(e.message).includes('IMMUTABLE_AUDIT_LOG');
  }
  try {
    await db.query('DELETE FROM identity_verification_decisions WHERE participant_id = $1;', [pidDup]);
  } catch (e: any) {
    delBlocked = String(e.message).includes('IMMUTABLE_AUDIT_LOG');
  }
  assert(updBlocked && delBlocked, '58.C8 identity decision log rejects UPDATE and DELETE');

  // C9. Invalid input fails fast
  let badPan = false;
  try {
    await IdentityVerificationService.verifyAndRecord({ participantId: pid, pan: '1234', aadhaarConsent: true }, db);
  } catch (e: any) {
    badPan = String(e.message).startsWith('INVALID_PAN_FORMAT');
  }
  assert(badPan, '58.C9 malformed PAN rejected before any provider call');

  // C10. Production gate: no simulated identity provider in production
  const prevFin = process.env.FINANCIAL_ENVIRONMENT;
  const prevReg = process.env.REGULATORY_ENVIRONMENT;
  let prodBlocked = false;
  try {
    process.env.FINANCIAL_ENVIRONMENT = 'production';
    delete process.env.REGULATORY_ENVIRONMENT;
    getIdentityProvider();
  } catch {
    prodBlocked = true;
  } finally {
    if (prevFin === undefined) delete process.env.FINANCIAL_ENVIRONMENT;
    else process.env.FINANCIAL_ENVIRONMENT = prevFin;
    if (prevReg !== undefined) process.env.REGULATORY_ENVIRONMENT = prevReg;
  }
  assert(prodBlocked, '58.C10 production environment refuses the sandbox identity provider (fail-closed)');

  // ---------------------------------------------------------------------------
  // D. Lender onboarding integration, eligibility & maker-checker
  // ---------------------------------------------------------------------------
  const screenProbe = await AmlComplianceEngine.screenSanctions(pid, 'PROBE SANDBOX NAME', db);
  assert(screenProbe.matchStatus === 'NO_MATCH', '58.D precondition: sanctions sources fresh in test database (screening clear)');

  const lenderInput = (participantId: number, pan: string, extra: Record<string, unknown> = {}) => ({
    participantId,
    firstName: 'Typed',
    lastName: 'Name',
    dateOfBirth: '2010-01-01', // typed DOB is NOT trusted; verified DOB is used
    occupationType: 'SALARIED',
    sourceOfFunds: 'SALARY',
    pan,
    bankAccountNumber: '12345678909',
    bankIfsc: 'ICIC0000011',
    plannedP2pExposurePaise: 20000000n,
    declaredOutsideP2pExposurePaise: 0n,
    hasCaNetWorthCert: false,
    aadhaarConsent: true,
    livePhotoCaptureRef: 'SBX-SELFIE-LENDER',
    ...extra,
  });

  // D1. Clean lender → straight-through KYC_VERIFIED, ACTIVE, and the 56.7 eligibility blockers are gone
  const lid = await mkParticipant('INDIVIDUAL_LENDER');
  const lres = await LenderOnboardingService.completeLenderOnboarding(lenderInput(lid, randomIndividualPan()) as any, db);
  const pstat = (await db.query('SELECT status FROM participants WHERE id = $1;', [lid])).rows[0].status;
  assert(lres.status === 'KYC_VERIFIED' && lres.identityVerification.decision === 'AUTO_VERIFIED', '58.D1 clean lender reaches KYC_VERIFIED straight-through');
  assert(pstat === 'ACTIVE', '58.D1 verified lender participant becomes ACTIVE');
  assert((lres.identityVerification.identity?.ageYears ?? 0) >= 18, '58.D1 age computed from verified DOB (typed DOB 2010 ignored)');
  const elig = await ParticipantEligibilityService.evaluateLenderEligibility(BigInt(lid), 'GENERAL_ELIGIBILITY', 0n, db as any);
  const blockerText = elig.blockers.join(' | ');
  assert(!blockerText.includes('RULE-LND-AGE'), `58.D1 RULE-LND-AGE no longer blocks the verified lender`);
  assert(!/onboarding KYC status/i.test(blockerText), `58.D1 lender KYC status no longer blocks eligibility`);
  console.log(`      (remaining eligibility blockers for reference: ${blockerText || 'none'})`);

  // D2. Lender with identity exception → review → maker → checker approves → KYC_VERIFIED
  await db.query('DELETE FROM identity_records WHERE pan_blind_index = $1;', [SecurityCrypto.generateBlindIndex('SBXPZ0001Z')]);
  const lid2 = await mkParticipant('INDIVIDUAL_LENDER');
  const lres2 = await LenderOnboardingService.completeLenderOnboarding(lenderInput(lid2, 'SBXPZ0001Z') as any, db);
  assert(lres2.status === 'KYC_REVIEW_REQUIRED' && Boolean(lres2.identityVerification.complianceCaseId), '58.D2 DOB mismatch lender → KYC_REVIEW_REQUIRED with case');
  const caseId = lres2.identityVerification.complianceCaseId!;
  await MakerCheckerEngine.assignCase(caseId, 9101, db);
  await MakerCheckerEngine.submitMakerRecommendation(caseId, 9101, 'APPROVE', 'PAN DOB clerical variance verified against CKYC record.', db);
  let selfApprovalBlocked = false;
  try {
    await MakerCheckerEngine.executeCheckerDecision(caseId, 9101, 'APPROVED', 'self', db);
  } catch (e: any) {
    selfApprovalBlocked = /Segregation of Duties/.test(String(e.message));
  }
  assert(selfApprovalBlocked, '58.D2 maker cannot approve own case');
  await MakerCheckerEngine.executeCheckerDecision(caseId, 9102, 'APPROVED', 'Independent checker concurs.', db);
  const app2 = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [lid2])).rows[0];
  assert(app2?.status === 'KYC_VERIFIED', '58.D2 checker approval → KYC_VERIFIED');

  // D3. Several open cases: approving all but one is not enough
  const lid3 = await mkParticipant('INDIVIDUAL_LENDER');
  const lres3 = await LenderOnboardingService.completeLenderOnboarding(
    lenderInput(lid3, randomIndividualPan(), { livePhotoCaptureRef: undefined, isPoliticallyExposed: true }) as any,
    db
  );
  const cases3 = (await db.query(`SELECT id, case_type FROM compliance_cases WHERE participant_id = $1 AND status = 'OPEN' ORDER BY case_type;`, [lid3])).rows;
  assert(lres3.status === 'KYC_REVIEW_REQUIRED' && cases3.map((c: any) => c.case_type).join() === 'EDD_ONBOARDING,KYC_REVIEW,PEP_EVALUATION', '58.D3 identity exception + PEP → three open cases (enhanced due diligence too, as for borrowers)');
  const approveCase = async (id: string) => {
    await MakerCheckerEngine.assignCase(id, 9201, db);
    await MakerCheckerEngine.submitMakerRecommendation(id, 9201, 'APPROVE', 'Reviewed.', db);
    await MakerCheckerEngine.executeCheckerDecision(id, 9202, 'APPROVED', 'Concur.', db);
  };
  await approveCase(String(cases3[0].id));
  await approveCase(String(cases3[1].id));
  const mid = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [lid3])).rows[0].status;
  assert(mid === 'KYC_REVIEW_REQUIRED', '58.D3 KYC stays under review while another case is open');
  await approveCase(String(cases3[2].id));
  const fin = (await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [lid3])).rows[0].status;
  assert(fin === 'KYC_VERIFIED', '58.D3 KYC verified only after all cases are approved');

  // D4. Checker rejection is recorded with reasons
  const lid4 = await mkParticipant('INDIVIDUAL_LENDER');
  const lres4 = await LenderOnboardingService.completeLenderOnboarding(lenderInput(lid4, randomIndividualPan(), { aadhaarConsent: false }) as any, db);
  const c4 = lres4.identityVerification.complianceCaseId!;
  await MakerCheckerEngine.assignCase(c4, 9301, db);
  await MakerCheckerEngine.submitMakerRecommendation(c4, 9301, 'REJECT', 'Alternate OVD not furnished.', db);
  await MakerCheckerEngine.executeCheckerDecision(c4, 9302, 'OVERRULED_REJECT', 'Rejected: identity could not be established via an alternate route.', db);
  const app4 = (await db.query('SELECT status, rejection_reason_code, rejection_notes FROM customer_onboarding_applications WHERE participant_id = $1;', [lid4])).rows[0];
  assert(app4.status === 'KYC_REJECTED' && app4.rejection_reason_code === 'COMPLIANCE_CASE_REJECTED' && /alternate route/.test(app4.rejection_notes || ''), '58.D4 checker rejection → KYC_REJECTED with recorded reason');

  console.log(`\n  Phase 58 suite: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}
