// =============================================================================
// Phase 19.1: Independent Underwriting Integrity, Regulatory Boundary & Fairness Audit
// Bankscart P2P Lending Platform — Operating Model A
// Test Suite: Cross-Platform Aggregate Caps, Regulatory vs Policy Separation,
// Fairness, Maker-Checker Dual Control, Note Redaction & Financial Isolation
// =============================================================================

import assert from 'node:assert';
import { getDb } from '../../src/db/client';
import { AffordabilityCalculator } from '../../src/lib/underwriting/affordability';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { UnderwritingService } from '../../src/lib/underwriting/service';
import {
  BorrowerFinancialProfile,
  BorrowerLiability,
  UnderwritingPolicy,
  RuleEvaluationResult,
} from '../../src/lib/underwriting/types';

async function runTestSuite() {
  console.log('\n=============================================================================');
  console.log(' Phase 19.1: Underwriting Integrity, Regulatory Boundary & Fairness Audit');
  console.log('=============================================================================\n');

  const db = await getDb();
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      if (err.stack) {
        console.error(err.stack.split('\n').slice(1, 4).join('\n'));
      }
      errors.push(`${name}: ${err.message}`);
      failed++;
    }
  }

  const mockPolicy: UnderwritingPolicy = {
    id: 'UW_POL_2025_V1',
    versionCode: 'UW_POL_2025_V1',
    title: 'Model A Standard Retail Underwriting Policy v1.0',
    effectiveFrom: new Date('2025-01-01T00:00:00Z'),
    isActive: true,
    minNetMonthlyIncomePaise: 2500000n, // ₹25,000
    maxDtiRatioBps: 5000, // 50%
    minDisposableIncomePaise: 500000n, // ₹5,000
    maxRequestedAmountPaise: 100000000n, // ₹10,00,000
    maxTenureMonths: 36,
    minEmploymentMonths: 6,
    rulesConfig: {
      maxPostLoanDtiBps: 6000,
      minPostLoanDisposableIncomePaise: 500000,
    },
  };

  const baseHealthyProfile: BorrowerFinancialProfile = {
    authUserId: 7101,
    employmentType: 'SALARIED',
    employerName: 'Tata Consultancy Services',
    employmentDurationMonths: 36,
    occupationCategory: 'IT & Software Engineering',
    incomeFrequency: 'MONTHLY',
    grossMonthlyIncomePaise: 9500000n, // ₹95,000
    netMonthlyIncomePaise: 8000000n, // ₹80,000
    otherMonthlyIncomePaise: 0n,
    monthlyHouseholdExpensesPaise: 2500000n, // ₹25,000
    monthlyRentOrMortgagePaise: 1500000n, // ₹15,000
    monthlyOtherExpensesPaise: 500000n, // ₹5,000
    dependentsCount: 1,
    incomeVerificationStatus: 'DOCUMENT_VERIFIED',
    declaredOtherP2pOutstandingPaise: 0n,
    p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    version: 1,
    liabilities: [
      {
        id: 'liab-1',
        lenderName: 'HDFC Bank',
        liabilityType: 'CREDIT_CARD_EMI',
        outstandingPrincipalPaise: 2500000n,
        monthlyEmiPaise: 500000n, // ₹5,000
        remainingTenureMonths: 5,
        verificationStatus: 'SELF_DECLARED',
      },
    ],
  };

  // ---------------------------------------------------------------------------
  // 1. STATUTORY CROSS-PLATFORM P2P AGGREGATE CAP AUDIT (RBI 2025 Paragraph 27)
  // ---------------------------------------------------------------------------
  console.log('--- 1. Statutory Cross-Platform Borrower Aggregate Cap Audit ---');

  await test('1.1 Cross-Platform Cap: Loan ₹3L + Declared other P2P ₹8L = ₹11L breaches ₹10L cap -> Knockout', async () => {
    const profileWithOtherP2p: BorrowerFinancialProfile = {
      ...baseHealthyProfile,
      declaredOtherP2pOutstandingPaise: 80000000n, // ₹8,00,000 declared on other P2P platforms
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    };

    const requestedAmountPaise = 30000000n; // ₹3,00,000 requested (alone within ₹10L, but aggregate is ₹11L)
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: profileWithOtherP2p,
      liabilities: profileWithOtherP2p.liabilities || [],
      requestedAmountPaise,
      requestedTenureMonths: 24,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: profileWithOtherP2p,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 80000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(evalResult.knockoutTriggered, true, 'Must trigger knockout on aggregate exposure breach');
    assert.strictEqual(evalResult.recommendation, 'INELIGIBLE');
    assert.strictEqual(evalResult.riskClassification, 'HIGH_RISK');
    assert.ok(evalResult.knockoutCodes.includes('KO-STAT-001'), 'Must include KO-STAT-001 knockout code');

    const statRule = evalResult.ruleResults.find((r) => r.ruleId === 'R-STAT-001');
    assert.ok(statRule, 'Must include R-STAT-001 rule result');
    assert.strictEqual(statRule.passed, false);
    assert.strictEqual(statRule.isKnockout, true);
    assert.strictEqual(statRule.isStatutory, true);
    assert.strictEqual(statRule.authority, 'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27');
    assert.strictEqual(statRule.ruleKind, 'STATUTORY_REQUIREMENT');
  });

  await test('1.2 Cross-Platform Cap: Loan ₹3L + Declared other P2P ₹5L = ₹8L <= ₹10L -> R-STAT-001 Passes', async () => {
    const profileWithCompliantP2p: BorrowerFinancialProfile = {
      ...baseHealthyProfile,
      declaredOtherP2pOutstandingPaise: 50000000n, // ₹5,00,000
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    };

    const requestedAmountPaise = 30000000n; // ₹3,00,000 requested -> Total ₹8,00,000
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: profileWithCompliantP2p,
      liabilities: profileWithCompliantP2p.liabilities || [],
      requestedAmountPaise,
      requestedTenureMonths: 24,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: profileWithCompliantP2p,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 50000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    const statRule = evalResult.ruleResults.find((r) => r.ruleId === 'R-STAT-001');
    assert.ok(statRule);
    assert.strictEqual(statRule.passed, true, 'R-STAT-001 must pass when aggregate <= ₹10,00,000');
    assert.strictEqual(evalResult.totalProjectedP2pExposurePaise, 80000000n);
  });

  await test('1.3 Cross-Platform Declaration: PENDING_DECLARATION triggers REQUEST_MORE_INFORMATION', async () => {
    const uncertifiedProfile: BorrowerFinancialProfile = {
      ...baseHealthyProfile,
      p2pBorrowingDeclarationStatus: 'PENDING_DECLARATION',
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: uncertifiedProfile,
      liabilities: uncertifiedProfile.liabilities || [],
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 18,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: uncertifiedProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 18,
      kycVerified: true,
      bankVerified: true,
      p2pBorrowingDeclarationStatus: 'PENDING_DECLARATION',
    });

    const declRule = evalResult.ruleResults.find((r) => r.ruleId === 'R-STAT-001-DECL');
    assert.ok(declRule, 'Must evaluate R-STAT-001-DECL rule');
    assert.strictEqual(declRule.passed, false, 'Uncertified declaration must fail R-STAT-001-DECL');
    assert.strictEqual(declRule.isStatutory, true);
    assert.strictEqual(evalResult.recommendation, 'REQUEST_MORE_INFORMATION');
    assert.ok(
      evalResult.missingInformation.some((m) => m.includes('cross-platform P2P borrowing')),
      'Must record missing statutory declaration'
    );
  });

  // ---------------------------------------------------------------------------
  // 2. REGULATORY RULES VS. INTERNAL POLICY DISTINCTION AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Regulatory Mandates vs Internal Credit Policy Audit ---');

  await test('2.1 Regulatory Rule Metadata: Disclose isStatutory, authority, and ruleKind', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseHealthyProfile,
      liabilities: baseHealthyProfile.liabilities || [],
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 18,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: baseHealthyProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 18,
      kycVerified: true,
      bankVerified: true,
    });

    // Verify all statutory rules carry statutory tags
    const statutoryRules = evalResult.ruleResults.filter((r) => r.isStatutory);
    assert.ok(statutoryRules.length >= 3, 'Must have at least 3 statutory rules (cap, declaration, tenure, kyc)');
    for (const r of statutoryRules) {
      assert.strictEqual(r.ruleKind, 'STATUTORY_REQUIREMENT', `Rule ${r.ruleId} must have STATUTORY_REQUIREMENT ruleKind`);
      assert.ok(r.authority.includes('RBI'), `Statutory rule ${r.ruleId} must cite RBI authority`);
      assert.strictEqual(r.policyVersion, mockPolicy.versionCode);
    }

    // Verify internal policy rules carry internal tags
    const internalRules = evalResult.ruleResults.filter((r) => !r.isStatutory);
    assert.ok(internalRules.length >= 4, 'Must have internal credit and affordability rules');
    for (const r of internalRules) {
      assert.strictEqual(r.ruleKind, 'INTERNAL_CREDIT_POLICY', `Rule ${r.ruleId} must have INTERNAL_CREDIT_POLICY ruleKind`);
      assert.ok(r.authority.includes('Bankscart'), `Internal rule ${r.ruleId} must cite Bankscart authority`);
    }
  });

  // ---------------------------------------------------------------------------
  // 3. AFFORDABILITY CALCULATION HARDENING AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Affordability Calculation Hardening Audit ---');

  await test('3.1 Affordability: Negative income and negative living expense clamping', async () => {
    const negativeDataProfile: BorrowerFinancialProfile = {
      ...baseHealthyProfile,
      netMonthlyIncomePaise: -5000000n, // Negative income
      monthlyHouseholdExpensesPaise: -2000000n, // Negative expense
    };

    const res = AffordabilityCalculator.calculateAffordability({
      profile: negativeDataProfile,
      liabilities: [],
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(res.totalNetMonthlyIncomePaise, 0n, 'Negative income must clamp to 0n');
    assert.strictEqual(res.totalMonthlyExpensesPaise, 2000000n, 'Living expenses must be non-negative (rent 15k + other 5k)');
    assert.strictEqual(res.isAffordable, false, 'Zero/negative income applicant must never be affordable');
  });

  await test('3.2 Affordability: Zero interest benchmark rate handled cleanly (EMI = Principal / tenure)', async () => {
    const res = AffordabilityCalculator.calculateAffordability({
      profile: baseHealthyProfile,
      liabilities: [],
      requestedAmountPaise: 12000000n, // ₹1,20,000
      requestedTenureMonths: 12,
      benchmarkRateBps: 0, // 0.00% p.a.
    });

    // ₹1,20,000 / 12 = ₹10,000/mo (1,000,000 paise)
    assert.strictEqual(
      res.indicativeProposedMonthlyEmiPaise,
      1000000n,
      'At 0% interest rate, EMI must equal principal / tenure'
    );
  });

  await test('3.3 Affordability: Duplicate liability IDs deduplicated in calculation', async () => {
    const duplicateLiabilities: BorrowerLiability[] = [
      {
        id: 'dup-1',
        lenderName: 'HDFC',
        liabilityType: 'PERSONAL_LOAN',
        outstandingPrincipalPaise: 10000000n,
        monthlyEmiPaise: 500000n, // ₹5,000
        remainingTenureMonths: 12,
        verificationStatus: 'SELF_DECLARED',
      },
      {
        id: 'dup-1', // Same ID submitted twice
        lenderName: 'HDFC',
        liabilityType: 'PERSONAL_LOAN',
        outstandingPrincipalPaise: 10000000n,
        monthlyEmiPaise: 500000n, // ₹5,000
        remainingTenureMonths: 12,
        verificationStatus: 'SELF_DECLARED',
      },
    ];

    const res = AffordabilityCalculator.calculateAffordability({
      profile: baseHealthyProfile,
      liabilities: duplicateLiabilities,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(
      res.existingMonthlyDebtObligationsPaise,
      500000n,
      'Duplicate liability IDs must be deduplicated to prevent double-counting obligations'
    );
  });

  // ---------------------------------------------------------------------------
  // 4. SCORECARD FAIRNESS & MISSING DATA INVARIANTS AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Scorecard Fairness & Missing Data Invariants Audit ---');

  await test('4.1 Fairness: Missing income details yields INSUFFICIENT_DATA rather than adverse score', async () => {
    const missingIncomeProfile: BorrowerFinancialProfile = {
      ...baseHealthyProfile,
      netMonthlyIncomePaise: 0n, // Incomplete income declaration
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: missingIncomeProfile,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: missingIncomeProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(evalResult.riskClassification, 'INSUFFICIENT_DATA');
    assert.strictEqual(evalResult.recommendation, 'ASSESSMENT_INCOMPLETE');
    assert.ok(
      evalResult.missingInformation.some((m) => m.includes('expenditure') || m.includes('Income')),
      'Must record missing information requirement'
    );
  });

  await test('4.2 Fairness: Self-employed & freelance vintage evaluated without salaried bias', async () => {
    const selfEmployedProfile: BorrowerFinancialProfile = {
      ...baseHealthyProfile,
      employmentType: 'SELF_EMPLOYED',
      employerName: 'Freelance Design Practice',
      employmentDurationMonths: 36,
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: selfEmployedProfile,
      liabilities: selfEmployedProfile.liabilities || [],
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 18,
    });

    const evalResult = UnderwritingRuleEngine.evaluate({
      profile: selfEmployedProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 18,
      kycVerified: true,
      bankVerified: true,
    });

    const empRule = evalResult.ruleResults.find((r) => r.ruleId === 'R-EMP-001');
    assert.ok(empRule);
    assert.strictEqual(empRule.passed, true);
    assert.ok(
      empRule.name.includes('Enterprise') || empRule.description.includes('business / professional vintage'),
      'Must use non-salaried professional vintage wording for self-employed applicants'
    );
  });

  await test('4.3 Fairness: Zero protected demographic attributes in scorecard input schema', async () => {
    // Audit the BorrowerFinancialProfile and EvaluationInput contracts
    const forbiddenDemographics = ['gender', 'sex', 'caste', 'religion', 'race', 'maritalStatus', 'pinCode'];
    const profileKeys = Object.keys(baseHealthyProfile);

    for (const forbidden of forbiddenDemographics) {
      assert.strictEqual(
        profileKeys.includes(forbidden),
        false,
        `Scorecard must not contain protected demographic attribute '${forbidden}'`
      );
    }
  });

  // ---------------------------------------------------------------------------
  // 5. MAKER-CHECKER DUAL CONTROL & ANTI-SELF-REVIEW AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Maker-Checker Dual Control & Segregation of Duties Audit ---');

  let testAppId: string;
  const underwriterUserId = 7102;
  const complianceCheckerUserId = 7103;

  await test('5.1 Setup: Create test borrower profile and application in database', async () => {
    // Seed test users in auth_users to satisfy foreign key constraints
    await db.query(`
      INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
      VALUES
        (7101, 'borrower7101@bankscart.test', 'hash', 'salt', 'BORROWER', TRUE),
        (7102, 'maker7102@bankscart.test', 'hash', 'salt', 'OPERATIONS_MAKER', TRUE),
        (7103, 'checker7103@bankscart.test', 'hash', 'salt', 'OPERATIONS_CHECKER', TRUE)
      ON CONFLICT (id) DO NOTHING;
    `);

    await UnderwritingService.saveFinancialProfile(
      {
        authUserId: baseHealthyProfile.authUserId,
        employmentType: baseHealthyProfile.employmentType,
        employerName: baseHealthyProfile.employerName,
        employmentDurationMonths: baseHealthyProfile.employmentDurationMonths,
        grossMonthlyIncomePaise: baseHealthyProfile.grossMonthlyIncomePaise,
        netMonthlyIncomePaise: baseHealthyProfile.netMonthlyIncomePaise,
        monthlyHouseholdExpensesPaise: baseHealthyProfile.monthlyHouseholdExpensesPaise,
        monthlyRentOrMortgagePaise: baseHealthyProfile.monthlyRentOrMortgagePaise,
        monthlyOtherExpensesPaise: baseHealthyProfile.monthlyOtherExpensesPaise,
        dependentsCount: baseHealthyProfile.dependentsCount,
        declaredOtherP2pOutstandingPaise: 0n,
        p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
        p2pBorrowingDeclarationText: 'Statutory cross-platform certification',
      },
      db
    );

    const { application } = await UnderwritingService.createApplication(
      {
        authUserId: baseHealthyProfile.authUserId,
        requestedAmountPaise: 15000000n, // ₹1,50,000
        requestedTenureMonths: 18,
        loanPurpose: 'Audit Verification Loan Request',
      },
      db
    );

    testAppId = application.id;
    assert.ok(testAppId, 'Application must be created with valid ID');
    assert.strictEqual(application.p2pDeclarationStatus, 'CERTIFIED_BY_BORROWER');
  });

  await test('5.2 Anti-Self-Review: Underwriter cannot submit Maker recommendation on own application', async () => {
    // Attempt maker recommendation where makerUserId === applicant.authUserId
    await assert.rejects(
      async () => {
        await UnderwritingService.submitMakerRecommendation(
          {
            applicationId: testAppId,
            makerUserId: baseHealthyProfile.authUserId, // Applicant trying to review self
            recommendation: 'APPROVE_RECOMMENDATION',
            notes: 'Attempting self-review',
          },
          db
        );
      },
      (err: any) => err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION'),
      'Maker cannot review their own application'
    );
  });

  await test('5.3 Anti-Self-Review: Reviewer cannot override their own loan application', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.overrideAssessment(
          {
            applicationId: testAppId,
            authorizedUserId: baseHealthyProfile.authUserId, // Applicant trying to override self
            authorizedRole: 'ADMIN',
            overrideReason: 'Attempting self override with valid text length',
            newRecommendation: 'APPROVE_RECOMMENDATION',
            notes: 'Self override notes',
          },
          db
        );
      },
      (err: any) => err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION'),
      'Underwriter cannot override their own loan application'
    );
  });

  await test('5.4 Dual Control: Checker cannot finalize decision before Maker recommendation', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.submitCheckerDecision(
          {
            applicationId: testAppId,
            checkerUserId: complianceCheckerUserId,
            decision: 'APPROVE_RECOMMENDATION',
            notes: 'Premature checker decision attempt',
          },
          db
        );
      },
      (err: any) => err.message.includes('DUAL_CONTROL_VIOLATION'),
      'Checker decision must fail if Maker recommendation has not been recorded'
    );
  });

  await test('5.5 Maker submits recommendation successfully', async () => {
    const res = await UnderwritingService.submitMakerRecommendation(
      {
        applicationId: testAppId,
        makerUserId: underwriterUserId,
        recommendation: 'APPROVE_RECOMMENDATION',
        notes: 'Maker notes: Verified DTI and verified employment vintage.',
      },
      db
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.application.status, 'UNDERWRITER_RECOMMENDED');
  });

  await test('5.6 Segregation of Duties: Checker cannot be the same user who submitted Maker recommendation', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.submitCheckerDecision(
          {
            applicationId: testAppId,
            checkerUserId: underwriterUserId, // Same as Maker!
            decision: 'APPROVE_RECOMMENDATION',
            notes: 'Same user checker attempt',
          },
          db
        );
      },
      (err: any) => err.message.includes('MAKER_CHECKER_COLLISION'),
      'Checker cannot be the same user as Maker'
    );
  });

  await test('5.7 Checker finalizes decision with dual control', async () => {
    const res = await UnderwritingService.submitCheckerDecision(
      {
        applicationId: testAppId,
        checkerUserId: complianceCheckerUserId,
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Compliance checker confirmed Maker review. Sanctioned eligible borrower.',
      },
      db
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.application.status, 'DECISION_RECORDED');
    assert.strictEqual(res.application.decisionOutcome, 'APPROVE_RECOMMENDATION');
  });

  await test('5.8 Overwrite Protection: Finalized DECISION_RECORDED cannot be overridden without new assessment cycle', async () => {
    await assert.rejects(
      async () => {
        await UnderwritingService.overrideAssessment(
          {
            applicationId: testAppId,
            authorizedUserId: complianceCheckerUserId,
            authorizedRole: 'COMPLIANCE',
            overrideReason: 'Attempting to override finalized decision',
            newRecommendation: 'DECLINE_RECOMMENDATION',
            notes: 'Override attempt',
          },
          db
        );
      },
      (err: any) => err.message.includes('ALREADY_DECIDED'),
      'Cannot override a finalized DECISION_RECORDED'
    );
  });

  // ---------------------------------------------------------------------------
  // 6. CONFIDENTIAL REVIEWER NOTES REDACTION & IDOR AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Reviewer Notes Redaction & IDOR Audit ---');

  await test('6.1 Notes Redaction: Borrower caller receives review history with notes REDACTED', async () => {
    const borrowerHistory = await UnderwritingService.getReviewHistory(testAppId, { redactNotes: true }, db);
    assert.ok(borrowerHistory.length >= 3, 'Must have at least 3 audit events');

    for (const evt of borrowerHistory) {
      assert.strictEqual(
        evt.notes,
        undefined,
        `Review event ${evt.actionType} notes must be redacted for borrower callers`
      );
    }
  });

  await test('6.2 Privileged Access: Operations caller receives un-redacted review notes', async () => {
    const privilegedHistory = await UnderwritingService.getReviewHistory(testAppId, { redactNotes: false }, db);
    const makerEvt = privilegedHistory.find((e) => e.actionType === 'MAKER_RECOMMENDED');
    const checkerEvt = privilegedHistory.find((e) => e.actionType === 'CHECKER_APPROVED');

    assert.ok(makerEvt?.notes?.includes('Maker notes: Verified DTI'), 'Maker notes must be visible to operations');
    assert.ok(checkerEvt?.notes?.includes('Compliance checker confirmed'), 'Checker notes must be visible to operations');
  });

  // ---------------------------------------------------------------------------
  // 7. ASSESSMENT HISTORICAL LINEAGE AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Assessment Historical Lineage & Version Immutability Audit ---');

  await test('7.1 Assessment History: Reassessment creates version lineage without destroying prior assessment', async () => {
    // Trigger reassessment
    const reassessment = await UnderwritingService.reassessApplication(
      testAppId,
      underwriterUserId,
      'Annual policy refresh reassessment',
      db
    );

    assert.strictEqual(reassessment.assessmentVersion, 2, 'Reassessment must be version 2');
    assert.strictEqual(reassessment.isLatest, true, 'Reassessment must be marked latest');

    const history = await UnderwritingService.getAssessmentHistory(testAppId, db);
    assert.strictEqual(history.length, 2, 'History must contain exactly 2 versioned assessments');
    assert.strictEqual(history[0].assessmentVersion, 1);
    assert.strictEqual(history[0].isLatest, false, 'Prior assessment must be marked isLatest = false');
    assert.strictEqual(history[1].assessmentVersion, 2);
    assert.strictEqual(history[1].isLatest, true);
  });

  // ---------------------------------------------------------------------------
  // 8. FINANCIAL ISOLATION INVARIANT VERIFICATION
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Financial Isolation Invariant Audit ---');

  await test('8.1 Invariant: Underwriting operations created ZERO journal entries in financial ledger', async () => {
    const res = await db.query<any>('SELECT count(*) as count FROM journal_entries WHERE source_event_type = $1', [
      'UNDERWRITING',
    ]);
    assert.strictEqual(Number(res.rows[0].count), 0, 'Underwriting must create zero journal entries');
  });

  await test('8.2 Invariant: Underwriting operations created ZERO escrow transaction instructions', async () => {
    const res = await db.query<any>('SELECT count(*) as count FROM escrow_instructions');
    assert.strictEqual(
      Number(res.rows[0].count),
      0,
      'Underwriting must create zero escrow balance instructions'
    );
  });

  await test('8.3 Invariant: Approval decision creates non-disbursing eligibility ONLY (zero loans table rows)', async () => {
    const res = await db.query<any>(
      'SELECT count(*) as count FROM loans WHERE borrower_id = $1 AND status IN (\'DISBURSED\', \'ACTIVE\', \'FULLY_FUNDED\')',
      [baseHealthyProfile.authUserId]
    );
    assert.strictEqual(
      Number(res.rows[0].count),
      0,
      'Underwriting assessment must never disburse funds or create disbursed loan rows for applicant'
    );
  });

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 19.1 Test Suite Complete: ${passed} Passed, ${failed} Failed`);
  console.log('-----------------------------------------------------------------------------\n');

  return { passed, failed, errors };
}

export { runTestSuite as runPhase191UnderwritingIntegrityAuditTests };

if (require.main === module) {
  runTestSuite()
    .then((res) => {
      if (res.failed > 0) {
        process.exit(1);
      } else {
        process.exit(0);
      }
    })
    .catch((err) => {
      console.error('Test suite failed to run:', err);
      process.exit(1);
    });
}
