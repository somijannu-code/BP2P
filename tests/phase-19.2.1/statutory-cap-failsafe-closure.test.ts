// =============================================================================
// Bankscart P2P Lending Platform — Phase 19.2.1 Test Suite
// Statutory Cap Fail-Safe, Missing-Data Integrity & Final Git Closure
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27;
//                      RBI Master Direction - Know Your Customer (KYC) Direction, 2016;
//                      Responsible Lending Conduct & Fair Practices Code
// Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import assert from 'node:assert';
import { getDb, DatabaseClient } from '../../src/db/client';
import { AffordabilityCalculator } from '../../src/lib/underwriting/affordability';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { UnderwritingService } from '../../src/lib/underwriting/service';
import { Money } from '../../src/lib/financial/money';
import {
  BorrowerFinancialProfile,
  UnderwritingPolicy,
  BorrowerLiability,
} from '../../src/lib/underwriting/types';

export async function runPhase1921StatutoryCapClosureTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log(' Phase 19.2.1: Statutory Cap Fail-Safe, Missing-Data Integrity & Closure Gate');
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

  // Seed test users in auth_users
  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
    VALUES
      (9201, 'borrower9201@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9202, 'borrower9202@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9205, 'borrower9205@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9206, 'underwriter9206@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9207, 'checker9207@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9208, 'maker9208@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9209, 'checker9209@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9210, 'checker9210@bankscart.test', 'hash', 'salt', 'ADMIN', true)
    ON CONFLICT (id) DO NOTHING;
  `);

  // Snapshot financial ledger state for financial isolation invariants
  const initJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);

  // Standard benchmark policy (₹10L internal max)
  const basePolicy: UnderwritingPolicy = {
    id: 'UW_POL_2025_V1',
    versionCode: 'V1.0.0',
    title: 'Standard Baseline Underwriting Policy',
    effectiveFrom: new Date('2025-01-01'),
    isActive: true,
    minNetMonthlyIncomePaise: 2500000n, // ₹25,000
    maxDtiRatioBps: 5000, // 50.00%
    minDisposableIncomePaise: 500000n, // ₹5,000
    maxRequestedAmountPaise: 100000000n, // ₹10,00,000
    maxTenureMonths: 36,
    minEmploymentMonths: 12,
    rulesConfig: {
      maxPostLoanDtiBps: 6000,
      minPostLoanDisposableIncomePaise: 500000,
    },
  };

  // Base healthy borrower profile
  const baseProfile: BorrowerFinancialProfile = {
    id: 'prof_healthy_1921',
    authUserId: 9201,
    employmentType: 'SALARIED',
    employerName: 'Infosys Limited',
    employmentDurationMonths: 36,
    occupationCategory: 'IT_SOFTWARE',
    incomeFrequency: 'MONTHLY',
    grossMonthlyIncomePaise: 12000000n, // ₹1,20,000
    netMonthlyIncomePaise: 10000000n, // ₹1,00,000
    otherMonthlyIncomePaise: 0n,
    monthlyHouseholdExpensesPaise: 2000000n, // ₹20,000
    monthlyRentOrMortgagePaise: 1500000n, // ₹15,000
    monthlyOtherExpensesPaise: 500000n, // ₹5,000
    dependentsCount: 1,
    incomeVerificationStatus: 'DOCUMENT_VERIFIED',
    declaredOtherP2pOutstandingPaise: 0n,
    p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    p2pBorrowingDeclarationText: 'I hereby declare and confirm that my total aggregate borrowings across all P2P platforms do not exceed ₹10,00,000.',
    p2pBorrowingDeclarationDate: new Date(),
    incomeSources: [],
    liabilities: [],
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // ---------------------------------------------------------------------------
  // 1. STATUTORY-CAP ISOLATION & INDEPENDENCE (RBI 2025 Paragraph 27)
  // ---------------------------------------------------------------------------
  console.log('--- 1. Statutory Cap Isolation & Independence Tests ---');

  await test('1.1 Statutory Cap Constant: Immutable constant is defined as exactly ₹10,00,000 in paise (100000000n)', async () => {
    assert.strictEqual(
      UnderwritingRuleEngine.STATUTORY_AGGREGATE_BORROWER_CAP_PAISE,
      100000000n,
      'STATUTORY_AGGREGATE_BORROWER_CAP_PAISE must be immutable 100000000n paise under RBI 2025 Paragraph 27'
    );
  });

  await test('1.2 Statutory Cap Isolation: Internal policy with ₹5L limit does NOT lower statutory cross-platform cap', async () => {
    const policy5L: UnderwritingPolicy = {
      ...basePolicy,
      maxRequestedAmountPaise: 50000000n, // ₹5 Lakh internal limit
    };

    // Request ₹4L, existing other P2P ₹5L -> Total ₹9L <= ₹10L statutory cap
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 40000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: policy5L,
      requestedAmountPaise: 40000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 50000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    // R-STAT-001 must evaluate against ₹10L statutory limit, NOT the ₹5L policy ceiling
    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001');
    assert.ok(statRule, 'R-STAT-001 must exist');
    assert.strictEqual(statRule.passed, true, 'Total ₹9L is <= ₹10L statutory cap, so R-STAT-001 must pass');
    assert.strictEqual(statRule.thresholdValue, '₹10,00,000.00', 'Statutory cap threshold must strictly be ₹10,00,000.00');

    // R-POL-001 evaluates against ₹5L internal policy
    const polRule = res.ruleResults.find((r) => r.ruleId === 'R-POL-001');
    assert.ok(polRule, 'R-POL-001 must exist');
    assert.strictEqual(polRule.passed, true, 'Requested ₹4L <= ₹5L internal policy ceiling, so R-POL-001 must pass');
    assert.strictEqual(polRule.thresholdValue, '₹5,00,000.00');
  });

  await test('1.3 Statutory Cap Isolation: Internal policy with ₹15L limit does NOT weaken or raise statutory cap', async () => {
    const policy15L: UnderwritingPolicy = {
      ...basePolicy,
      maxRequestedAmountPaise: 150000000n, // ₹15 Lakh internal limit (above statutory cap)
    };

    // Request ₹12L -> within internal policy (12L <= 15L), but breaches statutory cap (12L > 10L)
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 120000000n,
      requestedTenureMonths: 24,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: policy15L,
      requestedAmountPaise: 120000000n,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    // R-POL-001 passes (12L <= 15L internal policy)
    const polRule = res.ruleResults.find((r) => r.ruleId === 'R-POL-001');
    assert.ok(polRule, 'R-POL-001 must exist');
    assert.strictEqual(polRule.passed, true, 'Requested ₹12L <= ₹15L internal policy, so R-POL-001 passes');

    // R-STAT-001 FAILS (12L > 10L statutory limit)
    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001');
    assert.ok(statRule, 'R-STAT-001 must exist');
    assert.strictEqual(statRule.passed, false, 'Statutory cap is ₹10L and must NEVER be expanded by ₹15L internal policy');
    assert.strictEqual(statRule.thresholdValue, '₹10,00,000.00', 'Statutory cap must remain ₹10,00,000');
    assert.ok(res.knockoutCodes.includes('KO-STAT-001'), 'Must trigger KO-STAT-001');
    assert.strictEqual(res.recommendation, 'INELIGIBLE', 'Statutory breach must yield INELIGIBLE');
  });

  await test('1.4 Statutory Cap Isolation: Malformed/missing internal policy values never weaken statutory cap', async () => {
    const malformedPolicy: UnderwritingPolicy = {
      ...basePolicy,
      maxRequestedAmountPaise: 0n, // Corrupted/zero internal policy value
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: malformedPolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 20000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001');
    assert.ok(statRule, 'R-STAT-001 must exist');
    assert.strictEqual(statRule.thresholdValue, '₹10,00,000.00', 'Statutory cap must remain ₹10,00,000 even if policy is corrupted');
    assert.strictEqual(statRule.passed, true, '₹2.5L exposure is <= ₹10L statutory cap');
  });

  // ---------------------------------------------------------------------------
  // 2. EXPOSURE CALCULATION & BOUNDARY BEHAVIOR
  // ---------------------------------------------------------------------------
  console.log('--- 2. Exposure Calculation & Boundary Behavior Tests ---');

  await test('2.1 Exposure Boundary: Aggregate exposure exactly at ₹10,00,000 cap (100000000n) passes R-STAT-001', async () => {
    // Requested ₹3L + Declared other P2P ₹7L = ₹10L exactly
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 70000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 100000000n, 'Total exposure must be exactly ₹10,00,000 in paise');
    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001')!;
    assert.strictEqual(statRule.passed, true, 'Exposure exactly at cap must pass R-STAT-001');
    assert.strictEqual(res.knockoutCodes.includes('KO-STAT-001'), false, 'No KO-STAT-001 at exact cap');
  });

  await test('2.2 Exposure Boundary: Exposure one paisa below cap (99999999n = ₹9,99,999.99) passes R-STAT-001', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 29999999n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 29999999n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 70000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 99999999n, 'Total exposure must be 99,999,999 paise');
    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001')!;
    assert.strictEqual(statRule.passed, true, 'One paisa below cap must pass');
  });

  await test('2.3 Exposure Boundary: Exposure one paisa above cap (100000001n = ₹10,00,000.01) triggers KO-STAT-001', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 30000001n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 30000001n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 70000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 100000001n, 'Total exposure must be 100,000,001 paise');
    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001')!;
    assert.strictEqual(statRule.passed, false, 'One paisa above cap must fail');
    assert.ok(res.knockoutCodes.includes('KO-STAT-001'), 'Must trigger KO-STAT-001 knockout');
    assert.strictEqual(res.recommendation, 'INELIGIBLE');
  });

  await test('2.4 Exposure Calculation: Existing ₹8L + Requested ₹3L = ₹11L breaches statutory cap', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 80000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 110000000n);
    assert.strictEqual(res.knockoutCodes.includes('KO-STAT-001'), true);
    assert.strictEqual(res.recommendation, 'INELIGIBLE');
  });

  await test('2.5 Exposure Calculation: Existing ₹5L + Requested ₹3L = ₹8L complies with statutory cap', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 50000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 80000000n);
    assert.strictEqual(res.knockoutCodes.includes('KO-STAT-001'), false);
    const statRule = res.ruleResults.find((r) => r.ruleId === 'R-STAT-001')!;
    assert.strictEqual(statRule.passed, true);
  });

  await test('2.6 Malformed Data: Negative monetary borrowing input is rejected and triggers KO-MALFORMED-DATA', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: -50000000n, // Malformed negative exposure!
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.ok(res.knockoutCodes.includes('KO-MALFORMED-DATA'), 'Must trigger KO-MALFORMED-DATA knockout');
    assert.strictEqual(res.recommendation, 'INELIGIBLE', 'Malformed negative data must be ineligible');
    assert.strictEqual(res.riskClassification, 'HIGH_RISK');
  });

  await test('2.7 Exposure Declaration: Missing/uncertified declaration cannot produce automated approval', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      p2pBorrowingDeclarationStatus: 'PENDING_DECLARATION', // Uncertified
    });

    assert.notStrictEqual(res.recommendation, 'APPROVE_RECOMMENDATION', 'Uncertified declaration must NOT be approved');
    assert.strictEqual(res.recommendation, 'REQUEST_MORE_INFORMATION', 'Must request missing declaration');
    assert.strictEqual(res.riskClassification, 'MANUAL_REVIEW_REQUIRED');
  });

  // ---------------------------------------------------------------------------
  // 3. MISSING FINANCIAL DATA & INTEGRITY REVIEW
  // ---------------------------------------------------------------------------
  console.log('--- 3. Missing Financial Data & Integrity Review Tests ---');

  await test('3.1 Missing Essential Income: Missing/zero netMonthlyIncomePaise yields INSUFFICIENT_DATA and cannot be affordable', async () => {
    const missingIncomeProfile: BorrowerFinancialProfile = {
      ...baseProfile,
      netMonthlyIncomePaise: 0n, // Missing net monthly income!
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: missingIncomeProfile,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(affordability.isAffordable, false, 'Affordability must be false when essential income is zero/missing');
    assert.strictEqual(affordability.postLoanDtiRatioBps, 10000, 'Post-loan DTI must be 10000 bps (100%) when income is zero');
    assert.ok(
      affordability.notes.some((n) => n.includes('Essential net monthly income is missing or zero')),
      'Affordability calculator must explicitly flag missing essential income'
    );

    const res = UnderwritingRuleEngine.evaluate({
      profile: missingIncomeProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(res.riskClassification, 'INSUFFICIENT_DATA', 'Missing income must yield INSUFFICIENT_DATA');
    assert.strictEqual(res.recommendation, 'ASSESSMENT_INCOMPLETE', 'Missing income must yield ASSESSMENT_INCOMPLETE');
    assert.ok(
      res.missingInformation.some((m) => m.toLowerCase().includes('income')),
      'Missing information must list income'
    );
  });

  await test('3.2 Missing Essential Living Expenses: Missing/zero monthlyHouseholdExpensesPaise yields INSUFFICIENT_DATA', async () => {
    const missingExpenseProfile: BorrowerFinancialProfile = {
      ...baseProfile,
      monthlyHouseholdExpensesPaise: 0n, // Zero household expenses!
      monthlyRentOrMortgagePaise: 0n,
      monthlyOtherExpensesPaise: 0n,
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: missingExpenseProfile,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    assert.ok(
      affordability.notes.some((n) => n.includes('Essential household living expenses are missing or zero')),
      'Affordability calculator must note missing household expenses'
    );

    const res = UnderwritingRuleEngine.evaluate({
      profile: missingExpenseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(res.riskClassification, 'INSUFFICIENT_DATA', 'Missing household expenses must yield INSUFFICIENT_DATA');
    assert.strictEqual(res.recommendation, 'ASSESSMENT_INCOMPLETE', 'Missing household expenses must yield ASSESSMENT_INCOMPLETE');
    assert.ok(
      res.missingInformation.some((m) => m.toLowerCase().includes('expenditure') || m.toLowerCase().includes('household')),
      'Missing information must list expenditure requirement'
    );
  });

  await test('3.3 Missing Employment Type: Missing/empty employmentType yields INSUFFICIENT_DATA', async () => {
    const missingEmpProfile: BorrowerFinancialProfile = {
      ...baseProfile,
      employmentType: '' as any, // Missing employment type
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: missingEmpProfile,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: missingEmpProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(res.riskClassification, 'INSUFFICIENT_DATA');
    assert.strictEqual(res.recommendation, 'ASSESSMENT_INCOMPLETE');
    assert.ok(res.missingInformation.some((m) => m.toLowerCase().includes('employment')));
  });

  await test('3.4 Documented Optional Fields: otherMonthlyIncome and monthlyRent default safely to 0n without failing assessment', async () => {
    const profileWithOptionalDefaults: BorrowerFinancialProfile = {
      ...baseProfile,
      otherMonthlyIncomePaise: 0n, // Genuinely optional secondary income
      monthlyRentOrMortgagePaise: 0n, // Genuinely optional (lives in owned/family home)
      monthlyOtherExpensesPaise: 0n, // Genuinely optional discretionary spend
      dependentsCount: 0, // Genuinely optional dependents count
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: profileWithOptionalDefaults,
      liabilities: [],
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(affordability.isAffordable, true, 'Healthy applicant with 0 rent/other income is affordable');
    assert.strictEqual(affordability.totalOtherMonthlyIncomePaise, 0n);

    const res = UnderwritingRuleEngine.evaluate({
      profile: profileWithOptionalDefaults,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.strictEqual(res.riskClassification, 'LOW_RISK');
    assert.strictEqual(res.recommendation, 'APPROVE_RECOMMENDATION');
  });

  await test('3.5 Missing Requested Loan Terms: Invalid/missing requestedAmountPaise <= 0n cannot be approved', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 0n, // Zero loan amount requested
      requestedTenureMonths: 12,
    });

    assert.strictEqual(affordability.isAffordable, false, 'Loan of ₹0 cannot be affordable');

    const res = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: basePolicy,
      requestedAmountPaise: 0n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
    });

    assert.notStrictEqual(res.recommendation, 'APPROVE_RECOMMENDATION', 'Zero loan amount cannot be approved');
    assert.strictEqual(res.riskClassification, 'INSUFFICIENT_DATA');
    assert.strictEqual(res.recommendation, 'ASSESSMENT_INCOMPLETE');
  });

  await test('3.6 Negative Liabilities: Server validation layer rejects negative liability EMI and principal', async () => {
    let rejected = false;
    try {
      await UnderwritingService.saveFinancialProfile({
        authUserId: 9202,
        employmentType: 'SALARIED',
        employmentDurationMonths: 24,
        grossMonthlyIncomePaise: 10000000n,
        netMonthlyIncomePaise: 8000000n,
        monthlyHouseholdExpensesPaise: 2000000n,
        liabilities: [
          {
            lenderName: 'BadBank',
            liabilityType: 'PERSONAL_LOAN',
            outstandingPrincipalPaise: 5000000n,
            monthlyEmiPaise: -200000n, // Negative EMI!
            remainingTenureMonths: 12,
          },
        ],
      }, db);
    } catch (err: any) {
      rejected = true;
      assert.ok(err.message.includes('negative') || err.message.includes('Validation Error'));
    }
    assert.strictEqual(rejected, true, 'Negative liability EMI must be rejected with validation error');
  });

  await test('3.7 Duplicate Liabilities Deduplication: Duplicate liability IDs are deduplicated in affordability math', async () => {
    const duplicateLiabilities: BorrowerLiability[] = [
      {
        id: 'liab_dup_001',
        lenderName: 'SBI',
        liabilityType: 'HOME_LOAN',
        outstandingPrincipalPaise: 100000000n,
        monthlyEmiPaise: 2500000n, // ₹25,000
        remainingTenureMonths: 120,
        verificationStatus: 'SELF_DECLARED',
      },
      {
        id: 'liab_dup_001', // Exact duplicate ID!
        lenderName: 'SBI Duplicate',
        liabilityType: 'HOME_LOAN',
        outstandingPrincipalPaise: 100000000n,
        monthlyEmiPaise: 2500000n,
        remainingTenureMonths: 120,
        verificationStatus: 'SELF_DECLARED',
      },
    ];

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: duplicateLiabilities,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
    });

    assert.strictEqual(
      affordability.existingMonthlyDebtObligationsPaise,
      2500000n,
      'Duplicate liability ID must be counted exactly once (₹25,000, not ₹50,000)'
    );
  });

  // ---------------------------------------------------------------------------
  // 4. ASSESSMENT HISTORY & DUAL CONTROL LINEAGE
  // ---------------------------------------------------------------------------
  console.log('--- 4. Assessment History & Dual Control Lineage Tests ---');

  await test('4.1 Assessment Immutability: Reassessment creates version 2 with isLatest=true while version 1 remains immutable', async () => {
    // 1. Save profile
    await UnderwritingService.saveFinancialProfile({
      authUserId: 9205,
      employmentType: 'SALARIED',
      employmentDurationMonths: 48,
      grossMonthlyIncomePaise: 15000000n,
      netMonthlyIncomePaise: 12000000n,
      monthlyHouseholdExpensesPaise: 2500000n,
      monthlyRentOrMortgagePaise: 2000000n,
      monthlyOtherExpensesPaise: 500000n,
      dependentsCount: 1,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      declaredOtherP2pOutstandingPaise: 10000000n, // ₹1L
    }, db);

    // 2. Create application & assessment v1
    const { application: app1, assessment: assess1 } = await UnderwritingService.createApplication({
      authUserId: 9205,
      requestedAmountPaise: 20000000n, // ₹2L
      requestedTenureMonths: 12,
      loanPurpose: 'Debt Consolidation',
    }, db);

    assert.strictEqual(assess1.assessmentVersion, 1);
    assert.strictEqual(assess1.isLatest, true);

    // 3. Trigger reassessment (e.g. borrower declared another ₹2L loan)
    const assess2 = await UnderwritingService.reassessApplication(
      app1.id,
      9205,
      'Updated financial profile with new declarations',
      db
    );

    assert.strictEqual(assess2.assessmentVersion, 2);
    assert.strictEqual(assess2.isLatest, true);

    // Verify v1 in DB is now isLatest=false and preserved intact
    const v1Res = await db.query<any>(
      'SELECT * FROM underwriting_assessments WHERE id = $1',
      [assess1.id]
    );
    assert.strictEqual(v1Res.rows[0].assessment_version, 1);
    assert.strictEqual(v1Res.rows[0].is_latest, false, 'v1 isLatest must be false');
    assert.strictEqual(v1Res.rows[0].application_id, app1.id);
  });

  await test('4.2 Maker-Checker Lineage: Anti-self-review and dual control enforcement', async () => {
    // Save underwriter profile and app
    await UnderwritingService.saveFinancialProfile({
      authUserId: 9206,
      employmentType: 'SALARIED',
      employmentDurationMonths: 36,
      grossMonthlyIncomePaise: 12000000n,
      netMonthlyIncomePaise: 10000000n,
      monthlyHouseholdExpensesPaise: 2000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    }, db);

    const { application: underwriterApp } = await UnderwritingService.createApplication({
      authUserId: 9206,
      requestedAmountPaise: 15000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Medical Expense',
    }, db);

    // 1. Anti-Self-Review: Maker cannot review own application
    let selfReviewBlocked = false;
    try {
      await UnderwritingService.submitMakerRecommendation({
        applicationId: underwriterApp.id,
        makerUserId: 9206, // Self review attempt!
        recommendation: 'APPROVE_RECOMMENDATION',
        notes: 'Trying to self-recommend',
      }, db);
    } catch (err: any) {
      selfReviewBlocked = true;
      assert.ok(err.message.includes('ANTI_SELF_REVIEW') || err.message.includes('own application'));
    }
    assert.strictEqual(selfReviewBlocked, true, 'Maker must be blocked from reviewing own application');

    // 2. Dual Control: Checker cannot decide before Maker recommendation
    let prematureCheckerBlocked = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: underwriterApp.id,
        checkerUserId: 9207,
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Deciding prematurely',
      }, db);
    } catch (err: any) {
      prematureCheckerBlocked = true;
      assert.ok(err.message.includes('DUAL_CONTROL') || err.message.includes('Maker recommendation'));
    }
    assert.strictEqual(prematureCheckerBlocked, true, 'Checker must be blocked prior to Maker recommendation');

    // 3. Legitimate Maker (User 9208) submits recommendation
    const { application: recommendedApp } = await UnderwritingService.submitMakerRecommendation({
      applicationId: underwriterApp.id,
      makerUserId: 9208,
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Maker recommendation verified against salary slips',
    }, db);
    assert.strictEqual(recommendedApp.status, 'UNDERWRITER_RECOMMENDED');

    // 4. Segregation of Duties: Checker cannot be the same user as Maker (9208)
    let collisionBlocked = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: underwriterApp.id,
        checkerUserId: 9208, // Same user as Maker!
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Attempting collision approval',
      }, db);
    } catch (err: any) {
      collisionBlocked = true;
      assert.ok(err.message.includes('MAKER_CHECKER_COLLISION') || err.message.includes('same user') || err.message.includes('same individual'));
    }
    assert.strictEqual(collisionBlocked, true, 'Checker cannot be the Maker');

    // 5. Legitimate independent Checker (User 9209) finalizes decision
    const { application: finalizedApp } = await UnderwritingService.submitCheckerDecision({
      applicationId: underwriterApp.id,
      checkerUserId: 9209,
      decision: 'APPROVE_RECOMMENDATION',
      notes: 'Checker dual-control signoff completed',
    }, db);
    assert.strictEqual(finalizedApp.status, 'DECISION_RECORDED');

    // 6. Overwrite Protection: Finalized DECISION_RECORDED cannot be modified
    let overwriteBlocked = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: underwriterApp.id,
        checkerUserId: 9210,
        decision: 'DECLINE_RECOMMENDATION',
        notes: 'Attempting to overwrite finalized decision',
      }, db);
    } catch (err: any) {
      overwriteBlocked = true;
      assert.ok(
        err.message.includes('ALREADY_DECIDED') ||
        err.message.includes('cannot be overwritten') ||
        err.message.includes('finalized')
      );
    }
    assert.strictEqual(overwriteBlocked, true, 'Finalized DECISION_RECORDED must be immutable');
  });

  // ---------------------------------------------------------------------------
  // 5. FINANCIAL ISOLATION INVARIANTS (MODEL A SAFEGUARD)
  // ---------------------------------------------------------------------------
  console.log('--- 5. Financial Isolation Invariant Tests ---');

  await test('5.1 Model A Invariant: Underwriting execution creates ZERO loans in marketplace', async () => {
    const postLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const postLoans = Number(postLoansRes.rows[0].cnt);
    assert.strictEqual(
      postLoans,
      initLoans,
      `Underwriting must create ZERO loan listings (initial: ${initLoans}, current: ${postLoans})`
    );
  });

  await test('5.2 Model A Invariant: Underwriting execution creates ZERO escrow account transactions', async () => {
    const postEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    const postEscrow = Number(postEscrowRes.rows[0].cnt);
    assert.strictEqual(
      postEscrow,
      initEscrow,
      `Underwriting must create ZERO escrow balance changes (initial: ${initEscrow}, current: ${postEscrow})`
    );
  });

  await test('5.3 Model A Invariant: Underwriting execution creates ZERO financial journal entries', async () => {
    const postJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    const postJournals = Number(postJournalRes.rows[0].cnt);
    assert.strictEqual(
      postJournals,
      initJournals,
      `Underwriting must create ZERO ledger journal mutations (initial: ${initJournals}, current: ${postJournals})`
    );
  });

  console.log('\n=============================================================================');
  console.log(`Phase 19.2.1 Test Suite Complete: ${passed} passed, ${failed} failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase1921StatutoryCapClosureTests().then((res) => {
    if (res.failed > 0) process.exit(1);
    process.exit(0);
  }).catch((err) => {
    console.error('Fatal error running Phase 19.2.1 tests:', err);
    process.exit(1);
  });
}
