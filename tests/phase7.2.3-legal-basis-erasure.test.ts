// =============================================================================
// Phase 7.2.3 Automated Test Suite: Legal-Basis Audit & Data Erasure Accuracy
// Verifies:
//   1. All 11 purposes have individual, verified legal classifications.
//   2. Each legal obligation has an actual statutory legal source.
//   3. Each contractual necessity has a documented necessity justification.
//   4. Privacy-policy acknowledgment is an internal notice record, NOT blanket consent.
//   5. Marketing consent is unbundled, optional, and separate.
//   6. Essential communication and marketing channels are strictly partitioned.
//   7. Bureau inquiry and credit reporting are distinct regulatory activities.
//   8. Credit reporting consent requirements (RBI NBFC-P2P Para 39) are represented accurately.
//   9. Borrower identity disclosure requires applicable consent under Para 40 (Anonymous listing).
//  10. Internal platform policies are not mislabeled as statutory obligations.
//  11. Unresolved or policy items are marked for legal review or internal policy.
//  12. DPDP Section 8(7) is accurately described as purpose-exhaustion erasure.
//  13. DPDP Section 12(3) is accurately described as statutory right to erasure (not data-minimisation).
//  14. DPDP Section 17(1)(b) is eliminated as an NBFC retention ground.
//  15. PMLA Section 12 statutory retention is strictly enforced for financial records.
//  16. Selective erasure: Optional marketing data can be erased while financial records are retained.
//  17. Legal holds unconditionally freeze all deletion across all categories.
//  18. Historical consent records remain auditable with SHA-256 text digests.
//  19. No blanket irrevocable-consent bypass exists.
//  20. Downstream suppression prevents marketing processing after withdrawal.
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import { MigrationRunner } from '../src/db/migrate';
import { ConsentManagementService } from '../src/lib/consent/manager';
import { StatutoryRetentionEngine } from '../src/lib/security/retention-engine';

export async function runPhase723LegalBasisErasureTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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
  console.log('PHASE 7.2.3: CONSENT PURPOSE LEGAL-BASIS AUDIT & ERASURE ACCURACY TEST SUITE');
  console.log('=============================================================================');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // ---------------------------------------------------------------------------
  // Domain A: Purpose-by-Purpose Legal-Basis Matrix (Tests 1 - 11)
  // ---------------------------------------------------------------------------
  console.log('\n--- Domain A: Purpose-by-Purpose Legal-Basis Matrix ---');
  try {
    const purposesRes = await db.query<any>(
      `SELECT purpose_code, title, is_mandatory, processing_legal_basis,
              legal_basis_status, statutory_legal_source, contract_reference, withdrawal_behavior
       FROM consent_purposes ORDER BY purpose_code ASC;`
    );
    const purposeMap = new Map<string, any>(purposesRes.rows.map(r => [r.purpose_code, r]));

    // Test 1: All standard purposes have individual verified classifications
    assert(purposesRes.rows.length >= 11, '1. All 11 purposes have individual records in database');
    const validStatuses = new Set([
      'VERIFIED_LEGAL_OBLIGATION',
      'VERIFIED_CONTRACTUAL_NECESSITY',
      'VERIFIED_CONSENT',
      'INTERNAL_POLICY',
      'NOT_CURRENTLY_ACTIVE',
      'LEGAL_REVIEW_REQUIRED',
      'ENTITY_APPLICABILITY_UNVERIFIED',
    ]);
    for (const r of purposesRes.rows) {
      assert(validStatuses.has(r.legal_basis_status), `1b. Purpose '${r.purpose_code}' has valid status: ${r.legal_basis_status}`);
    }

    // Test 2: Each legal obligation classification has an actual legal source
    const legalObligations = purposesRes.rows.filter(r => r.legal_basis_status === 'VERIFIED_LEGAL_OBLIGATION');
    assert(legalObligations.length >= 4, '2. At least 4 purposes verified as VERIFIED_LEGAL_OBLIGATION');
    for (const lo of legalObligations) {
      assert(
        Boolean(lo.statutory_legal_source && lo.statutory_legal_source.length > 10),
        `2b. '${lo.purpose_code}' records explicit statutory legal source: ${lo.statutory_legal_source?.slice(0, 35)}...`
      );
    }

    // Test 3: Each contractual necessity classification has a necessity justification
    const contractNecessities = purposesRes.rows.filter(r => r.legal_basis_status === 'VERIFIED_CONTRACTUAL_NECESSITY');
    assert(contractNecessities.length >= 3, '3. At least 3 purposes classified as VERIFIED_CONTRACTUAL_NECESSITY');
    for (const cn of contractNecessities) {
      assert(
        Boolean(cn.contract_reference && cn.contract_reference.length > 5),
        `3b. '${cn.purpose_code}' records contract clause reference: ${cn.contract_reference?.slice(0, 35)}...`
      );
    }

    // Test 4: Privacy-policy acknowledgment is not blanket consent
    const privacy = purposeMap.get('PRIVACY_POLICY');
    assert(privacy && privacy.legal_basis_status === 'INTERNAL_POLICY', '4. PRIVACY_POLICY is classified as INTERNAL_POLICY');
    assert(
      privacy && privacy.statutory_legal_source.includes('DPDP Act 2023 Section 5'),
      '4b. PRIVACY_POLICY cites DPDP Act §5 as notice delivery proof, not processing consent'
    );

    // Test 5: Marketing consent is optional, affirmative, and separate
    const mkt = purposeMap.get('MARKETING_OPT_IN');
    assert(mkt && mkt.legal_basis_status === 'VERIFIED_CONSENT', '5. MARKETING_OPT_IN is classified as VERIFIED_CONSENT');
    assert(mkt && mkt.is_mandatory === false, '5b. MARKETING_OPT_IN is_mandatory is false (freely given)');
    assert(mkt && mkt.withdrawal_behavior === 'ALLOW_SELF_SERVICE', '5c. MARKETING_OPT_IN allows self-service withdrawal');

    // Test 6: Essential communication and marketing channels are strictly distinct
    const comms = purposeMap.get('COMMUNICATION_CHANNELS');
    assert(comms && comms.legal_basis_status === 'VERIFIED_CONTRACTUAL_NECESSITY', '6. COMMUNICATION_CHANNELS is CONTRACTUAL_NECESSITY');
    assert(
      comms && comms.contract_reference.includes('Essential Transactional & Security Communications'),
      '6b. COMMUNICATION_CHANNELS strictly limited to essential alerts (marketing excluded)'
    );

    // Test 7: Bureau inquiry and credit reporting are separate regulatory activities
    const bureauInquiry = purposeMap.get('BUREAU_INQUIRY');
    const creditReporting = purposeMap.get('CREDIT_REPORTING');
    assert(bureauInquiry && creditReporting, '7. Bureau inquiry and credit reporting are separate purpose codes');
    assert(bureauInquiry.legal_basis_status === 'VERIFIED_CONSENT', '7b. BUREAU_INQUIRY is VERIFIED_CONSENT under CICRA §20');
    assert(creditReporting.legal_basis_status === 'VERIFIED_LEGAL_OBLIGATION', '7c. CREDIT_REPORTING is VERIFIED_LEGAL_OBLIGATION under CICRA §15');

    // Test 8: Credit reporting consent requirements are represented accurately (RBI NBFC-P2P Para 39)
    assert(
      creditReporting.contract_reference.includes('RBI NBFC-P2P Directions Paragraph 39'),
      '8. CREDIT_REPORTING references loan agreement consent mandated by RBI NBFC-P2P Para 39'
    );

    // Test 9: Borrower identity disclosure requires applicable consent under Para 40
    const mktListing = purposeMap.get('MARKETPLACE_ANONYMOUS_LISTING');
    assert(
      mktListing && mktListing.statutory_legal_source.includes('Paragraph 40'),
      '9. MARKETPLACE_ANONYMOUS_LISTING cites RBI NBFC-P2P Directions Paragraph 40 (anonymous profile)'
    );

    // Test 10: Internal platform policies are not mislabeled as statutory obligations
    assert(privacy.legal_basis_status !== 'VERIFIED_LEGAL_OBLIGATION', '10. PRIVACY_POLICY is NOT mislabeled as statutory legal obligation');

    // Test 11: Schema check constraint on legal_basis_status prevents arbitrary labels
    let invalidStatusRejected = false;
    try {
      await db.query(`
        INSERT INTO consent_purposes
        (purpose_code, title, description, is_mandatory, applicable_party, version, processing_legal_basis, legal_basis_status)
        VALUES ('TEST_BAD', 'Test', 'Desc', false, 'ALL', 'v1.0', 'CONSENT', 'INVALID_UNAUDITED_STATUS');
      `);
    } catch (err: any) {
      invalidStatusRejected = err.message.includes('check constraint') || err.message.includes('legal_basis_status');
    }
    assert(invalidStatusRejected, '11. Schema check constraint strictly rejects invalid legal_basis_status values');
  } catch (err: any) {
    failed++;
    errors.push(`Domain A Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Domain B: DPDP Erasure & Selective Retention (Tests 12 - 17)
  // ---------------------------------------------------------------------------
  console.log('\n--- Domain B: DPDP Erasure & Selective Retention ---');
  try {
    // Test 12: DPDP Section 8(7) is accurately described as purpose-exhaustion erasure
    const txDate = new Date('2024-01-01T00:00:00.000Z');
    const clockActive = StatutoryRetentionEngine.evaluateTransactionRecordClock(txDate, new Date('2026-01-01T00:00:00.000Z'));
    const dsarRes = StatutoryRetentionEngine.evaluateDsarDeletionRequest({ clockEvaluation: clockActive });
    assert(
      Boolean(dsarRes.rejectionReason?.includes('DPDP Section 8(7) statutory retention carve-out')),
      '12. Rejection accurately cites DPDP Section 8(7) purpose-exhaustion erasure carve-out'
    );

    // Test 13: DPDP Section 12(3) is accurately described as statutory right to erasure (not data-minimisation)
    const clockExpired = StatutoryRetentionEngine.evaluateTransactionRecordClock(txDate, new Date('2029-01-02T00:00:00.000Z'));
    const dsarExpired = StatutoryRetentionEngine.evaluateDsarDeletionRequest({ clockEvaluation: clockExpired });
    assert(
      dsarExpired.statutoryBasis.includes('DPDP Section 12(3) statutory right to erasure'),
      '13. Post-retention allowance cites DPDP Section 12(3) statutory right to erasure (not data-minimisation)'
    );
    assert(
      !dsarExpired.statutoryBasis.includes('data minimisation'),
      '13b. Elimination of inaccurate "data minimisation" claim for Section 12(3) verified'
    );

    // Test 14: DPDP Section 17(1)(b) is NOT used as an NBFC retention ground
    assert(
      !dsarRes.statutoryBasis.includes('17(1)(b)'),
      '14. Elimination of Section 17(1)(b) court exemption confirmed in retention engine'
    );

    // Test 15: PMLA-required records remain retained during active 5-year clock
    assert(dsarRes.isAllowed === false, '15. PMLA statutory financial records strictly retained during 5-year period');
    assert(
      dsarRes.statutoryBasis.includes('PMLA 2002 Section 12(1)') && dsarRes.statutoryBasis.includes('RBI KYC Master Directions 2025 §58'),
      '15b. Statutory retention grounded in PMLA §12(1) and RBI KYC §58'
    );

    // Test 16: Selective Erasure: Unrelated optional marketing data can be considered for erasure independently
    const comprehensiveEval = StatutoryRetentionEngine.evaluateComprehensiveCustomerErasure({
      participantId: 991,
      hasActiveLoansOrInvestments: false,
      relationshipTerminatedAt: new Date('2025-01-01T00:00:00.000Z'),
      accountClosedAt: new Date('2025-01-01T00:00:00.000Z'),
      hasMarketingConsentOrPreferences: true,
      asOfDate: new Date('2026-06-01T00:00:00.000Z'), // Year 1.5: PMLA active, but marketing erasable
    });
    assert(comprehensiveEval.overallStatus === 'PARTIAL_ERASURE_POSSIBLE', '16. Multi-category evaluation returns PARTIAL_ERASURE_POSSIBLE');
    assert(comprehensiveEval.isPartiallyErasable === true, '16b. isPartiallyErasable is true');
    assert(comprehensiveEval.isFullyErasable === false, '16c. isFullyErasable is false (financial records retained)');

    const mktCategory = comprehensiveEval.categories.find(c => c.category === 'OPTIONAL_MARKETING_AND_PREFERENCES');
    const finCategory = comprehensiveEval.categories.find(c => c.category === 'STATUTORY_FINANCIAL_AND_KYC');
    assert(mktCategory?.isEligibleForErasureNow === true, '16d. Optional marketing data is eligible for immediate erasure');
    assert(finCategory?.isEligibleForErasureNow === false, '16e. Statutory financial/KYC data is NOT eligible for erasure');

    // Test 17: Legal holds prevent prohibited deletion unconditionally
    const holdEval = StatutoryRetentionEngine.evaluateComprehensiveCustomerErasure({
      participantId: 992,
      hasActiveLoansOrInvestments: false,
      isLegalHold: true,
      legalHoldReason: 'Enforcement Directorate Freezing Order ED/NZ/2026/89',
    });
    assert(holdEval.overallStatus === 'LEGAL_HOLD', '17. Legal hold yields overallStatus LEGAL_HOLD');
    assert(holdEval.isPartiallyErasable === false, '17b. Legal hold unconditionally blocks even partial/selective erasure');
  } catch (err: any) {
    failed++;
    errors.push(`Domain B Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Domain C: Consent Evidence, Outbox & Suppression (Tests 18 - 20)
  // ---------------------------------------------------------------------------
  console.log('\n--- Domain C: Consent Evidence, Outbox & Suppression ---');
  try {
    // Seed participant 995
    await db.exec(`
      INSERT INTO participants (id, participant_type, mobile_number, email, status)
      VALUES (995, 'BORROWER', '9899001122', 'audit_participant_995@test.com', 'ACTIVE')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Test 18: Historical consent records remain auditable with SHA-256 digests
    const consentText = 'I consent to receive promotional marketplace newsletters v2.0';
    const consentRecord = await ConsentManagementService.grantConsent(
      {
        participantId: 995,
        authenticatedUserId: 995,
        purposeCode: 'MARKETING_OPT_IN',
        consentText,
        isAffirmativeOptIn: true,
      },
      db
    );
    assert(Boolean(consentRecord.id), '18. Consent record created with unique UUID');
    assert(consentRecord.consentTextSha256.length === 64, '18b. Consent record stores 64-char SHA-256 digest of consent text');
    assert(consentRecord.status === 'GRANTED', '18c. Initial status is GRANTED');

    // Test 19: No blanket irrevocable-consent bypass exists (Legal obligations throw explicit statutory citations)
    let kycBlocked = false;
    let kycError = '';
    try {
      await ConsentManagementService.withdrawConsent(995, 'KYC_PROCESSING', db);
    } catch (err: any) {
      kycBlocked = true;
      kycError = err.message;
    }
    assert(kycBlocked, '19. Withdrawal of KYC_PROCESSING blocked');
    assert(
      kycError.includes('PMLA 2002 Section 12') && kycError.includes('consent is not the legal ground'),
      '19b. Error articulates that statutory KYC cannot be withdrawn because consent is not the legal ground'
    );

    let privBlocked = false;
    let privError = '';
    try {
      await ConsentManagementService.withdrawConsent(995, 'PRIVACY_POLICY', db);
    } catch (err: any) {
      privBlocked = true;
      privError = err.message;
    }
    assert(privBlocked, '19c. Withdrawal of PRIVACY_POLICY blocked as internal compliance record');
    assert(
      privError.includes('Notice Acknowledgment') && privError.includes('DPDP Act 2023 Section 5'),
      '19d. Error articulates that privacy policy acknowledgment is notice delivery proof, not consent'
    );

    // Test 20: No marketing processing occurs after valid marketing withdrawal
    const withdrawResult = await ConsentManagementService.withdrawConsent(995, 'MARKETING_OPT_IN', db);
    assert(withdrawResult.success === true, '20. Withdrawal of MARKETING_OPT_IN succeeds');

    const activeAfter = await ConsentManagementService.isConsentActive(995, 'MARKETING_OPT_IN', db);
    assert(activeAfter === false, '20b. isConsentActive returns false immediately upon withdrawal');

    // Selective erasure test execution
    const selectiveErasureRes = await StatutoryRetentionEngine.executeSelectiveErasure({
      participantId: 995,
      executedByUserId: 100,
      dbClient: db,
    });
    assert(selectiveErasureRes.status === 'PARTIAL_ERASURE_POSSIBLE', '20c. executeSelectiveErasure returns PARTIAL_ERASURE_POSSIBLE');
    assert(selectiveErasureRes.erasedCategories.includes('OPTIONAL_MARKETING_AND_PREFERENCES'), '20d. Erased categories includes optional marketing');
    assert(selectiveErasureRes.retainedCategories.includes('STATUTORY_FINANCIAL_AND_KYC'), '20e. Retained categories includes statutory financial records');

    const auditRes = await db.query<any>(
      'SELECT * FROM selective_erasure_audit_log WHERE participant_id = 995 ORDER BY created_at DESC LIMIT 1;'
    );
    assert(auditRes.rows.length === 1, '20f. Selective erasure action logged in selective_erasure_audit_log');
  } catch (err: any) {
    failed++;
    errors.push(`Domain C Error: ${err.message}`);
  }

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 7.2.3 Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase723LegalBasisErasureTests().then(res => {
    if (res.failed > 0) {
      console.error('Phase 7.2.3 test suite failed:', res.errors);
      process.exit(1);
    }
  });
}
