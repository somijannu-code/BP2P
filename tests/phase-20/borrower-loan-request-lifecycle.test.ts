// =============================================================================
// Bankscart P2P Lending Platform — Phase 20 Test Suite
// Borrower Loan Request & Application Lifecycle Foundation
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 30: Borrower Self-Certification
// Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import assert from 'node:assert';
import path from 'node:path';
import { getDb, DatabaseClient } from '../../src/db/client';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { MigrationRunner } from '../../src/db/migrate';
import { acceptedDeclarations } from '../helpers/borrower-declarations';
import { BORROWER_DECLARATIONS_VERSION } from '../../src/lib/loan-request/declarations';

export async function runPhase20BorrowerLoanRequestTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 20: Borrower Loan Request & Application Lifecycle Foundation Tests');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}`);
      console.error(err);
      errors.push(`${name}: ${err.message}`);
      failed++;
    }
  }

  const db: DatabaseClient = await getDb();

  // Run migrations to ensure Migration 023 is applied
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Seed test users in auth_users
  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
    VALUES
      (9401, 'borrower9401@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9402, 'borrower9402@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9403, 'borrower9403_unverified@bankscart.test', 'hash', 'salt', 'BORROWER', false),
      (9405, 'maker9405@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9406, 'checker9406@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9407, 'dual_officer9407@bankscart.test', 'hash', 'salt', 'ADMIN', true)
    ON CONFLICT (id) DO NOTHING;
  `);

  // Snapshot financial ledger state for financial isolation invariants
  const initJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);

  // Setup prerequisites for borrower 9401 (fully eligible)
  await db.query(`
    INSERT INTO verification_cases (
      id, auth_user_id, verification_type, status, input_identifier_masked, provider_name
    ) VALUES 
      ('11111111-2222-3333-4444-555555555551', 9401, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
      ('11111111-2222-3333-4444-555555555552', 9401, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
    ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';
  `);

  await db.query(`
    INSERT INTO borrower_financial_profiles (
      id, auth_user_id, employment_type, employer_name, employment_duration_months,
      occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
      monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
      p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
    ) VALUES (
      '22222222-3333-4444-5555-666666666666', 9401, 'SALARIED', 'Tech Mahindra Ltd', 36,
      'IT_SOFTWARE', 12000000, 10000000, 2500000, 0,
      'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
    ) ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO underwriting_applications (
      id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome
    ) VALUES (
      '33333333-4444-5555-6666-777777777777', 9401, 20000000, 12, 'DEBT_CONSOLIDATION', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION'
    ) ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO underwriting_assessments (
      id, application_id, auth_user_id, policy_version_id, assessment_version,
      total_verified_monthly_income_paise, total_other_income_paise,
      total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
      indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
      current_disposable_income_paise, post_loan_disposable_income_paise,
      risk_classification, internal_score, score_label,
      rule_results, positive_factors, negative_factors, missing_information,
      recommendation, is_latest
    ) VALUES (
      '44444444-5555-6666-7777-888888888888',
      '33333333-4444-5555-6666-777777777777',
      9401, 'UW_POL_2025_V1', 1,
      10000000, 0,
      2500000, 0,
      1800000, 2500, 4300,
      7500000, 5700000,
      'LOW_RISK', 780, 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
      '[]'::jsonb, '["Good income"]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      'APPROVE_RECOMMENDATION', true
    ) ON CONFLICT (id) DO NOTHING;
  `);

  // ---------------------------------------------------------------------------
  // 1. ELIGIBILITY GATES EVALUATION TESTS
  // ---------------------------------------------------------------------------
  console.log('--- 1. Borrower Eligibility Gates Evaluation Tests ---');

  await test('1.1 Fully eligible borrower 9401 passes all eligibility gates', async () => {
    const res = await BorrowerLoanRequestService.evaluateBorrowerEligibility(9401, db);
    assert.strictEqual(res.isEligible, true, 'Fully verified borrower must be eligible');
    assert.strictEqual(res.canSubmit, true, 'Eligible borrower can submit');
    assert.strictEqual(res.blockingReasons.length, 0, 'Must have zero blocking reasons');
    assert.ok(res.verificationStatus?.kycVerified, 'KYC must be verified');
    assert.ok(res.verificationStatus?.bankVerified, 'Bank must be verified');
    assert.ok(res.financialProfile?.p2pCertified, 'P2P declaration must be certified');
    assert.ok(res.underwriting?.assessed, 'Underwriting assessment must exist');
  });

  await test('1.2 Borrower 9402 without KYC and financial profile fails eligibility gates', async () => {
    const res = await BorrowerLoanRequestService.evaluateBorrowerEligibility(9402, db);
    assert.strictEqual(res.isEligible, false, 'Unverified borrower must not be eligible');
    assert.strictEqual(res.canSubmit, false, 'Ineligible borrower cannot submit');
    assert.ok(res.blockingReasons.length >= 2, 'Must report missing prerequisites');
  });

  // ---------------------------------------------------------------------------
  // 2. DRAFT CREATION & STATUTORY CONSTRAINTS
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Draft Creation & Statutory Constraints Tests ---');

  let draftId: string;
  let draftRef: string;

  await test('2.1 Valid loan request draft creates row in borrower_loan_requests with status DRAFT', async () => {
    const draft = await BorrowerLoanRequestService.createDraft(
      {
        authUserId: 9401,
        requestedAmountPaise: 25000000n, // ₹2,50,000
        requestedTenureMonths: 24,
        loanPurpose: 'DEBT_CONSOLIDATION',
        loanDescription: 'Consolidating higher interest credit card debt.',
      },
      db
    );

    assert.ok(draft.id, 'Draft must have generated UUID');
    assert.ok(draft.referenceNumber.startsWith('BLR-'), 'Reference number must start with BLR-');
    assert.strictEqual(draft.authUserId, 9401);
    assert.strictEqual(draft.requestedAmountPaise, 25000000n);
    assert.strictEqual(draft.requestedTenureMonths, 24);
    assert.strictEqual(draft.status, 'DRAFT');
    assert.strictEqual(draft.version, 1);
    assert.strictEqual(draft.borrowerConsentAccepted, false);

    draftId = draft.id;
    draftRef = draft.referenceNumber;
  });

  await test('2.2 Statutory Cap Enforcement: Requested amount > ₹10,00,000 rejected under Paragraph 27', async () => {
    try {
      await BorrowerLoanRequestService.createDraft(
        {
          authUserId: 9401,
          requestedAmountPaise: 110000000n, // ₹11 Lakhs
          requestedTenureMonths: 12,
          loanPurpose: 'HOME_IMPROVEMENT',
        },
        db
      );
      assert.fail('Should have rejected amount > ₹10L');
    } catch (err: any) {
      assert.ok(err.message.includes('Paragraph 27'), 'Must cite Paragraph 27');
      assert.ok(err.message.includes('₹10,00,000'), 'Must cite ₹10,00,000 cap');
    }
  });

  await test('2.3 Statutory Tenure Enforcement: Requested tenure > 36 months rejected under Paragraph 29', async () => {
    try {
      await BorrowerLoanRequestService.createDraft(
        {
          authUserId: 9401,
          requestedAmountPaise: 10000000n,
          requestedTenureMonths: 48, // 48 months
          loanPurpose: 'EDUCATION',
        },
        db
      );
      assert.fail('Should have rejected tenure > 36 months');
    } catch (err: any) {
      assert.ok(err.message.includes('Paragraph 29'), 'Must cite Paragraph 29');
      assert.ok(err.message.includes('36 months'), 'Must cite 36 months cap');
    }
  });

  // ---------------------------------------------------------------------------
  // 3. TENANT ISOLATION, IDOR & REDACTION
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Tenant Isolation, IDOR & Redaction Tests ---');

  await test('3.1 IDOR Protection: Borrower 9402 cannot access Borrower 9401 loan request', async () => {
    try {
      await BorrowerLoanRequestService.getLoanRequestById(draftId, 9402, false, db);
      assert.fail('Borrower 9402 accessing Borrower 9401 draft should throw IDOR error');
    } catch (err: any) {
      assert.ok(err.message.includes('FORBIDDEN_IDOR'), 'Must throw FORBIDDEN_IDOR error');
    }
  });

  await test('3.2 Privileged Access: Operations caller can access Borrower 9401 request', async () => {
    const app = await BorrowerLoanRequestService.getLoanRequestById(draftId, 9405, true, db);
    assert.ok(app, 'Operations caller must be able to load request');
    assert.strictEqual(app?.id, draftId);
  });

  await test('3.3 Update Draft: Borrower 9401 updates draft terms and increments version', async () => {
    const updated = await BorrowerLoanRequestService.updateDraft(
      {
        loanRequestId: draftId,
        authUserId: 9401,
        requestedAmountPaise: 30000000n, // Updated to ₹3,00,000
        requestedTenureMonths: 18,
      },
      db
    );

    assert.strictEqual(updated.requestedAmountPaise, 30000000n);
    assert.strictEqual(updated.requestedTenureMonths, 18);
    assert.strictEqual(updated.version, 2);
  });

  // ---------------------------------------------------------------------------
  // 4. SUBMISSION & STATUTORY CONSENT DECLARATION
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Submission & Statutory Consent Declaration Tests ---');

  await test('4.1 Submission fails closed if consentAccepted is false', async () => {
    try {
      await BorrowerLoanRequestService.submitRequest(
        {
          loanRequestId: draftId,
          authUserId: 9401,
          consentAccepted: false,
        },
        db
      );
      assert.fail('Should fail without affirmative consent');
    } catch (err: any) {
      assert.ok(err.message.includes('consent'), 'Must require affirmative consent');
    }
  });

  await test('4.2 Submission succeeds with affirmative consent and transitions status to SUBMITTED', async () => {
    const submitted = await BorrowerLoanRequestService.submitRequest(
      {
        loanRequestId: draftId,
        authUserId: 9401,
        consentAccepted: true,
        ...acceptedDeclarations(),
        consentVersion: 'BANKSCART-LOAN-DISCLOSURE-2025-V1',
        consentText: 'I solemnly certify compliance with Paragraph 27 & 30.',
      },
      db
    );

    assert.strictEqual(submitted.status, 'SUBMITTED');
    assert.ok(submitted.submittedAt, 'Submitted timestamp must be recorded');
    assert.strictEqual(submitted.borrowerConsentAccepted, true);
    assert.ok(submitted.borrowerConsentTimestamp);
    assert.strictEqual(submitted.borrowerConsentVersion, BORROWER_DECLARATIONS_VERSION); // F65-24: canonical server version, not client-supplied
  });

  await test('4.3 Duplicate Submission: Already submitted request cannot be submitted again', async () => {
    try {
      await BorrowerLoanRequestService.submitRequest(
        {
          loanRequestId: draftId,
          authUserId: 9401,
          consentAccepted: true,
          ...acceptedDeclarations(),
        },
        db
      );
      assert.fail('Should fail on duplicate submission');
    } catch (err: any) {
      assert.ok(err.message.includes('Cannot re-submit') || err.message.includes('already in'));
    }
  });

  // ---------------------------------------------------------------------------
  // 5. OPERATIONS REVIEW: MAKER-CHECKER & INFORMATION REQUESTS
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Operations Review & Maker-Checker Dual Control Tests ---');

  await test('5.1 Anti-Self-Review: Reviewer cannot review own loan request', async () => {
    // If reviewer is borrower 9401
    try {
      await BorrowerLoanRequestService.startOperationsReview(draftId, 9401, 'ADMIN', db);
      assert.fail('Reviewer reviewing own application must be blocked');
    } catch (err: any) {
      assert.ok(err.message.includes('ANTI_SELF_REVIEW_VIOLATION'), 'Must throw ANTI_SELF_REVIEW_VIOLATION');
    }
  });

  await test('5.2 Operations Maker 9405 starts review -> UNDER_OPERATIONS_REVIEW', async () => {
    const reviewed = await BorrowerLoanRequestService.startOperationsReview(draftId, 9405, 'OPERATIONS_MAKER', db);
    assert.strictEqual(reviewed.status, 'UNDER_OPERATIONS_REVIEW');
    assert.strictEqual(reviewed.assignedReviewerId, 9405);
  });

  await test('5.3 Maker requests additional info -> ADDITIONAL_INFORMATION_REQUIRED', async () => {
    const infoReq = await BorrowerLoanRequestService.submitMakerRecommendation(
      {
        loanRequestId: draftId,
        makerUserId: 9405,
        makerRole: 'OPERATIONS_MAKER',
        recommendation: 'REQUEST_MORE_INFORMATION',
        notes: 'Please provide latest 3 months bank statement and utility bill.',
        requestedItems: ['Latest 3 months bank statement', 'Current utility bill'],
      },
      db
    );

    assert.strictEqual(infoReq.status, 'ADDITIONAL_INFORMATION_REQUIRED');
    assert.strictEqual(infoReq.makerRecommendation, 'REQUEST_MORE_INFORMATION');
    assert.strictEqual(infoReq.informationRequestedItems.length, 2);
  });

  await test('5.4 Borrower 9401 responds to information request -> RESUBMITTED', async () => {
    const responded = await BorrowerLoanRequestService.respondToInformationRequest(
      {
        loanRequestId: draftId,
        authUserId: 9401,
        responseNotes: 'Uploaded latest bank statement and electricity bill as requested.',
      },
      db
    );

    assert.strictEqual(responded.status, 'RESUBMITTED');
    assert.strictEqual(
      responded.informationProvidedResponse,
      'Uploaded latest bank statement and electricity bill as requested.'
    );
  });

  await test('5.5 Maker 9405 recommends approval for next stage -> UNDER_OPERATIONS_REVIEW', async () => {
    const recommended = await BorrowerLoanRequestService.submitMakerRecommendation(
      {
        loanRequestId: draftId,
        makerUserId: 9405,
        makerRole: 'OPERATIONS_MAKER',
        recommendation: 'APPROVE_RECOMMENDATION',
        notes: 'Borrower response satisfactory. Verified documents confirm debt consolidation purpose.',
      },
      db
    );

    assert.strictEqual(recommended.makerRecommendation, 'APPROVE_RECOMMENDATION');
    assert.strictEqual(recommended.status, 'UNDER_OPERATIONS_REVIEW');
  });

  await test('5.6 Segregation of Duties: Maker 9405 cannot act as Checker on same request', async () => {
    try {
      await BorrowerLoanRequestService.submitCheckerDecision(
        {
          loanRequestId: draftId,
          checkerUserId: 9405, // Same as Maker!
          checkerRole: 'OPERATIONS_CHECKER',
          decision: 'APPROVE_FOR_NEXT_STAGE',
          notes: 'Self-checker attempt',
          decisionReason: 'Self-approval attempt',
        },
        db
      );
      assert.fail('Checker cannot be the same user as Maker');
    } catch (err: any) {
      assert.ok(
        err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION'),
        'Must enforce SEGREGATION_OF_DUTIES_VIOLATION'
      );
    }
  });

  await test('5.7 Independent Checker 9406 finalizes approval -> APPROVED_FOR_NEXT_STAGE', async () => {
    const approved = await BorrowerLoanRequestService.submitCheckerDecision(
      {
        loanRequestId: draftId,
        checkerUserId: 9406, // Distinct checker
        checkerRole: 'OPERATIONS_CHECKER',
        decision: 'APPROVE_FOR_NEXT_STAGE',
        notes: 'Independent check completed. Financial affordability and identity checks confirmed.',
        decisionReason: 'Application meets all Phase 20 eligibility and Model A criteria.',
        incomeExceptionReason: 'Test: income not checked by staff; approved as a recorded exception.',
      },
      db
    );

    assert.strictEqual(approved.status, 'APPROVED_FOR_NEXT_STAGE');
    assert.strictEqual(approved.checkerDecision, 'APPROVE_FOR_NEXT_STAGE');
    assert.strictEqual(approved.checkerUserId, 9406);
    assert.ok(approved.checkerDecidedAt);
  });

  await test('5.8 Overwrite Protection: Finalized APPROVED_FOR_NEXT_STAGE decision cannot be overwritten', async () => {
    try {
      await BorrowerLoanRequestService.submitCheckerDecision(
        {
          loanRequestId: draftId,
          checkerUserId: 9407,
          checkerRole: 'ADMIN',
          decision: 'REJECT',
          notes: 'Attempted overwrite of finalized approval',
          decisionReason: 'Attempted overwrite',
        },
        db
      );
      assert.fail('Must prevent decision overwrite');
    } catch (err: any) {
      assert.ok(err.message.includes('ALREADY_DECIDED'), 'Must throw ALREADY_DECIDED error');
    }
  });

  // ---------------------------------------------------------------------------
  // 6. REVIEWER NOTES REDACTION & AUDIT TIMELINE
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Reviewer Notes Redaction & Audit Timeline Tests ---');

  await test('6.1 Borrower caller receives loan request with internal Maker/Checker notes REDACTED', async () => {
    const borrowerCopy = await BorrowerLoanRequestService.getLoanRequestById(draftId, 9401, false, db);
    assert.ok(borrowerCopy);
    assert.strictEqual(borrowerCopy?.makerNotes, null, 'Maker internal notes must be redacted for borrower');
    assert.strictEqual(borrowerCopy?.checkerNotes, null, 'Checker internal notes must be redacted for borrower');
    assert.strictEqual(
      borrowerCopy?.decisionReason,
      'Application meets all Phase 20 eligibility and Model A criteria.',
      'Public decisionReason must remain visible'
    );
  });

  await test('6.2 Operations caller receives un-redacted Maker/Checker notes', async () => {
    const opsCopy = await BorrowerLoanRequestService.getLoanRequestById(draftId, 9405, true, db);
    assert.ok(opsCopy);
    assert.ok(opsCopy?.makerNotes?.includes('Borrower response satisfactory'), 'Ops receives makerNotes');
    assert.ok(opsCopy?.checkerNotes?.includes('Independent check completed'), 'Ops receives checkerNotes');
  });

  await test('6.3 Lifecycle Audit Events: Borrower only receives non-internal events', async () => {
    const borrowerEvents = await BorrowerLoanRequestService.getLifecycleEvents(draftId, 9401, false, db);
    assert.ok(borrowerEvents.length >= 2, 'Borrower should receive public events (CREATED, SUBMITTED)');
    const hasInternal = borrowerEvents.some((e) => e.isInternalNotes);
    assert.strictEqual(hasInternal, false, 'Borrower must not receive internal notes in audit trail');

    const opsEvents = await BorrowerLoanRequestService.getLifecycleEvents(draftId, 9405, true, db);
    assert.ok(opsEvents.length > borrowerEvents.length, 'Ops receives all events including internal notes');
  });

  // ---------------------------------------------------------------------------
  // 7. RETURN & WITHDRAWAL LIFECYCLE BRANCHES
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Return & Withdrawal Lifecycle Branch Tests ---');

  await test('7.1 Return for Correction & Resubmission flow', async () => {
    // Create new draft for return flow
    const req2 = await BorrowerLoanRequestService.createDraft(
      {
        authUserId: 9401,
        requestedAmountPaise: 40000000n, // ₹4 Lakhs
        requestedTenureMonths: 12,
        loanPurpose: 'HOME_IMPROVEMENT',
      },
      db
    );

    await BorrowerLoanRequestService.submitRequest(
      {
        loanRequestId: req2.id,
        authUserId: 9401,
        consentAccepted: true,
        ...acceptedDeclarations(),
      },
      db
    );

    // Maker returns to borrower
    const returned = await BorrowerLoanRequestService.submitMakerRecommendation(
      {
        loanRequestId: req2.id,
        makerUserId: 9405,
        makerRole: 'OPERATIONS_MAKER',
        recommendation: 'RETURN_TO_BORROWER',
        notes: 'Tenure too short for requested amount; consider 24 months.',
        returnReason: 'Please increase tenure to 24 months to lower monthly debt obligations.',
      },
      db
    );
    assert.strictEqual(returned.status, 'RETURNED_TO_BORROWER');

    // Borrower resubmits with 24 months
    const resubmitted = await BorrowerLoanRequestService.resubmitReturnedRequest(
      {
        loanRequestId: req2.id,
        authUserId: 9401,
        requestedTenureMonths: 24,
        correctionExplanation: 'Adjusted tenure to 24 months as advised by underwriter.',
      },
      db
    );
    assert.strictEqual(resubmitted.status, 'RESUBMITTED');
    assert.strictEqual(resubmitted.requestedTenureMonths, 24);
  });

  await test('7.2 Voluntary Borrower Withdrawal flow', async () => {
    const req3 = await BorrowerLoanRequestService.createDraft(
      {
        authUserId: 9401,
        requestedAmountPaise: 10000000n,
        requestedTenureMonths: 6,
        loanPurpose: 'PERSONAL_USE',
      },
      db
    );

    const withdrawn = await BorrowerLoanRequestService.withdrawRequest(
      req3.id,
      9401,
      'No longer required.',
      db
    );
    assert.strictEqual(withdrawn.status, 'WITHDRAWN');

    // Cannot withdraw twice
    try {
      await BorrowerLoanRequestService.withdrawRequest(req3.id, 9401, 'Repeat withdraw', db);
      assert.fail('Should reject withdrawal on terminal status');
    } catch (err: any) {
      assert.ok(err.message.includes('terminal state'));
    }
  });

  // ---------------------------------------------------------------------------
  // 8. FINANCIAL ISOLATION INVARIANTS (PHASE 20 STRICT BOUNDARY)
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Financial Isolation Invariant Tests ---');

  await test('8.1 Invariant: Underwriting & Loan Request Lifecycle created ZERO loans in loans table', async () => {
    const loansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    assert.strictEqual(
      Number(loansRes.rows[0].cnt),
      initLoans,
      'Loans count must remain unchanged (zero new loans)'
    );
  });

  await test('8.2 Invariant: Zero escrow balance instructions or account allocations created', async () => {
    const escrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    assert.strictEqual(
      Number(escrowRes.rows[0].cnt),
      initEscrow,
      'Escrow accounts count must remain unchanged'
    );
  });

  await test('8.3 Invariant: Zero double-entry journal entries created in financial ledger', async () => {
    const journalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    assert.strictEqual(
      Number(journalRes.rows[0].cnt),
      initJournals,
      'Journal entries count must remain unchanged'
    );
  });

  console.log(`\n=============================================================================`);
  console.log(`Phase 20 Borrower Loan Request Tests Complete: ${passed} passed, ${failed} failed`);
  console.log(`=============================================================================\n`);

  return { passed, failed, errors };
}

// Direct execution support
if (require.main === module || process.argv[1]?.endsWith('borrower-loan-request-lifecycle.test.ts')) {
  runPhase20BorrowerLoanRequestTests()
    .then(({ failed, errors }) => {
      if (failed > 0) {
        console.error(`Tests failed with ${failed} errors:`, errors);
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal error during test run:', err);
      process.exit(1);
    });
}
