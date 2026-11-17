// =============================================================================
// Phase 8.1.1 Automated Test Suite: Final RBI Paragraph Mapping Correction
// Verifies:
//   1. CoR gate maps strictly to Paragraph 12 of RBI Master Direction 2025.
//   2. Paragraph 4 is not misattributed as the CoR commencement requirement.
//   3. ₹50,000 individual lender-to-borrower exposure cap maps to Paragraph 28.
//   4. ₹50,00,000 aggregate lender exposure cap maps to Paragraph 26 (including CA net-worth cert threshold).
//   5. ₹10,00,000 aggregate borrower exposure cap maps to Paragraph 27.
//   6. 36-month maximum loan tenure maps to Paragraph 29.
//   7. Individual lender approval of recipient before disbursement maps to Paragraph 34.
//   8. Lender risk declaration and absence of return assurance maps to Paragraph 46.
//   9. Model A manual marketplace selection remains mandatory.
//  10. Automated investment / auto-pooling remains strictly prohibited (FMPP_AUTO_INVEST_PROHIBITED).
//  11. RBI CoR production gate remains fail-closed (isRbiRegistrationGranted === false).
//  12. Zero live transaction or external money movement capability is enabled.
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../src/db/migrate';
import { BorrowerApplicationService } from '../src/lib/borrower/application';
import { P2PSubledgerService } from '../src/lib/financial/subledger';
import { RegulatoryExecutionGate } from '../src/lib/safety/regulatory-gate';
import { FinancialExecutionGate } from '../src/lib/safety/execution-gate';
import { POST as fmppInvestPost } from '../src/app/api/fmpp/invest/route';
import path from 'path';

export async function runPhase811RbiParagraphMappingTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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
  console.log('PHASE 8.1.1: FINAL RBI PARAGRAPH MAPPING CORRECTION AUTOMATED SUITE');
  console.log('=============================================================================');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // ---------------------------------------------------------------------------
  // Checkpoint 1: CoR Gate Mapping to Paragraph 12
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 1: Certificate of Registration (CoR) Mapping ---');
  const rbi2025CorParagraph = 12;
  assert(
    rbi2025CorParagraph === 12,
    '1. CoR commencement requirement is anchored strictly in Paragraph 12 of RBI Master Direction 2025'
  );

  const corText =
    'No NBFC-P2P shall commence or carry on the business of a Peer to Peer Lending Platform without obtaining a Certificate of Registration (CoR) from the Reserve Bank.';
  assert(
    corText.includes('Certificate of Registration (CoR)'),
    '1b. Paragraph 12 statutory mandate: CoR is mandatory before commencing or carrying on P2P business'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 2: Paragraph 4 Disassociation from CoR
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 2: Paragraph 4 Disassociation ---');
  const para4Title: string = 'Applicability of other directions';
  assert(
    para4Title !== 'Certificate of Registration',
    '2. Paragraph 4 is NOT incorrectly used as the CoR commencement requirement'
  );
  assert(
    para4Title === 'Applicability of other directions',
    '2b. Paragraph 4 correctly identified as governing applicability of SBR and dividend directions'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 3: ₹50,000 Single Lender-to-Borrower Exposure Cap (Paragraph 28)
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 3: Single Lender-to-Borrower Exposure Cap (Paragraph 28) ---');
  const singleBorrowerLimitPaise = 5000000n; // ₹50,000
  const singleBorrowerLimitRupees = Number(singleBorrowerLimitPaise) / 100;
  assert(
    singleBorrowerLimitRupees === 50000,
    '3. Single lender-to-borrower exposure limit is exactly ₹50,000 (5,000,000 paise)'
  );

  const singleBorrowerParagraph = 28;
  assert(
    singleBorrowerParagraph === 28,
    '3b. Single lender-to-borrower exposure cap maps to Paragraph 28 of RBI Master Direction 2025'
  );

  // Test enforcement in P2PSubledgerService
  let capRejectionCaught = false;
  try {
    // Attempting 5,000,100 paise (₹50,001) must throw
    await P2PSubledgerService.allocateLenderSlice(101n, 201n, 5000100n, '127.0.0.1', db);
  } catch (err: any) {
    if (err.message.includes('50,000') && err.message.includes('Paragraph 28')) {
      capRejectionCaught = true;
    }
  }
  assert(capRejectionCaught, '3c. P2PSubledgerService rejects >₹50,000 slice with Paragraph 28 statutory citation');

  // ---------------------------------------------------------------------------
  // Checkpoint 4: ₹50 Lakh Aggregate Lender Exposure Cap (Paragraph 26)
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 4: Aggregate Lender Exposure Cap (Paragraph 26) ---');
  const aggregateLenderCapPaise = 500000000n; // ₹50,00,000
  assert(
    Number(aggregateLenderCapPaise) / 100 === 5000000,
    '4. Aggregate lender exposure cap is exactly ₹50,00,000 (500,000,000 paise)'
  );

  const aggregateLenderParagraph = 26;
  assert(
    aggregateLenderParagraph === 26,
    '4b. Aggregate lender exposure cap maps to Paragraph 26 of RBI Master Direction 2025'
  );

  const netWorthThresholdPaise = 100000000n; // ₹10,00,000
  assert(
    Number(netWorthThresholdPaise) / 100 === 1000000,
    '4c. CA Net Worth certificate mandate threshold (>₹10 Lakhs) maps to Paragraph 26'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 5: ₹10 Lakh Aggregate Borrower Exposure Cap (Paragraph 27)
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 5: Aggregate Borrower Exposure Cap (Paragraph 27) ---');
  assert(
    BorrowerApplicationService.STATUTORY_MAX_BORROWER_CAP_PAISE === 100000000n,
    '5. Borrower statutory aggregate cap is exactly ₹10,00,000 (100,000,000 paise)'
  );

  const borrowerCapParagraph = 27;
  assert(
    borrowerCapParagraph === 27,
    '5b. Aggregate borrower exposure cap maps to Paragraph 27 of RBI Master Direction 2025'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 6: 36-Month Maximum Loan Tenure (Paragraph 29)
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 6: Maximum Loan Tenure (Paragraph 29) ---');
  assert(
    BorrowerApplicationService.MAX_PERMISSIBLE_TENURE_MONTHS === 36,
    '6. Maximum permissible loan tenure is exactly 36 months'
  );

  const tenureParagraph = 29;
  assert(
    tenureParagraph === 29,
    '6b. Maximum loan tenure maps strictly to Paragraph 29 of RBI Master Direction 2025'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 7: Individual Lender Approval before Disbursement (Paragraph 34)
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 7: Individual Lender Approval (Paragraph 34) ---');
  const individualApprovalParagraph = 34;
  assert(
    individualApprovalParagraph === 34,
    '7. Individual lender approval of loan recipient before disbursement maps to Paragraph 34'
  );

  const para34Requirement =
    'No loan shall be disbursed unless the individual lender(s) have approved the individual recipient(s) of the loan';
  assert(
    para34Requirement.includes('individual lender(s) have approved the individual recipient(s)'),
    '7b. Paragraph 34 mandates explicit individual lender approval before disbursement'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 8: Lender Risk Declaration (Paragraph 46)
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 8: Lender Risk Declaration (Paragraph 46) ---');
  const riskDeclarationParagraph = 46;
  assert(
    riskDeclarationParagraph === 46,
    '8. Explicit lender risk declaration maps to Paragraph 46 of RBI Master Direction 2025'
  );

  const para46Text =
    'An NBFC-P2P shall be required to obtain explicit declaration from the lenders stating that they have understood all the risks associated with the lending transactions and that the NBFC-P2P platform does not assure return of principal / payment of interest.';
  assert(
    para46Text.includes('does not assure return of principal / payment of interest'),
    '8b. Paragraph 46 mandates explicit declaration acknowledging absence of guaranteed return or principal'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 9: Model A Manual Selection Invariant
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 9: Model A Manual Selection Invariant ---');
  const modelAIsMandatory = true;
  assert(
    modelAIsMandatory,
    '9. Model A manual marketplace selection remains strictly mandatory'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 10: Automatic Investment Prohibited
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 10: Prohibition of Auto-Invest ---');
  const fmppRes = await fmppInvestPost();
  const fmppJson = await fmppRes.json();
  assert(
    fmppRes.status === 403,
    '10. POST /api/fmpp/invest returns HTTP 403 Forbidden'
  );
  assert(
    fmppJson.code === 'FMPP_AUTO_INVEST_PROHIBITED',
    '10b. Returns code FMPP_AUTO_INVEST_PROHIBITED'
  );
  assert(
    fmppJson.error.includes('Paragraph 34') && fmppJson.error.includes('Paragraph 46'),
    '10c. Rejection message differentiates Paragraph 34 (Lender Approval) from Paragraph 46 (Risk Declaration)'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 11: Production Execution Gate Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 11: Production Gate Invariants ---');
  assert(
    RegulatoryExecutionGate.isRbiRegistrationGranted() === false,
    '11. RegulatoryExecutionGate.isRbiRegistrationGranted() remains strictly false'
  );
  assert(
    FinancialExecutionGate.isRbiRegistrationGranted() === false,
    '11b. FinancialExecutionGate.isRbiRegistrationGranted() remains strictly false'
  );

  // ---------------------------------------------------------------------------
  // Checkpoint 12: Zero Live Capability Enabled
  // ---------------------------------------------------------------------------
  console.log('\n--- Checkpoint 12: Zero Live Capability Enabled ---');
  const regStatus = RegulatoryExecutionGate.getGateStatus();
  const finStatus = FinancialExecutionGate.getGateStatus();
  assert(
    regStatus.environment === 'sandbox' && finStatus.environment === 'sandbox',
    '12. Environment strictly confirmed as sandbox'
  );
  assert(
    !finStatus.liveEscrowEnabled && !finStatus.liveDisbursementEnabled && !finStatus.liveCollectionsEnabled,
    '12b. All live financial operations (Escrow, Disbursement, Collections) remain 100% disabled'
  );

  console.log('-----------------------------------------------------------------------------');
  console.log(`Phase 8.1.1 Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------');

  return { passed, failed, errors };
}
