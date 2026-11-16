// =============================================================================
// Phase 7.2.4 Automated Test Suite: RBI / CICRA / Income-Tax Legal Reference Corrections
// Verifies:
//   1. RBI paragraph 23(3) is the direct credit-information access consent reference.
//   2. CICRA Section 20 is classified as privacy principles, not the direct RBI consent mandate.
//   3. RBI paragraph 39 includes participant consent requirements for CIC reporting agreements.
//   4. RBI paragraph 40 requires borrower identity disclosure consent (Para 40(1)(i)).
//   5. RBI paragraph 37 is correctly described as escrow/bank-account verification mechanism.
//   6. RBI paragraph 46 is correctly mapped to lender risk declarations.
//   7. Income-tax Act, 2025 Section 262 replaces obsolete reference where applicable.
//   8. PAN verification under RBI KYC paragraph 17(10) is conditional on PAN being obtained.
//   9. No universal PAN collection obligation is invented.
//  10. No generic bank penny-drop mandate is invented.
//  11. Reporting obligations are assigned to the correct legal entity.
//  12. Credit reporting and bureau inquiry are distinct.
//  13. Marketplace anonymous listing and identity disclosure are distinct.
//  14. Model A workflow is not mislabeled as the paragraph 46 declaration.
//  15. Contractual necessity has supporting contract evidence.
//  16. Privacy policy acknowledgment is not blanket consent.
//  17. Marketing remains separate and withdrawable.
//  18. Unverified legal bases do not enable live processing.
//  19. Historical consent evidence remains intact.
//  20. Production execution gate remains enforced.
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import { MigrationRunner } from '../src/db/migrate';
import { ConsentManagementService } from '../src/lib/consent/manager';
import { RegulatoryExecutionGate } from '../src/lib/safety/regulatory-gate';

export async function runPhase724RegulatoryReferenceCorrectionsTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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
  console.log('PHASE 7.2.4: REGULATORY REFERENCE CORRECTIONS & ENTITY APPLICABILITY SUITE');
  console.log('=============================================================================');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  try {
    const purposesRes = await db.query<any>(
      `SELECT purpose_code, title, is_mandatory, processing_legal_basis,
              legal_basis_status, statutory_legal_source, contract_reference,
              responsible_entity_type, regulatory_status, applicable_activity_level,
              withdrawal_behavior, is_active
       FROM consent_purposes ORDER BY purpose_code ASC;`
    );
    const purposeMap = new Map<string, any>(purposesRes.rows.map(r => [r.purpose_code, r]));

    // ---------------------------------------------------------------------------
    // Area 1: RBI Paragraph 23(3) as Direct Bureau Access Consent Source
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 1: Bureau Inquiry Statutory Consent (RBI Para 23(3)) ---');
    const bureauInquiry = purposeMap.get('BUREAU_INQUIRY');
    assert(Boolean(bureauInquiry), '1. Purpose BUREAU_INQUIRY exists in registry');
    assert(
      bureauInquiry?.statutory_legal_source.includes('Paragraph 23(3)'),
      '1b. BUREAU_INQUIRY cites RBI NBFC-P2P Directions 2025 Paragraph 23(3) as direct statutory consent source'
    );
    assert(
      bureauInquiry?.legal_basis_status === 'VERIFIED_CONSENT',
      '1c. BUREAU_INQUIRY is classified as VERIFIED_CONSENT'
    );

    // ---------------------------------------------------------------------------
    // Area 2: CICRA Section 20 Privacy Principles Distinction
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 2: CICRA Section 20 Classification as Privacy Principles ---');
    assert(
      bureauInquiry?.statutory_legal_source.includes('CICRA 2005 Section 20 (Privacy Principles)'),
      '2. CICRA Section 20 is classified specifically as Privacy Principles'
    );
    assert(
      !bureauInquiry?.statutory_legal_source.includes('CICRA 2005 Section 20(1) & CIC Rules'),
      '2b. Obsolete citation framing CICRA Section 20(1) as the sole direct consent mandate is removed'
    );

    // ---------------------------------------------------------------------------
    // Area 3: RBI Paragraph 39 Agreement Consent for CIC Reporting
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 3: Credit Reporting & Agreement Consents (RBI Para 39) ---');
    const creditReporting = purposeMap.get('CREDIT_REPORTING');
    assert(Boolean(creditReporting), '3. Purpose CREDIT_REPORTING exists in registry');
    assert(
      creditReporting?.statutory_legal_source.includes('Paragraph 39'),
      '3b. CREDIT_REPORTING cites RBI NBFC-P2P Directions 2025 Paragraph 39'
    );
    assert(
      creditReporting?.statutory_legal_source.includes('Credit Information Reporting Directions, 2025'),
      '3c. CREDIT_REPORTING incorporates RBI Master Direction - Credit Information Reporting Directions, 2025'
    );
    assert(
      creditReporting?.contract_reference.includes('Paragraph 39'),
      '3d. CREDIT_REPORTING acknowledges agreement consent clause mandated by Paragraph 39'
    );

    // ---------------------------------------------------------------------------
    // Area 4: RBI Paragraph 40 & 40(1)(i) Borrower Identity Disclosure Consent
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 4: Marketplace Disclosures & Borrower Identity Consent (RBI Para 40) ---');
    const anonListing = purposeMap.get('MARKETPLACE_ANONYMOUS_LISTING');
    const idDisclosure = purposeMap.get('BORROWER_IDENTITY_DISCLOSURE');
    assert(Boolean(anonListing), '4. MARKETPLACE_ANONYMOUS_LISTING exists in registry');
    assert(Boolean(idDisclosure), '4b. BORROWER_IDENTITY_DISCLOSURE exists as distinct purpose');
    assert(
      idDisclosure?.statutory_legal_source.includes('Paragraph 40(1)(i)'),
      '4c. BORROWER_IDENTITY_DISCLOSURE cites RBI NBFC-P2P Directions 2025 Paragraph 40(1)(i)'
    );
    assert(
      idDisclosure?.legal_basis_status === 'VERIFIED_CONSENT',
      '4d. Borrower personal identity disclosure is classified as VERIFIED_CONSENT'
    );

    // ---------------------------------------------------------------------------
    // Area 5: RBI Paragraph 37 Escrow & Bank Account Verification Mechanism
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 5: Escrow Mechanism & Bank Verification (RBI Para 37) ---');
    const bankVerif = purposeMap.get('BANK_VERIFICATION');
    assert(Boolean(bankVerif), '5. Purpose BANK_VERIFICATION exists in registry');
    assert(
      bankVerif?.statutory_legal_source.includes('Paragraph 37'),
      '5b. BANK_VERIFICATION cites RBI NBFC-P2P Directions 2025 Paragraph 37'
    );
    assert(
      !bankVerif?.statutory_legal_source.includes('Paragraph 18'),
      '5c. Obsolete 2017 Paragraph 18 citation has been eliminated'
    );

    // ---------------------------------------------------------------------------
    // Area 6: RBI Paragraph 46 Lender Risk Declaration Mapping
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 6: Lender Risk Declaration (RBI Para 46) ---');
    const lenderDecl = purposeMap.get('LENDER_MODEL_A_DECLARATION');
    assert(Boolean(lenderDecl), '6. Purpose LENDER_MODEL_A_DECLARATION exists in registry');
    assert(
      lenderDecl?.statutory_legal_source.includes('Paragraph 46'),
      '6b. LENDER_MODEL_A_DECLARATION cites RBI NBFC-P2P Directions 2025 Paragraph 46'
    );
    assert(
      !lenderDecl?.statutory_legal_source.includes('Paragraph 10(1)'),
      '6c. Obsolete Paragraph 10(1) prudential limits misattribution is eliminated'
    );

    // ---------------------------------------------------------------------------
    // Area 7: Income-tax Act, 2025 Section 262 Replacement
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 7: Income-tax Act, 2025 Section 262 Modernization ---');
    const panVerif = purposeMap.get('PAN_VERIFICATION');
    assert(Boolean(panVerif), '7. Purpose PAN_VERIFICATION exists in registry');
    assert(
      panVerif?.statutory_legal_source.includes('Income-tax Act, 2025 Section 262'),
      '7b. PAN_VERIFICATION cites Income-tax Act, 2025 Section 262 (commenced 1 April 2026)'
    );
    assert(
      !panVerif?.statutory_legal_source.includes('Income Tax Act 1961 Section 139A'),
      '7c. Obsolete Income Tax Act 1961 Section 139A reference has been replaced'
    );

    // ---------------------------------------------------------------------------
    // Area 8: Conditional Nature of PAN Verification under RBI KYC Para 17(10)
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 8: Conditional PAN Verification under RBI KYC Para 17(10) ---');
    assert(
      panVerif?.statutory_legal_source.includes('Paragraph 17(10)'),
      '8. PAN_VERIFICATION cites RBI Master Direction - KYC Directions, 2025 Paragraph 17(10)'
    );
    assert(
      panVerif?.applicable_activity_level.includes('Conditional verification of PAN if submitted'),
      '8b. Activity level reflects that verification is conditional upon customer submitting PAN'
    );

    // ---------------------------------------------------------------------------
    // Area 9: No Universal PAN Collection Obligation Invented
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 9: Protection Against Universal PAN Collection Invention ---');
    assert(
      panVerif?.applicable_activity_level.includes('does not establish universal customer collection obligation'),
      '9. Registry explicitly clarifies that no universal customer PAN collection obligation is invented'
    );

    // ---------------------------------------------------------------------------
    // Area 10: No Generic Bank Penny-Drop Mandate Invented
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 10: Protection Against Generic Penny-Drop Mandate Invention ---');
    assert(
      bankVerif?.applicable_activity_level.includes('penny drop is platform-selected method, not universal statutory mandate'),
      '10. Registry explicitly clarifies that penny drop is a platform-selected mechanism under Para 37, not a universal statutory mandate'
    );

    // ---------------------------------------------------------------------------
    // Area 11: Responsible Legal Entity Assignment
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 11: Legal Entity Responsibility Distinction ---');
    assert(
      bureauInquiry?.responsible_entity_type === 'LICENSED_NBFC_P2P',
      '11. Bureau inquiry assigned to LICENSED_NBFC_P2P'
    );
    assert(
      creditReporting?.responsible_entity_type === 'LICENSED_NBFC_P2P',
      '11b. Credit reporting assigned to LICENSED_NBFC_P2P'
    );
    assert(
      bankVerif?.responsible_entity_type === 'SOFTWARE_OPERATOR_AND_ESCROW_TRUSTEE',
      '11c. Bank verification assigned to SOFTWARE_OPERATOR_AND_ESCROW_TRUSTEE'
    );
    assert(
      anonListing?.responsible_entity_type === 'SOFTWARE_OPERATOR',
      '11d. Anonymous marketplace listing assigned to SOFTWARE_OPERATOR'
    );

    // ---------------------------------------------------------------------------
    // Area 12: Distinct Separation of Bureau Inquiry vs Credit Reporting
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 12: Credit Reporting vs Bureau Inquiry Separation ---');
    assert(
      bureauInquiry?.legal_basis_status === 'VERIFIED_CONSENT' &&
      creditReporting?.legal_basis_status === 'VERIFIED_LEGAL_OBLIGATION',
      '12. Bureau inquiry is VERIFIED_CONSENT while Credit Reporting is VERIFIED_LEGAL_OBLIGATION'
    );
    assert(
      bureauInquiry?.withdrawal_behavior === 'ALLOW_SELF_SERVICE' &&
      creditReporting?.withdrawal_behavior === 'PROCESSING_REQUIRED_BY_LAW',
      '12b. Bureau inquiry allows self-service withdrawal before pull; reporting is non-withdrawable'
    );

    // ---------------------------------------------------------------------------
    // Area 13: Distinct Separation of Anonymous Listing vs Identity Disclosure
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 13: Anonymous Listing vs Identity Disclosure Separation ---');
    assert(
      anonListing?.legal_basis_status === 'VERIFIED_CONTRACTUAL_NECESSITY' &&
      idDisclosure?.legal_basis_status === 'VERIFIED_CONSENT',
      '13. Anonymous listing is CONTRACTUAL_NECESSITY while identity disclosure is VERIFIED_CONSENT'
    );
    assert(
      anonListing?.purpose_code !== idDisclosure?.purpose_code,
      '13b. Anonymous listing and identity disclosure maintain separate purpose codes'
    );

    // ---------------------------------------------------------------------------
    // Area 14: Model A Workflow Separation from Paragraph 46 Declaration
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 14: Model A Workflow vs Paragraph 46 Statutory Declaration ---');
    assert(
      lenderDecl?.applicable_activity_level.includes('distinct from Model A selection workflow'),
      '14. Registry distinguishes statutory risk declaration (Para 46) from internal Model A selection workflow'
    );

    // ---------------------------------------------------------------------------
    // Area 15: Contractual Necessity Grounded in Actual Contract Terms
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 15: Contractual Necessity Evidence ---');
    const tos = purposeMap.get('TERMS_OF_SERVICE');
    const comms = purposeMap.get('COMMUNICATION_CHANNELS');
    assert(
      tos?.contract_reference.includes('Platform Master Terms of Service §3'),
      '15. TERMS_OF_SERVICE cites specific Master Terms §3'
    );
    assert(
      comms?.contract_reference.includes('Platform Service Agreement §8'),
      '15b. COMMUNICATION_CHANNELS cites Service Agreement §8'
    );

    // ---------------------------------------------------------------------------
    // Area 16: Privacy Policy Notice Acknowledgment is Not Blanket Consent
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 16: Privacy Notice Delivery Separation from Consent ---');
    const privacy = purposeMap.get('PRIVACY_POLICY');
    assert(
      privacy?.legal_basis_status === 'INTERNAL_POLICY',
      '16. PRIVACY_POLICY classified as INTERNAL_POLICY'
    );
    assert(
      privacy?.applicable_activity_level.includes('does not constitute processing consent'),
      '16b. PRIVACY_POLICY explicitly documented as notice delivery proof, not processing consent'
    );

    // ---------------------------------------------------------------------------
    // Area 17: Marketing Consent Remains Separate and Withdrawable
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 17: Marketing Unbundled and Withdrawable ---');
    const marketing = purposeMap.get('MARKETING_OPT_IN');
    assert(
      marketing?.legal_basis_status === 'VERIFIED_CONSENT' && marketing?.is_mandatory === false,
      '17. MARKETING_OPT_IN is unbundled, optional VERIFIED_CONSENT'
    );
    assert(
      marketing?.withdrawal_behavior === 'ALLOW_SELF_SERVICE',
      '17b. MARKETING_OPT_IN permits unconditional self-service withdrawal'
    );

    // ---------------------------------------------------------------------------
    // Area 18: Unverified Legal Bases Block Live Processing
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 18: Unverified Legal Bases Execution Gate Blocking ---');
    const unverifiedPurpose = purposeMap.get('THIRD_PARTY_DATA_ENRICHMENT');
    assert(Boolean(unverifiedPurpose), '18. THIRD_PARTY_DATA_ENRICHMENT exists as test fixture');
    assert(
      unverifiedPurpose?.legal_basis_status === 'ENTITY_APPLICABILITY_UNVERIFIED',
      '18b. THIRD_PARTY_DATA_ENRICHMENT has status ENTITY_APPLICABILITY_UNVERIFIED'
    );
    let executionBlocked = false;
    try {
      await ConsentManagementService.assertPurposeExecutionAllowed('THIRD_PARTY_DATA_ENRICHMENT', db);
    } catch (err: any) {
      executionBlocked = err.message.includes('ENTITY_APPLICABILITY_UNVERIFIED');
    }
    assert(executionBlocked, '18c. assertPurposeExecutionAllowed blocks purpose with ENTITY_APPLICABILITY_UNVERIFIED');

    // ---------------------------------------------------------------------------
    // Area 19: Historical Consent Lineage Preserved in History Table
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 19: Historical Legal-Basis Registry & Audit Lineage ---');
    const historyRes = await db.query<any>(
      `SELECT purpose_code, version_number, previous_statutory_source, corrected_statutory_source, correction_rationale
       FROM consent_purpose_legal_basis_history ORDER BY purpose_code, version_number ASC;`
    );
    assert(historyRes.rows.length >= 11, '19. consent_purpose_legal_basis_history contains versioned audit lineage');
    const bureauHistory = historyRes.rows.find(r => r.purpose_code === 'BUREAU_INQUIRY' && r.version_number === 2);
    assert(
      Boolean(bureauHistory && bureauHistory.corrected_statutory_source.includes('Paragraph 23(3)')),
      '19b. History table logs transition of BUREAU_INQUIRY to Paragraph 23(3)'
    );
    const declHistory = historyRes.rows.find(r => r.purpose_code === 'LENDER_MODEL_A_DECLARATION' && r.version_number === 2);
    assert(
      Boolean(declHistory && declHistory.corrected_statutory_source.includes('Paragraph 46')),
      '19c. History table logs transition of LENDER_MODEL_A_DECLARATION to Paragraph 46'
    );

    // ---------------------------------------------------------------------------
    // Area 20: Production Execution Gate Invariants Enforced
    // ---------------------------------------------------------------------------
    console.log('\n--- Area 20: Production Execution Gate Invariants ---');
    const gateStatus = RegulatoryExecutionGate.getGateStatus();
    assert(
      RegulatoryExecutionGate.isRbiRegistrationGranted() === false,
      '20. Production execution gate remains strictly closed (isRbiRegistrationGranted === false in sandbox)'
    );
    assert(
      gateStatus.isCompletelyLocked === true,
      '20b. Gate status is completely locked (all live operations disabled in sandbox)'
    );
    assert(
      gateStatus.environment === 'sandbox',
      '20c. Environment is verified as sandbox'
    );

  } catch (err: any) {
    failed++;
    errors.push(`Phase 7.2.4 Test Suite Error: ${err.message}`);
  }

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 7.2.4 Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase724RegulatoryReferenceCorrectionsTests()
    .then(res => {
      console.log(res);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}
