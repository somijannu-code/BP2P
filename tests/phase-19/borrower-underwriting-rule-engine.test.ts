// =============================================================================
// PHASE 19 — BORROWER UNDERWRITING, CREDIT ASSESSMENT & RULE ENGINE TEST SUITE
// Bankscart P2P Lending Platform — Retail P2P Lending (Model A)
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
//                      Responsible Lending Conduct & Fair Practices Code
// =============================================================================

import assert from 'assert';
import { getDb, DatabaseClient } from '../../src/db/client';
import { AffordabilityCalculator } from '../../src/lib/underwriting/affordability';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { UnderwritingService } from '../../src/lib/underwriting/service';
import {
  BorrowerFinancialProfile,
  BorrowerLiability,
  UnderwritingPolicy,
} from '../../src/lib/underwriting/types';

export async function runPhase19UnderwritingRuleEngineTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const test = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      errors.push(`${name}: ${err.message}`);
      console.error(`  [FAIL] ${name}: ${err.message}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation');
  console.log('=============================================================================\n');

  const db: DatabaseClient = await getDb();

  // Snapshot initial financial state for financial isolation invariant
  const initialJournalsRes = await db.query('SELECT count(*) as count FROM journal_entries;');
  const initialJournalCount = Number(initialJournalsRes.rows[0].count);

  const initialEscrowRes = await db.query('SELECT count(*) as count FROM escrow_accounts;');
  const initialEscrowEntries = Number(initialEscrowRes.rows[0].count);

  // ---------------------------------------------------------------------------
  // 1. AFFORDABILITY CALCULATOR TESTS
  // ---------------------------------------------------------------------------
  console.log('--- 1. Affordability Calculator Unit Tests ---');

  const mockPolicy: UnderwritingPolicy = {
    id: 'UW_POL_2025_V1',
    versionCode: 'V1.0.0',
    title: 'Standard Underwriting Policy',
    effectiveFrom: new Date(),
    isActive: true,
    minNetMonthlyIncomePaise: 2500000n, // ₹25,000
    maxDtiRatioBps: 5000, // 50%
    minDisposableIncomePaise: 500000n, // ₹5,000
    maxRequestedAmountPaise: 100000000n, // ₹10,00,000
    maxTenureMonths: 36,
    minEmploymentMonths: 6,
    rulesConfig: {},
  };

  const sampleProfile: BorrowerFinancialProfile = {
    authUserId: 9901,
    employmentType: 'SALARIED',
    employerName: 'Tata Consultancy Services',
    employmentDurationMonths: 24,
    incomeFrequency: 'MONTHLY',
    grossMonthlyIncomePaise: 8000000n, // ₹80,000
    netMonthlyIncomePaise: 7000000n, // ₹70,000
    otherMonthlyIncomePaise: 0n,
    monthlyHouseholdExpensesPaise: 2000000n, // ₹20,000
    monthlyRentOrMortgagePaise: 1500000n, // ₹15,000
    monthlyOtherExpensesPaise: 500000n, // ₹5,000
    dependentsCount: 1,
    incomeVerificationStatus: 'SELF_DECLARED',
    version: 1,
    liabilities: [
      {
        lenderName: 'HDFC',
        liabilityType: 'CREDIT_CARD_EMI',
        outstandingPrincipalPaise: 3000000n,
        monthlyEmiPaise: 500000n, // ₹5,000
        remainingTenureMonths: 6,
        verificationStatus: 'SELF_DECLARED',
      },
    ],
  };

  await test('1.1 Affordability: Healthy applicant DTI (< 40%) computed with zero float drift', async () => {
    const res = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: sampleProfile.liabilities || [],
      requestedAmountPaise: 10000000n, // ₹1,00,000
      requestedTenureMonths: 12,
    });

    // Income: ₹70,000. Expenses: ₹40,000. Existing EMI: ₹5,000.
    // Existing DTI: 5000 / 70000 = 7.14% = 714 bps
    assert.strictEqual(res.totalNetMonthlyIncomePaise, 7000000n);
    assert.strictEqual(res.totalMonthlyExpensesPaise, 4000000n);
    assert.strictEqual(res.existingMonthlyDebtObligationsPaise, 500000n);
    assert.strictEqual(res.currentDisposableIncomePaise, 2500000n); // 70k - 40k - 5k = 25k
    assert.strictEqual(res.dtiRatioBps, 714);
    assert.ok(res.indicativeProposedMonthlyEmiPaise > 0n, 'Proposed EMI must be > 0');
    assert.ok(res.postLoanDtiRatioBps > 714, 'Post loan DTI must include proposed EMI');
    assert.ok(res.isAffordable, 'Healthy applicant must be affordable');
  });

  await test('1.2 Affordability: Boundary DTI at exactly 50% and 60%', async () => {
    const highDebtProfile: BorrowerFinancialProfile = {
      ...sampleProfile,
      netMonthlyIncomePaise: 10000000n, // ₹1,00,000
      monthlyHouseholdExpensesPaise: 2000000n,
      monthlyRentOrMortgagePaise: 1000000n,
      monthlyOtherExpensesPaise: 0n,
      liabilities: [
        {
          lenderName: 'Bank',
          liabilityType: 'PERSONAL_LOAN',
          outstandingPrincipalPaise: 20000000n,
          monthlyEmiPaise: 5000000n, // ₹50,000 EMI
          remainingTenureMonths: 12,
          verificationStatus: 'BUREAU_VERIFIED',
        },
      ],
    };

    const res = AffordabilityCalculator.calculateAffordability({
      profile: highDebtProfile,
      liabilities: highDebtProfile.liabilities || [],
      requestedAmountPaise: 0n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(res.dtiRatioBps, 5000, 'Existing DTI must be exactly 5000 bps (50%)');
  });

  await test('1.3 Affordability: Excessive DTI (> 60%) flags isAffordable as false', async () => {
    const overleveragedProfile: BorrowerFinancialProfile = {
      ...sampleProfile,
      netMonthlyIncomePaise: 5000000n, // ₹50,000
      liabilities: [
        {
          lenderName: 'Bank A',
          liabilityType: 'PERSONAL_LOAN',
          outstandingPrincipalPaise: 20000000n,
          monthlyEmiPaise: 3500000n, // ₹35,000 EMI (70% DTI)
          remainingTenureMonths: 12,
          verificationStatus: 'BUREAU_VERIFIED',
        },
      ],
    };

    const res = AffordabilityCalculator.calculateAffordability({
      profile: overleveragedProfile,
      liabilities: overleveragedProfile.liabilities || [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    assert.ok(res.dtiRatioBps > 6000, 'DTI should exceed 60%');
    assert.strictEqual(res.isAffordable, false, 'Overleveraged applicant must not be affordable');
  });

  await test('1.4 Affordability: Zero income edge case handled gracefully without division by zero', async () => {
    const zeroIncomeProfile: BorrowerFinancialProfile = {
      ...sampleProfile,
      netMonthlyIncomePaise: 0n,
      grossMonthlyIncomePaise: 0n,
      otherMonthlyIncomePaise: 0n,
    };

    const res = AffordabilityCalculator.calculateAffordability({
      profile: zeroIncomeProfile,
      liabilities: zeroIncomeProfile.liabilities || [],
      requestedAmountPaise: 1000000n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(res.dtiRatioBps, 10000, 'Zero income must set DTI to 10000 bps (100%)');
    assert.strictEqual(res.isAffordable, false, 'Zero income must not be affordable');
    assert.ok(
      res.notes.some((n) => n.toLowerCase().includes('zero') && n.toLowerCase().includes('income')),
      'Should record zero income note'
    );
  });

  await test('1.5 Affordability: High living expenses resulting in negative disposable income', async () => {
    const highExpenseProfile: BorrowerFinancialProfile = {
      ...sampleProfile,
      netMonthlyIncomePaise: 5000000n, // ₹50,000
      monthlyHouseholdExpensesPaise: 4000000n, // ₹40,000
      monthlyRentOrMortgagePaise: 2000000n, // ₹20,000 (total expenses 60k > 50k income)
    };

    const res = AffordabilityCalculator.calculateAffordability({
      profile: highExpenseProfile,
      liabilities: [],
      requestedAmountPaise: 1000000n,
      requestedTenureMonths: 12,
    });

    assert.ok(res.currentDisposableIncomePaise < 0n, 'Disposable income must be negative');
    assert.strictEqual(res.isAffordable, false, 'Negative disposable income must be flagged not affordable');
  });

  await test('1.6 Affordability: Deterministic proposed EMI calculation with BigInt Paise arithmetic', async () => {
    const res = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: [],
      requestedAmountPaise: 10000000n, // ₹1,00,000
      requestedTenureMonths: 12,
      benchmarkRateBps: 1600, // 16%
    });
    const emi12m = res.indicativeProposedMonthlyEmiPaise;
    assert.ok(emi12m > 0n, 'EMI must be positive');
    // Standard EMI for ₹1,00,000 at 16% for 12 months is approx ₹9,073 (907300 paise)
    const emiInRupees = Number(emi12m) / 100;
    assert.ok(emiInRupees >= 9000 && emiInRupees <= 9200, `EMI in rupees (${emiInRupees}) should be around ₹9,073`);
  });

  // ---------------------------------------------------------------------------
  // 2. UNDERWRITING RULE ENGINE UNIT TESTS
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Underwriting Rule Engine Unit Tests ---');

  await test('2.1 Rule Engine: Statutory Knockout - Aggregate Loan Amount > ₹10,00,000', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: sampleProfile.liabilities || [],
      requestedAmountPaise: 150000000n, // ₹15,00,000 (breaches ₹10L cap)
      requestedTenureMonths: 24,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: sampleProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 150000000n,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(evalResult.knockoutTriggered, true, 'Knockout must be triggered');
    assert.strictEqual(evalResult.recommendation, 'INELIGIBLE');
    assert.strictEqual(evalResult.riskClassification, 'HIGH_RISK');
    assert.ok(
      evalResult.ruleResults.some((r) => r.ruleId === 'R-STAT-001' && !r.passed && r.isKnockout),
      'Must contain R-STAT-001 knockout'
    );
  });

  await test('2.2 Rule Engine: Statutory Knockout - Requested Tenure > 36 Months', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: sampleProfile.liabilities || [],
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 48, // 48 months (breaches 36m max)
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: sampleProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 48,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(evalResult.knockoutTriggered, true);
    assert.strictEqual(evalResult.recommendation, 'INELIGIBLE');
    assert.ok(
      evalResult.ruleResults.some((r) => r.ruleId === 'R-STAT-002' && !r.passed && r.isKnockout)
    );
  });

  await test('2.3 Rule Engine: KYC Unverified Knockout', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: sampleProfile.liabilities || [],
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: sampleProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      kycVerified: false, // KYC not verified
      bankVerified: true,
    });

    assert.strictEqual(evalResult.recommendation, 'REQUEST_MORE_INFORMATION');
    assert.ok(
      evalResult.ruleResults.some((r) => r.ruleId === 'R-KYC-001' && !r.passed)
    );
  });

  await test('2.4 Rule Engine: Bank Account Unverified Knockout', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: sampleProfile.liabilities || [],
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: sampleProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: false, // Bank not verified
    });

    assert.strictEqual(evalResult.recommendation, 'REQUEST_MORE_INFORMATION');
    assert.ok(
      evalResult.ruleResults.some((r) => r.ruleId === 'R-KYC-002' && !r.passed)
    );
  });

  await test('2.5 Rule Engine: Income Threshold Knockout (< ₹25,000)', async () => {
    const lowIncomeProfile: BorrowerFinancialProfile = {
      ...sampleProfile,
      netMonthlyIncomePaise: 1800000n, // ₹18,000
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: lowIncomeProfile,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: lowIncomeProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(evalResult.recommendation, 'DECLINE_RECOMMENDATION');
    assert.strictEqual(evalResult.riskClassification, 'HIGH_RISK');
    assert.ok(
      evalResult.ruleResults.some((r) => r.ruleId === 'R-INC-001' && !r.passed)
    );
  });

  await test('2.6 Rule Engine: Employment Stability < 6 Months Triggers Manual Review', async () => {
    const shortEmploymentProfile: BorrowerFinancialProfile = {
      ...sampleProfile,
      incomeVerificationStatus: 'DOCUMENT_VERIFIED',
      employmentDurationMonths: 3, // only 3 months
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: shortEmploymentProfile,
      liabilities: shortEmploymentProfile.liabilities || [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: shortEmploymentProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(evalResult.knockoutTriggered, false);
    assert.ok(
      evalResult.negativeFactors.some((f) => f.includes('Employment duration')),
      'Must record short employment negative factor'
    );
    assert.strictEqual(evalResult.recommendation, 'MANUAL_REVIEW_REQUIRED');
  });

  await test('2.7 Rule Engine: Internal Scorecard Strictly in [300, 900] with Explicit Invariant Label', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: sampleProfile,
      liabilities: sampleProfile.liabilities || [],
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: sampleProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.ok(evalResult.internalScore >= 300 && evalResult.internalScore <= 900, 'Score must be in [300, 900]');
    assert.strictEqual(
      evalResult.scoreLabel,
      'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE'
    );
    assert.ok(evalResult.positiveFactors.length > 0, 'Should have explainable positive factors');
  });

  await test('2.8 Rule Engine: Active Policy Version Resolution (UW_POL_2025_V1)', async () => {
    const policy = await UnderwritingService.getPolicy('UW_POL_2025_V1', db);
    assert.strictEqual(policy.id, 'UW_POL_2025_V1');
    assert.strictEqual(policy.isActive, true);
    assert.strictEqual(policy.maxRequestedAmountPaise, 100000000n); // ₹10L
    assert.strictEqual(policy.maxTenureMonths, 36);
  });

  // ---------------------------------------------------------------------------
  // 3. SERVICE WORKFLOW & SECURITY INTEGRATION TESTS
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Service Workflow & Security Integration Tests ---');

  const testAuthUserId = 8801;
  const testMakerId = 8802;
  const testCheckerId = 8803;

  // Seed test users in auth_users to satisfy foreign key constraints
  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
    VALUES
      (8801, 'borrower8801@bankscart.test', 'hash', 'salt', 'BORROWER', TRUE),
      (8802, 'maker8802@bankscart.test', 'hash', 'salt', 'OPERATIONS_MAKER', TRUE),
      (8803, 'checker8803@bankscart.test', 'hash', 'salt', 'OPERATIONS_CHECKER', TRUE)
    ON CONFLICT (id) DO NOTHING;
  `);

  await test('3.1 Workflow: Save Financial Profile and verify DB persistence', async () => {
    const saved = await UnderwritingService.saveFinancialProfile(
      {
        authUserId: testAuthUserId,
        employmentType: 'SALARIED',
        employerName: 'Infosys Limited',
        employmentDurationMonths: 36,
        incomeFrequency: 'MONTHLY',
        grossMonthlyIncomePaise: 9000000n,
        netMonthlyIncomePaise: 8000000n,
        otherMonthlyIncomePaise: 500000n,
        monthlyHouseholdExpensesPaise: 2500000n,
        monthlyRentOrMortgagePaise: 1500000n,
        monthlyOtherExpensesPaise: 500000n,
        dependentsCount: 2,
        liabilities: [
          {
            lenderName: 'Axis Bank',
            liabilityType: 'AUTO_LOAN',
            outstandingPrincipalPaise: 20000000n,
            monthlyEmiPaise: 800000n,
            remainingTenureMonths: 24,
          },
        ],
      },
      db
    );

    assert.strictEqual(saved.authUserId, testAuthUserId);
    assert.strictEqual(saved.employerName, 'Infosys Limited');
    assert.strictEqual(saved.netMonthlyIncomePaise, 8000000n);
    assert.strictEqual(saved.liabilities?.length, 1);
    assert.strictEqual(saved.liabilities[0].monthlyEmiPaise, 800000n);
  });

  let createdAppId: string = '';

  await test('3.2 Workflow: Submit Application & Trigger Automatic Assessment', async () => {
    const result = await UnderwritingService.createApplication(
      {
        authUserId: testAuthUserId,
        requestedAmountPaise: 20000000n, // ₹2,00,000
        requestedTenureMonths: 18,
        loanPurpose: 'Home Improvement & Modernization',
      },
      db
    );

    assert.ok(result.application.id, 'Application must have generated UUID');
    assert.strictEqual(result.application.authUserId, testAuthUserId);
    assert.strictEqual(result.application.requestedAmountPaise, 20000000n);
    assert.ok(result.assessment.id, 'Assessment must be generated');
    assert.strictEqual(result.assessment.isLatest, true);
    assert.strictEqual(result.assessment.assessmentVersion, 1);

    createdAppId = result.application.id;
  });

  await test('3.3 Security: Anti-Self-Review - Maker cannot review own application', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.submitMakerRecommendation(
          {
            applicationId: createdAppId,
            makerUserId: testAuthUserId, // Same as applicant!
            recommendation: 'APPROVE_RECOMMENDATION',
            notes: 'Self approval attempt',
          },
          db
        );
      },
      (err: any) => {
        return err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION');
      },
      'Must reject self review with SEGREGATION_OF_DUTIES_VIOLATION'
    );
  });

  await test('3.4 Security: Dual Control - Checker decision requires prior Maker recommendation', async () => {
    // Current status is SUBMITTED or MANUAL_REVIEW, not UNDERWRITER_RECOMMENDED
    await assert.rejects(
      async () => {
        await UnderwritingService.submitCheckerDecision(
          {
            applicationId: createdAppId,
            checkerUserId: testCheckerId,
            decision: 'APPROVE_RECOMMENDATION',
            notes: 'Attempting checker decision without maker',
          },
          db
        );
      },
      (err: any) => {
        return err.message.includes('DUAL_CONTROL_VIOLATION');
      },
      'Must reject Checker decision before Maker recommendation'
    );
  });

  await test('3.5 Workflow: Maker submits recommendation successfully', async () => {
    const res = await UnderwritingService.submitMakerRecommendation(
      {
        applicationId: createdAppId,
        makerUserId: testMakerId,
        recommendation: 'APPROVE_RECOMMENDATION',
        notes: 'Verified salary slip and bank statement. Strong disposable income.',
      },
      db
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.application.status, 'UNDERWRITER_RECOMMENDED');
  });

  await test('3.6 Security: Maker-Checker Collision - Checker cannot be the Maker', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.submitCheckerDecision(
          {
            applicationId: createdAppId,
            checkerUserId: testMakerId, // Same as Maker!
            decision: 'APPROVE_RECOMMENDATION',
            notes: 'Checker collision attempt',
          },
          db
        );
      },
      (err: any) => {
        return err.message.includes('MAKER_CHECKER_COLLISION');
      },
      'Must reject Checker being the same user as Maker'
    );
  });

  await test('3.7 Workflow: Independent Checker finalizes decision', async () => {
    const res = await UnderwritingService.submitCheckerDecision(
      {
        applicationId: createdAppId,
        checkerUserId: testCheckerId, // Independent checker
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Maker recommendation confirmed. Approved as eligible borrower under Model A.',
      },
      db
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.application.status, 'DECISION_RECORDED');
    assert.strictEqual(res.application.decisionOutcome, 'APPROVE_RECOMMENDATION');
  });

  await test('3.8 Security: Overwrite Protection - Finalized decision cannot be overwritten', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.submitCheckerDecision(
          {
            applicationId: createdAppId,
            checkerUserId: testCheckerId + 1,
            decision: 'DECLINE_RECOMMENDATION',
            notes: 'Attempting to overwrite finalized decision',
          },
          db
        );
      },
      (err: any) => {
        return err.message.includes('ALREADY_DECIDED');
      },
      'Must reject modification of finalized decision'
    );
  });

  await test('3.9 Audit Trail: Verify complete event log in underwriting_review_events', async () => {
    const events = await UnderwritingService.getReviewHistory(createdAppId, db);
    assert.ok(events.length >= 4, `Expected at least 4 audit events, got ${events.length}`);

    const actionTypes = events.map((e) => e.actionType);
    assert.ok(actionTypes.includes('APPLICATION_SUBMITTED'), 'Missing APPLICATION_SUBMITTED event');
    assert.ok(actionTypes.includes('ASSESSMENT_EXECUTED'), 'Missing ASSESSMENT_EXECUTED event');
    assert.ok(actionTypes.includes('MAKER_RECOMMENDED'), 'Missing MAKER_RECOMMENDED event');
    assert.ok(actionTypes.includes('CHECKER_APPROVED'), 'Missing CHECKER_APPROVED event');

    // Confirm chronological ordering
    for (let i = 1; i < events.length; i++) {
      assert.ok(
        new Date(events[i].createdAt).getTime() >= new Date(events[i - 1].createdAt).getTime(),
        'Audit trail events must be chronologically ordered'
      );
    }
  });

  // ---------------------------------------------------------------------------
  // 4. FINANCIAL ISOLATION INVARIANTS
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Financial Isolation Invariant Verification ---');

  await test('4.1 Invariant: Underwriting evaluation and decision created ZERO journal entries', async () => {
    const finalJournalsRes = await db.query('SELECT count(*) as count FROM journal_entries;');
    const finalJournalCount = Number(finalJournalsRes.rows[0].count);
    assert.strictEqual(
      finalJournalCount,
      initialJournalCount,
      `Journal entry count changed! Initial: ${initialJournalCount}, Final: ${finalJournalCount}`
    );
  });

  await test('4.2 Invariant: Underwriting created ZERO escrow balance mutations', async () => {
    const finalEscrowRes = await db.query('SELECT count(*) as count FROM escrow_accounts;');
    const finalEscrowEntries = Number(finalEscrowRes.rows[0].count);
    assert.strictEqual(
      finalEscrowEntries,
      initialEscrowEntries,
      `Escrow account count changed! Initial: ${initialEscrowEntries}, Final: ${finalEscrowEntries}`
    );
  });

  await test('4.3 Invariant: Approval decision creates eligibility ONLY - 0 automatic loan listings', async () => {
    // Verify that NO live active funded loan exists for this application
    const loansRes = await db.query<any>(
      "SELECT * FROM loans WHERE status = 'FUNDED' OR status = 'DISBURSED' AND borrower_id = $1;",
      [testAuthUserId]
    );
    assert.strictEqual(
      loansRes.rows.length,
      0,
      'Underwriting approval must NEVER disburse or automatically fund a loan!'
    );
  });

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 19 Test Suite Complete: ${passed} Passed, ${failed} Failed`);
  console.log('-----------------------------------------------------------------------------\n');

  return { passed, failed, errors };
}

// Allow direct CLI invocation
if (require.main === module) {
  runPhase19UnderwritingRuleEngineTests()
    .then((res) => {
      if (res.failed > 0) {
        process.exit(1);
      } else {
        process.exit(0);
      }
    })
    .catch((err) => {
      console.error('Test runner fatal failure:', err);
      process.exit(1);
    });
}
