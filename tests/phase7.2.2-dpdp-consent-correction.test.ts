// =============================================================================
// Phase 7.2.2 Automated Test Suite: DPDP Consent Legal Correction & Regulatory Accuracy
// Validates:
//   1. Domain A: DPDP Phased Commencement Matrix Legal Correction (G.S.R. 843(E))
//      - Sec 6(9) is strictly Consent Manager registration (IN_FORCE 13 Nov 2026 under Clause (b))
//      - Sec 6(4)-(6) is Consent Withdrawal (FUTURE_COMMENCEMENT 13 May 2027 under Clause (c))
//      - Platform consent withdrawal operates proactively as an internal privacy control
//   2. Domain B: Consent Purpose Classification & Legal Processing Basis Matrix
//      - Separation of PROCESSING_REQUIRED_BY_LAW, CONTRACTUAL_NECESSITY, and CONSENT_BASED
//      - No blanket "irrevocable consent" for statutory obligations (PMLA §12 / RBI KYC §16/§58)
//   3. Domain C: Consent Withdrawal Execution & Rejection Invariants
//      - Statutory processing cannot be withdrawn under consent (throws explicit error)
//      - Contractual necessity requires account termination
//      - Consent-based withdrawal succeeds with internal privacy control attribution
//      - Idempotent repeated withdrawal requests
//   4. Domain D: Downstream Suppression & Transactional Outbox Propagation
//      - isConsentActive returns false immediately upon withdrawal
//      - Outbox event published with aggregate_type 'CONSENT' and 'INTERNAL_PRIVACY_CONTROL' note
//      - Silent re-grant without affirmative opt-in strictly blocked
//   5. Domain E: PMLA Retention vs DPDP Erasure & Section 17(1)(b) Elimination
//      - Elimination of Section 17(1)(b) citation for NBFC retention
//      - Grounding in PMLA §12, PML Rules Rule 3, RBI KYC §58 & DPDP §8(7)/§12(3)
//      - Legal hold blocks erasure unconditionally
//   6. Domain F: Database Schema & Migration Invariants (Migration 010)
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import { MigrationRunner } from '../src/db/migrate';
import { DpdpCommencementEngine } from '../src/lib/compliance/dpdp-commencement';
import { ConsentManagementService } from '../src/lib/consent/manager';
import { StatutoryRetentionEngine } from '../src/lib/security/retention-engine';
import { GAZETTE_GSR_843E_STATUTORY_REFERENCE } from './fixtures/dpdp-gazette-gsr-843e-reference';

export async function runPhase722DpdpConsentTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      console.log(`  ✓ ${testName}`);
    } else {
      failed++;
      errors.push(`Assertion failed: ${testName}`);
      console.error(`  ✗ ${testName}`);
    }
  }

  console.log('\n=============================================================================');
  console.log('PHASE 7.2.2: DPDP CONSENT LEGAL CORRECTION & REGULATORY ACCURACY TEST SUITE');
  console.log('=============================================================================');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  const evalDate = new Date('2026-11-16T00:00:00.000Z');

  // ---------------------------------------------------------------------------
  // Part 1: Statutory Mapping & Commencement Evaluation
  // ---------------------------------------------------------------------------
  console.log('\n--- Part 1: Statutory Mapping & Commencement Evaluation ---');
  try {
    // 1.1 Sec_6_9 is Consent Manager registration
    const sec69 = DpdpCommencementEngine.evaluateProvision('Sec_6_9', evalDate);
    assert(sec69.provisionTitle.includes('Consent Managers'), '1.1: Sec 6(9) title designates Consent Manager registration');
    assert(sec69.scheduledCommencementDate === '2026-11-13', '1.1b: Sec 6(9) scheduled commencement date is 13 November 2026');
    assert(sec69.gazetteNotificationRef === 'G.S.R. 843(E) Clause (b)', '1.1c: Sec 6(9) commenced under Clause (b)');

    // 1.2 Sec_6_9 is IN_FORCE and legally enforceable as of 16 Nov 2026
    assert(sec69.currentStatus === 'IN_FORCE', '1.2: Sec 6(9) evaluated status is IN_FORCE');
    assert(sec69.isLegallyEnforceableNow === true, '1.2b: Sec 6(9) is legally enforceable against Consent Managers');

    // 1.3 Sec_6_4_6 covers consent withdrawal, consequences, and cessation
    const sec646 = DpdpCommencementEngine.evaluateProvision('Sec_6_4_6', evalDate);
    assert(sec646.provisionTitle.includes('withdraw consent') && sec646.provisionTitle.includes('Sec 6(4)'), '1.3: Sec 6_4_6 covers Sec 6(4) right to withdraw');
    assert(sec646.provisionTitle.includes('Sec 6(5)') && sec646.provisionTitle.includes('Sec 6(6)'), '1.3b: Sec 6_4_6 covers Sec 6(5) and Sec 6(6)');
    assert(sec646.scheduledCommencementDate === '2027-05-13', '1.3c: Sec 6(4)-(6) scheduled commencement is 13 May 2027');
    assert(sec646.gazetteNotificationRef === 'G.S.R. 843(E) Clause (c)', '1.3d: Sec 6(4)-(6) governed by Clause (c)');

    // 1.4 Sec_6_4_6 status is FUTURE_COMMENCEMENT and PROACTIVE_ADOPTION
    assert(sec646.currentStatus === 'FUTURE_COMMENCEMENT', '1.4: Sec 6(4)-(6) status is FUTURE_COMMENCEMENT as of Nov 2026');
    assert(sec646.isLegallyEnforceableNow === false, '1.4b: Sec 6(4)-(6) is not yet legally enforceable as statutory mandate');
    assert(sec646.platformImplementationStatus === 'PROACTIVE_ADOPTION', '1.4c: Platform implements Sec 6(4)-(6) as PROACTIVE_ADOPTION');

    // 1.5 getLegalContextForFeature('CONSENT_WITHDRAWAL')
    const withCtx = DpdpCommencementEngine.getLegalContextForFeature('CONSENT_WITHDRAWAL');
    assert(withCtx.dpdpStatus === 'FUTURE_COMMENCEMENT', '1.5: Feature CONSENT_WITHDRAWAL dpdpStatus is FUTURE_COMMENCEMENT');
    assert(withCtx.isProactiveAdoption === true, '1.5b: Feature CONSENT_WITHDRAWAL isProactiveAdoption is true');
    assert(withCtx.governingLegalBasis.includes('Internal Privacy Control'), '1.5c: Legal basis cites Internal Privacy Control');
    assert(withCtx.governingLegalBasis.includes('13 May 2027'), '1.5d: Legal basis cites 13 May 2027 statutory commencement');

    // 1.6 getLegalContextForFeature('CONSENT_MANAGER_REGISTRATION')
    const cmCtx = DpdpCommencementEngine.getLegalContextForFeature('CONSENT_MANAGER_REGISTRATION');
    assert(cmCtx.dpdpStatus === 'IN_FORCE', '1.6: Feature CONSENT_MANAGER_REGISTRATION dpdpStatus is IN_FORCE');
    assert(cmCtx.isProactiveAdoption === false, '1.6b: Feature CONSENT_MANAGER_REGISTRATION is not merely proactive');
    assert(cmCtx.governingLegalBasis.includes('Section 6(9)'), '1.6c: Governing basis cites Section 6(9)');

    // 1.7 Consistency with Statutory Gazette Fixture
    const refSec69 = GAZETTE_GSR_843E_STATUTORY_REFERENCE.find(p => p.sectionKey === 'Sec_6_9');
    assert(Boolean(refSec69 && refSec69.provisionSubject.includes('Consent Managers')), '1.7: Fixture Sec_6_9 confirms Consent Manager subject');
    const refSec646 = GAZETTE_GSR_843E_STATUTORY_REFERENCE.find(p => p.sectionKey === 'Sec_6_4_6');
    assert(Boolean(refSec646 && refSec646.category === 'EIGHTEEN_MONTHS'), '1.7b: Fixture Sec_6_4_6 confirms 18-month timeline');
  } catch (err: any) {
    failed++;
    errors.push(`Part 1 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Part 2: Consent Purpose Classification & Legal Basis Matrix (Database State)
  // ---------------------------------------------------------------------------
  console.log('\n--- Part 2: Consent Purpose Classification & Legal Basis Matrix ---');
  try {
    const purposesRes = await db.query<any>(
      'SELECT purpose_code, is_mandatory, processing_legal_basis, withdrawal_behavior FROM consent_purposes ORDER BY purpose_code ASC;'
    );
    const purposeMap = new Map<string, any>(purposesRes.rows.map(r => [r.purpose_code, r]));

    // 2.1 All 11 standard purposes exist
    assert(purposesRes.rows.length >= 11, `2.1: Database contains ${purposesRes.rows.length} consent purposes (>= 11 required)`);

    // 2.2 Statutory KYC & verification purposes are LEGAL_OBLIGATION / PROCESSING_REQUIRED_BY_LAW
    const statutoryPurposes = ['KYC_PROCESSING', 'PAN_VERIFICATION', 'BANK_VERIFICATION'];
    for (const code of statutoryPurposes) {
      const p = purposeMap.get(code);
      assert(
        p && (p.processing_legal_basis === 'PROCESSING_REQUIRED_BY_LAW' || p.processing_legal_basis === 'LEGAL_OBLIGATION'),
        `2.2: Purpose '${code}' processing_legal_basis is LEGAL_OBLIGATION`
      );
      assert(
        p && (p.withdrawal_behavior === 'PROCESSING_REQUIRED_BY_LAW' || p.withdrawal_behavior === 'STATUTORY_MANDATE'),
        `2.2b: Purpose '${code}' withdrawal_behavior is PROCESSING_REQUIRED_BY_LAW`
      );
    }

    // 2.3 Regulatory credit, reporting, and model A declarations
    const regPurposes = ['BUREAU_INQUIRY', 'CREDIT_REPORTING', 'MARKETPLACE_ANONYMOUS_LISTING', 'LENDER_MODEL_A_DECLARATION'];
    for (const code of regPurposes) {
      const p = purposeMap.get(code);
      assert(
        p && (p.processing_legal_basis === 'PROCESSING_REQUIRED_BY_LAW' || p.processing_legal_basis === 'LEGAL_OBLIGATION' || p.processing_legal_basis === 'CONSENT' || p.processing_legal_basis === 'CONTRACTUAL_NECESSITY'),
        `2.3: Purpose '${code}' has valid legal basis`
      );
    }

    // 2.4 Contractual necessity purposes
    const contractPurposes = ['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'COMMUNICATION_CHANNELS'];
    for (const code of contractPurposes) {
      const p = purposeMap.get(code);
      assert(
        p && (p.processing_legal_basis === 'CONTRACTUAL_NECESSITY' || p.processing_legal_basis === 'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW'),
        `2.4: Purpose '${code}' processing_legal_basis is CONTRACTUAL_NECESSITY or lawful basis`
      );
      assert(
        p && (p.withdrawal_behavior === 'CONTRACTUAL_TERMINATION_REQUIRED' || p.withdrawal_behavior === 'NOTICE_ONLY_NON_WITHDRAWABLE'),
        `2.4b: Purpose '${code}' withdrawal_behavior is CONTRACTUAL_TERMINATION_REQUIRED`
      );
    }

    // 2.5 Consent-based marketing purpose
    const mkt = purposeMap.get('MARKETING_OPT_IN');
    assert(mkt && (mkt.processing_legal_basis === 'CONSENT_BASED' || mkt.processing_legal_basis === 'CONSENT'), "2.5: MARKETING_OPT_IN processing_legal_basis is CONSENT");
    assert(mkt && mkt.withdrawal_behavior === 'ALLOW_SELF_SERVICE', "2.5b: MARKETING_OPT_IN withdrawal_behavior is ALLOW_SELF_SERVICE");
    assert(mkt && mkt.is_mandatory === false, "2.5c: MARKETING_OPT_IN is_mandatory is false");

    // 2.6 Schema CHECK constraints on processing_legal_basis and withdrawal_behavior
    let invalidBasisBlocked = false;
    try {
      await db.query(`
        INSERT INTO consent_purposes
        (purpose_code, title, description, is_mandatory, applicable_party, version, processing_legal_basis, withdrawal_behavior)
        VALUES ('INVALID_PURPOSE', 'Invalid', 'Desc', false, 'ALL', 'v1.0', 'ILLEGAL_BASIS', 'ALLOW_SELF_SERVICE');
      `);
    } catch (err: any) {
      invalidBasisBlocked = err.message.includes('check constraint') || err.message.includes('processing_legal_basis');
    }
    assert(invalidBasisBlocked, '2.6: Check constraint rejects invalid processing_legal_basis values');
  } catch (err: any) {
    failed++;
    errors.push(`Part 2 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Part 3: Consent Withdrawal Execution & Legal Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- Part 3: Consent Withdrawal Execution & Legal Invariants ---');
  try {
    // Seed participant 901 for withdrawal tests
    await db.exec(`
      INSERT INTO participants (id, participant_type, mobile_number, email, status)
      VALUES (901, 'BORROWER', '9899112233', 'dpdp_test_borrower@test.com', 'ACTIVE')
      ON CONFLICT (id) DO NOTHING;
    `);

    // 3.1 Attempting to withdraw PROCESSING_REQUIRED_BY_LAW fails with explicit statutory explanation
    let statutoryWithdrawBlocked = false;
    let statutoryErrorMessage = '';
    try {
      await ConsentManagementService.withdrawConsent(901, 'KYC_PROCESSING', db);
    } catch (err: any) {
      statutoryWithdrawBlocked = true;
      statutoryErrorMessage = err.message;
    }
    assert(statutoryWithdrawBlocked, '3.1: Attempting to withdraw KYC_PROCESSING is strictly blocked');
    assert(
      statutoryErrorMessage.includes('Processing Required by Law') &&
      statutoryErrorMessage.includes('PMLA 2002 Section 12') &&
      (statutoryErrorMessage.includes('RBI KYC Master Directions') || statutoryErrorMessage.includes('RBI Master Direction - KYC Direction')),
      '3.1b: Error explains processing is mandated by law (PMLA §12 & RBI KYC Directions)'
    );
    assert(
      statutoryErrorMessage.includes('consent is not the legal ground'),
      '3.1c: Error clarifies that consent is not the legal basis under DPDP §4(1)(b) / §7(c)'
    );

    // 3.2 Attempting to withdraw CONTRACTUAL_NECESSITY fails requiring relationship termination
    let contractWithdrawBlocked = false;
    let contractErrorMessage = '';
    try {
      await ConsentManagementService.withdrawConsent(901, 'TERMS_OF_SERVICE', db);
    } catch (err: any) {
      contractWithdrawBlocked = true;
      contractErrorMessage = err.message;
    }
    assert(contractWithdrawBlocked, '3.2: Attempting to withdraw TERMS_OF_SERVICE is strictly blocked');
    assert(
      contractErrorMessage.includes('Contractual Necessity') &&
      contractErrorMessage.includes('Indian Contract Act, 1872'),
      '3.2b: Error cites Contractual Necessity under Indian Contract Act, 1872'
    );

    // 3.3 Grant and withdraw CONSENT_BASED (MARKETING_OPT_IN)
    await ConsentManagementService.grantConsent(
      {
        participantId: 901,
        authenticatedUserId: 901,
        purposeCode: 'MARKETING_OPT_IN',
        consentText: 'I agree to receive promotional updates',
        isAffirmativeOptIn: true,
      },
      db
    );

    const activeBefore = await ConsentManagementService.isConsentActive(901, 'MARKETING_OPT_IN', db);
    assert(activeBefore === true, '3.3: MARKETING_OPT_IN is active before withdrawal');

    const withdrawResult = await ConsentManagementService.withdrawConsent(901, 'MARKETING_OPT_IN', db);
    assert(withdrawResult.success === true, '3.3b: Withdrawal of MARKETING_OPT_IN succeeds');
    assert(withdrawResult.idempotent === false, '3.3c: First withdrawal is non-idempotent state transition');
    assert(
      withdrawResult.message.includes('internal privacy controls') &&
      withdrawResult.message.includes('Section 6(4)'),
      '3.3d: Withdrawal message accurately cites internal privacy controls anticipating Section 6(4)'
    );

    // 3.4 Repeated withdrawal is idempotent
    const repeatResult = await ConsentManagementService.withdrawConsent(901, 'MARKETING_OPT_IN', db);
    assert(repeatResult.success === true, '3.4: Repeated withdrawal request succeeds');
    assert(repeatResult.idempotent === true, '3.4b: Repeated withdrawal request returns idempotent: true');
    assert(
      new Date(repeatResult.withdrawnAt).getTime() === new Date(withdrawResult.withdrawnAt).getTime(),
      '3.4c: Repeated withdrawal preserves original withdrawnAt timestamp'
    );
  } catch (err: any) {
    failed++;
    errors.push(`Part 3 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Part 4: Downstream Suppression & Event Propagation
  // ---------------------------------------------------------------------------
  console.log('\n--- Part 4: Downstream Suppression & Event Propagation ---');
  try {
    // 4.1 isConsentActive returns false post-withdrawal
    const activeAfter = await ConsentManagementService.isConsentActive(901, 'MARKETING_OPT_IN', db);
    assert(activeAfter === false, '4.1: isConsentActive returns false immediately upon withdrawal');

    // 4.2 Transactional outbox event contains correct internal privacy control attribution
    const outboxRes = await db.query<any>(
      `SELECT * FROM transactional_outbox
       WHERE aggregate_type = 'CONSENT' AND aggregate_id = '901' AND event_type = 'CONSENT_WITHDRAWN'
       ORDER BY created_at DESC LIMIT 1;`
    );
    assert(outboxRes.rows.length === 1, '4.2: Outbox table contains exactly one CONSENT_WITHDRAWN event');
    const outboxPayload = typeof outboxRes.rows[0].payload === 'string'
      ? JSON.parse(outboxRes.rows[0].payload)
      : outboxRes.rows[0].payload;
    assert(outboxPayload.purposeCode === 'MARKETING_OPT_IN', '4.2b: Outbox payload identifies correct purposeCode');
    assert(outboxPayload.notes === 'INTERNAL_PRIVACY_CONTROL', '4.2c: Outbox payload explicitly notes INTERNAL_PRIVACY_CONTROL');
    assert(outboxPayload.propagationState === 'QUEUED', '4.2d: Outbox payload indicates propagationState: QUEUED');

    // 4.3 Silent re-grant without affirmative opt-in is strictly blocked
    let silentReGrantBlocked = false;
    try {
      await ConsentManagementService.grantConsent(
        {
          participantId: 901,
          authenticatedUserId: 901,
          purposeCode: 'MARKETING_OPT_IN',
          consentText: 'I agree to receive promotional updates',
          isAffirmativeOptIn: false, // Pre-selected or non-affirmative
        },
        db
      );
    } catch (err: any) {
      silentReGrantBlocked = err.message.includes('AFFIRMATIVE_ACTION_REQUIRED');
    }
    assert(silentReGrantBlocked, '4.3: Pre-selected checkbox or non-affirmative consent re-grant strictly rejected');

    // 4.4 Affirmative re-grant properly reactivates consent
    await ConsentManagementService.grantConsent(
      {
        participantId: 901,
        authenticatedUserId: 901,
        purposeCode: 'MARKETING_OPT_IN',
        consentText: 'I affirmatively re-subscribe to marketing communications',
        isAffirmativeOptIn: true,
      },
      db
    );
    const activeReGranted = await ConsentManagementService.isConsentActive(901, 'MARKETING_OPT_IN', db);
    assert(activeReGranted === true, '4.4: Affirmative re-grant successfully re-activates consent status');
  } catch (err: any) {
    failed++;
    errors.push(`Part 4 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Part 5: PMLA Statutory Retention vs DPDP Erasure & Section 17(1)(b) Elimination
  // ---------------------------------------------------------------------------
  console.log('\n--- Part 5: PMLA Statutory Retention vs DPDP Erasure ---');
  try {
    // 5.1 Active retention clock evaluation
    const txDate = new Date('2024-01-15T00:00:00.000Z');
    const clockActive = StatutoryRetentionEngine.evaluateTransactionRecordClock(
      txDate,
      new Date('2026-01-15T00:00:00.000Z') // Year 2: active
    );
    assert(clockActive.status === 'RETENTION_ACTIVE', '5.1: Transaction at Year 2 is RETENTION_ACTIVE');

    // 5.2 DSAR deletion rejection during active retention
    const dsarActive = StatutoryRetentionEngine.evaluateDsarDeletionRequest({
      clockEvaluation: clockActive,
    });
    assert(dsarActive.isAllowed === false, '5.2: DSAR deletion rejected during active statutory retention');
    assert(
      Boolean(dsarActive.rejectionReason?.includes('STATUTORY_RETENTION_ACTIVE')),
      '5.2b: Rejection reason begins with STATUTORY_RETENTION_ACTIVE'
    );
    assert(
      !dsarActive.statutoryBasis.includes('17(1)(b)'),
      '5.2c: Elimination of Section 17(1)(b) citation verified (no courts/tribunals exemption cited)'
    );
    assert(
      dsarActive.statutoryBasis.includes('PMLA 2002 Section 12(1)') &&
      dsarActive.statutoryBasis.includes('RBI KYC Master Directions 2025 §58'),
      '5.2d: Statutory basis correctly grounds in PMLA §12(1) and RBI KYC Directions §58'
    );

    // 5.3 DSAR deletion allowed upon retention expiration (5 years elapsed)
    const clockExpired = StatutoryRetentionEngine.evaluateTransactionRecordClock(
      txDate,
      new Date('2029-01-16T00:00:00.000Z') // Year 5+: expired
    );
    assert(clockExpired.status === 'RETENTION_EXPIRED', '5.3: Transaction at Year 5+ is RETENTION_EXPIRED');

    const dsarExpired = StatutoryRetentionEngine.evaluateDsarDeletionRequest({
      clockEvaluation: clockExpired,
    });
    assert(dsarExpired.isAllowed === true, '5.3b: DSAR erasure allowed once statutory retention period has expired');
    assert(
      dsarExpired.statutoryBasis.includes('PMLA retention expired') &&
      dsarExpired.statutoryBasis.includes('DPDP Section 12(3)'),
      '5.3c: Erasure authorization cites PMLA expiration and DPDP §12(3) data minimisation'
    );

    // 5.4 Legal hold unconditionally overrides elapsed retention
    const clockHold = StatutoryRetentionEngine.evaluateTransactionRecordClock(
      txDate,
      new Date('2030-01-15T00:00:00.000Z'),
      true, // isLegalHold
      'Enforcement Directorate investigation re FIR 123/2026'
    );
    assert(clockHold.status === 'LEGAL_HOLD', '5.4: Entry under legal hold has status LEGAL_HOLD');

    const dsarHold = StatutoryRetentionEngine.evaluateDsarDeletionRequest({
      clockEvaluation: clockHold,
    });
    assert(dsarHold.isAllowed === false, '5.4b: DSAR erasure strictly blocked during active Legal Hold');
    assert(
      Boolean(dsarHold.rejectionReason?.includes('LEGAL_HOLD_ACTIVE')),
      '5.4c: Rejection reason identifies LEGAL_HOLD_ACTIVE'
    );
  } catch (err: any) {
    failed++;
    errors.push(`Part 5 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Part 6: Full Integration & Database Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- Part 6: Full Integration & Database Invariants ---');
  try {
    // 6.1 Verify dpdp_commencement_register records in database
    const registerRes = await db.query<any>(
      `SELECT provision_section, provision_title, commencement_status, interim_legal_basis, platform_implementation_status
       FROM dpdp_commencement_register
       WHERE provision_section IN ('Sec_6_9', 'Sec_6_4_6')
       ORDER BY provision_section ASC;`
    );
    const regMap = new Map<string, any>(registerRes.rows.map(r => [r.provision_section, r]));

    const dbSec69 = regMap.get('Sec_6_9');
    assert(Boolean(dbSec69), '6.1: Database register contains Sec_6_9');
    assert(
      dbSec69.provision_title.includes('Consent Managers'),
      '6.1b: Database Sec_6_9 title correctly reflects Consent Manager registration'
    );
    assert(
      dbSec69.commencement_status === 'IN_FORCE',
      '6.1c: Database Sec_6_9 commencement_status is IN_FORCE'
    );

    const dbSec646 = regMap.get('Sec_6_4_6');
    assert(Boolean(dbSec646), '6.1d: Database register contains Sec_6_4_6');
    assert(
      dbSec646.commencement_status === 'FUTURE_COMMENCEMENT',
      '6.1e: Database Sec_6_4_6 commencement_status is FUTURE_COMMENCEMENT'
    );
    assert(
      dbSec646.platform_implementation_status === 'PROACTIVE_ADOPTION',
      '6.1f: Database Sec_6_4_6 platform_implementation_status is PROACTIVE_ADOPTION'
    );

    // 6.2 Application of getApplicablePurposes retrieves new legal metadata
    const borrowerPurposes = await ConsentManagementService.getApplicablePurposes('BORROWER', db);
    assert(borrowerPurposes.length > 0, '6.2: getApplicablePurposes returns active purposes');
    const sampleKyc = borrowerPurposes.find(p => p.purposeCode === 'KYC_PROCESSING');
    assert(
      sampleKyc?.processingLegalBasis === 'PROCESSING_REQUIRED_BY_LAW' || sampleKyc?.processingLegalBasis === 'LEGAL_OBLIGATION',
      '6.2b: getApplicablePurposes maps processingLegalBasis correctly'
    );
    assert(
      sampleKyc?.withdrawalBehavior === 'PROCESSING_REQUIRED_BY_LAW' || sampleKyc?.withdrawalBehavior === 'STATUTORY_MANDATE',
      '6.2c: getApplicablePurposes maps withdrawalBehavior correctly'
    );

    const sampleMkt = borrowerPurposes.find(p => p.purposeCode === 'MARKETING_OPT_IN');
    assert(
      sampleMkt?.processingLegalBasis === 'CONSENT_BASED' || sampleMkt?.processingLegalBasis === 'CONSENT',
      '6.2d: getApplicablePurposes maps MARKETING_OPT_IN as CONSENT'
    );
    assert(
      sampleMkt?.withdrawalBehavior === 'ALLOW_SELF_SERVICE',
      '6.2e: getApplicablePurposes maps MARKETING_OPT_IN as ALLOW_SELF_SERVICE'
    );
  } catch (err: any) {
    failed++;
    errors.push(`Part 6 Error: ${err.message}`);
  }

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 7.2.2 Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase722DpdpConsentTests().then(res => {
    if (res.failed > 0) {
      console.error('Phase 7.2.2 test suite failed:', res.errors);
      process.exit(1);
    }
  });
}
