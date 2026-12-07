// =============================================================================
// Bankscart P2P Lending Platform — Phase 19.2.2 Test Suite
// Regulatory Citation Correction & Final Git Closure Verification
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 26: Aggregate Lender Cap (₹50,00,000)
//                      Paragraph 27: Aggregate Borrower Cap (₹10,00,000)
//                      Paragraph 28: Single Lender-to-Borrower Cap (₹50,000)
//                      Paragraph 29: Maximum Loan Tenure (36 Months)
//                      Paragraph 30: Borrower & Lender Limit Certification
// Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, DatabaseClient } from '../../src/db/client';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { UnderwritingService } from '../../src/lib/underwriting/service';
import { AffordabilityCalculator } from '../../src/lib/underwriting/affordability';
import {
  BorrowerFinancialProfile,
  UnderwritingPolicy,
} from '../../src/lib/underwriting/types';

export async function runPhase1922RegulatoryCitationTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 19.2.2: Regulatory Citation Correction & Official RBI Mapping Gate');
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

  // Snapshot financial ledger state for financial isolation invariants
  const initJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);

  // Baseline Underwriting Policy
  const testPolicy: UnderwritingPolicy = {
    id: 'UW_POL_2025_V1',
    versionCode: 'V1.0.0',
    title: 'Standard Baseline Underwriting Policy',
    effectiveFrom: new Date('2025-01-01'),
    isActive: true,
    minNetMonthlyIncomePaise: 2500000n,
    maxDtiRatioBps: 5000,
    minDisposableIncomePaise: 500000n,
    maxRequestedAmountPaise: 100000000n,
    maxTenureMonths: 36,
    minEmploymentMonths: 12,
    rulesConfig: {
      maxPostLoanDtiBps: 6000,
      minPostLoanDisposableIncomePaise: 500000,
    },
  };

  // Healthy test borrower profile
  const baseProfile: BorrowerFinancialProfile = {
    id: 'prof_cit_1922',
    authUserId: 9301,
    employmentType: 'SALARIED',
    employerName: 'Tata Consultancy Services',
    employmentDurationMonths: 48,
    occupationCategory: 'IT_SOFTWARE',
    incomeFrequency: 'MONTHLY',
    grossMonthlyIncomePaise: 15000000n, // ₹1,50,000
    netMonthlyIncomePaise: 12000000n,   // ₹1,20,000
    otherMonthlyIncomePaise: 0n,
    monthlyHouseholdExpensesPaise: 2500000n,
    monthlyRentOrMortgagePaise: 2000000n,
    monthlyOtherExpensesPaise: 500000n,
    dependentsCount: 1,
    incomeVerificationStatus: 'DOCUMENT_VERIFIED',
    declaredOtherP2pOutstandingPaise: 0n,
    p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    p2pBorrowingDeclarationText: 'I hereby certify that my total borrowings do not exceed ₹10,00,000.',
    p2pBorrowingDeclarationDate: new Date(),
    incomeSources: [],
    liabilities: [],
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // ---------------------------------------------------------------------------
  // 1. STATUTORY RULE ENGINE REGULATORY METADATA
  // ---------------------------------------------------------------------------
  console.log('--- 1. Statutory Rule Engine Authority Citations ---');

  await test('1.1 Aggregate Borrower Exposure Cap (R-STAT-001) cites Paragraph 27', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 50000000n, // ₹5,00,000
      requestedTenureMonths: 24,
    });

    const result = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: testPolicy,
      requestedAmountPaise: 50000000n,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
      existingP2pOutstandingPaise: 0n,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    const rStat001 = result.ruleResults.find(r => r.ruleId === 'R-STAT-001');
    assert.ok(rStat001, 'R-STAT-001 must be present in rule evaluation results');
    assert.strictEqual(
      rStat001.authority,
      'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27',
      'R-STAT-001 authority must strictly cite Paragraph 27'
    );
    assert.strictEqual(
      rStat001.description,
      'Aggregate borrowing across all P2P platforms must not exceed statutory limit of ₹10,00,000 under Paragraph 27.',
      'R-STAT-001 description must cite Paragraph 27'
    );
    assert.strictEqual(rStat001.passed, true);
    assert.strictEqual(rStat001.isStatutory, true);
    assert.strictEqual(rStat001.isKnockout, true);
  });

  await test('1.2 Cross-Platform Certification (R-STAT-001-DECL) cites Paragraph 30', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 50000000n,
      requestedTenureMonths: 24,
    });

    const result = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: testPolicy,
      requestedAmountPaise: 50000000n,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
      existingP2pOutstandingPaise: 0n,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    const rDecl = result.ruleResults.find(r => r.ruleId === 'R-STAT-001-DECL');
    assert.ok(rDecl, 'R-STAT-001-DECL must be present in rule evaluation results');
    assert.strictEqual(
      rDecl.authority,
      'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 30',
      'R-STAT-001-DECL authority must strictly cite Paragraph 30'
    );
    assert.strictEqual(
      rDecl.description,
      'Applicant must execute a statutory self-certification of borrowings across all P2P platforms under Paragraph 30.',
      'R-STAT-001-DECL description must cite Paragraph 30'
    );
    assert.strictEqual(rDecl.passed, true);
    assert.strictEqual(rDecl.isStatutory, true);
  });

  await test('1.3 Maximum Permissible Tenure (R-STAT-002) cites Paragraph 29', async () => {
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: baseProfile,
      liabilities: [],
      requestedAmountPaise: 50000000n,
      requestedTenureMonths: 24,
    });

    const result = UnderwritingRuleEngine.evaluate({
      profile: baseProfile,
      affordability,
      policy: testPolicy,
      requestedAmountPaise: 50000000n,
      requestedTenureMonths: 24,
      kycVerified: true,
      bankVerified: true,
      existingP2pOutstandingPaise: 0n,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    const rStat002 = result.ruleResults.find(r => r.ruleId === 'R-STAT-002');
    assert.ok(rStat002, 'R-STAT-002 must be present in rule evaluation results');
    assert.strictEqual(
      rStat002.authority,
      'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 29',
      'R-STAT-002 authority must strictly cite Paragraph 29'
    );
    assert.strictEqual(
      rStat002.description,
      'Requested loan tenure must not exceed statutory maximum permissible tenure of 36 months under Paragraph 29.',
      'R-STAT-002 description must cite Paragraph 29'
    );
    assert.strictEqual(rStat002.passed, true);
    assert.strictEqual(rStat002.isStatutory, true);
    assert.strictEqual(rStat002.isKnockout, true);
  });

  // ---------------------------------------------------------------------------
  // 2. UNDERWRITING SERVICE STATUTORY BOUNDS ERROR CITATIONS
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Underwriting Service Statutory Bounds Error Citations ---');

  await test('2.1 Requested amount > ₹10L error cites Paragraph 27', async () => {
    try {
      await UnderwritingService.createApplication({
        authUserId: 9301,
        requestedAmountPaise: 110000000n, // ₹11 Lakhs
        requestedTenureMonths: 24,
        loanPurpose: 'Business Expansion',
      }, db);
      assert.fail('Should have thrown statutory limit breach error');
    } catch (err: any) {
      assert.ok(
        err.message.includes('Paragraph 27'),
        `Error message must cite Paragraph 27. Actual: "${err.message}"`
      );
      assert.ok(
        err.message.includes('₹10,00,000'),
        `Error message must include ₹10,00,000 limit. Actual: "${err.message}"`
      );
    }
  });

  await test('2.2 Requested tenure > 36 months error cites Paragraph 29', async () => {
    try {
      await UnderwritingService.createApplication({
        authUserId: 9301,
        requestedAmountPaise: 50000000n,
        requestedTenureMonths: 48, // 48 months
        loanPurpose: 'Debt Consolidation',
      }, db);
      assert.fail('Should have thrown statutory tenure limit breach error');
    } catch (err: any) {
      assert.ok(
        err.message.includes('Paragraph 29'),
        `Error message must cite Paragraph 29. Actual: "${err.message}"`
      );
      assert.ok(
        err.message.includes('36 months'),
        `Error message must include 36 months limit. Actual: "${err.message}"`
      );
    }
  });

  // ---------------------------------------------------------------------------
  // 3. REPOSITORY STATIC SOURCE CODE CITATION AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Repository Static Source Code Citation Audit ---');

  await test('3.1 Verify absence of §6(1)(ii) in active underwriting source code', async () => {
    const rootDir = path.resolve(__dirname, '../../');
    const targetFiles = [
      'src/lib/underwriting/rule-engine.ts',
      'src/lib/underwriting/engine.ts',
      'src/lib/underwriting/service.ts',
      'src/lib/onboarding/borrower.ts',
      // The four UI components previously listed here were never imported by any page and were
      // retired in the Phase 65K clean-up; the active loan-request path is audited instead.
      'src/lib/loan-request/service.ts',
      'src/lib/loan-request/types.ts',
    ];

    for (const relPath of targetFiles) {
      const fullPath = path.join(rootDir, relPath);
      const content = fs.readFileSync(fullPath, 'utf8');
      assert.ok(
        !content.includes('§6(1)(ii)'),
        `File ${relPath} must not contain inaccurate citation §6(1)(ii)`
      );
      assert.ok(
        !content.includes('§6(1)(iv)'),
        `File ${relPath} must not contain inaccurate citation §6(1)(iv)`
      );
      assert.ok(
        !content.includes('§6(2)'),
        `File ${relPath} must not contain inaccurate citation §6(2)`
      );
    }
  });

  await test('3.2 Verify presence of Paragraphs 27 and 30 in the active borrower loan-request path', async () => {
    // The orphaned BorrowerFinancialProfileForm (never rendered) was retired in Phase 65K; the rules
    // are enforced and cited by the loan-request service that the borrower API actually uses.
    const rootDir = path.resolve(__dirname, '../../');
    const content = fs.readFileSync(path.join(rootDir, 'src/lib/loan-request/service.ts'), 'utf8');
    assert.ok(content.includes('Paragraph 27'), 'Loan-request service must cite Paragraph 27');
    assert.ok(content.includes('Paragraph 30'), 'Loan-request service must cite Paragraph 30');
  });

  // ---------------------------------------------------------------------------
  // 4. FINANCIAL ISOLATION INVARIANT (PHASE 20 PROHIBITION)
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Financial Isolation Invariant ---');

  await test('4.1 Zero modifications to loans, escrow, or ledger during Phase 19.2.2', async () => {
    const loans = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const escrow = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    const journals = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');

    assert.strictEqual(Number(loans.rows[0].cnt), initLoans, 'Loans count must remain unchanged');
    assert.strictEqual(Number(escrow.rows[0].cnt), initEscrow, 'Escrow accounts count must remain unchanged');
    assert.strictEqual(Number(journals.rows[0].cnt), initJournals, 'Journal entries count must remain unchanged');
  });

  console.log(`\n=============================================================================`);
  console.log(`Phase 19.2.2 Regulatory Citation Tests Complete: ${passed} passed, ${failed} failed`);
  console.log(`=============================================================================\n`);

  return { passed, failed, errors };
}

// Direct execution support
if (require.main === module || process.argv[1]?.endsWith('regulatory-citation-correction.test.ts')) {
  runPhase1922RegulatoryCitationTests()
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
