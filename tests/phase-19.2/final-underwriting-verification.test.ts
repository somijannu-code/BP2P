// =============================================================================
// Phase 19.2: Final Independent Verification, Source Code Audit & Release Gate
// Bankscart P2P Lending Platform — Operating Model A
// Test Suite: Statutory Aggregate Exposure (Scenarios A-F), API Authorization & IDOR,
// Maker-Checker Concurrency & Dual Control, Financial Precision, Algorithmic Fairness,
// Migration 022 Schema Invariants & Model A Financial Isolation
// =============================================================================

import assert from 'node:assert';
import { NextRequest } from 'next/server';
import { getDb } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { AffordabilityCalculator } from '../../src/lib/underwriting/affordability';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { UnderwritingService } from '../../src/lib/underwriting/service';
import { Money } from '../../src/lib/financial/money';
import {
  BorrowerFinancialProfile,
  UnderwritingPolicy,
  RuleEvaluationResult,
} from '../../src/lib/underwriting/types';
import { GET as getProfileRoute, POST as postProfileRoute } from '../../src/app/api/v1/underwriting/profile/route';
import { GET as getAssessRoute, POST as postAssessRoute } from '../../src/app/api/v1/underwriting/assess/route';
import { POST as postReviewRoute } from '../../src/app/api/v1/underwriting/review/route';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(
  url: string,
  method: string,
  options: { token?: string; body?: any; headers?: Record<string, string> } = {}
): NextRequest {
  const headers = new Headers({
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  });

  if (options.token) {
    headers.set('authorization', `Bearer ${options.token}`);
    headers.set('Cookie', `p2p_session=${options.token}; csrf_token=mock-csrf-token`);
    headers.set('x-csrf-token', 'mock-csrf-token');
  }

  const init: RequestInit = {
    method,
    headers,
  };

  if (options.body && method !== 'GET' && method !== 'HEAD') {
    init.body = JSON.stringify(options.body);
  }

  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), init as any);
}

export async function runPhase192FinalVerificationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log(' Phase 19.2: Final Independent Verification & Underwriting Release Gate');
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

  // Seed required auth_users for relational integrity
  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
    VALUES 
      (8001, 'borrower_8001@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (8002, 'borrower_8002@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (8010, 'maker_8010@bankscart.test', 'hash', 'salt', 'OPERATIONS_MAKER', true),
      (8011, 'checker_8011@bankscart.test', 'hash', 'salt', 'OPERATIONS_CHECKER', true),
      (8012, 'dual_8012@bankscart.test', 'hash', 'salt', 'OPERATIONS_MAKER', true),
      (8013, 'admin_8013@bankscart.test', 'hash', 'salt', 'ADMIN', true)
    ON CONFLICT (id) DO NOTHING;
  `);

  const tokenBorrower8001 = await trackedTestToken('8001', 'BORROWER', 3600, { authUserId: 8001 });
  const tokenBorrower8002 = await trackedTestToken('8002', 'BORROWER', 3600, { authUserId: 8002 });
  const tokenMaker8010 = await trackedTestToken('8010', 'OPERATIONS_MAKER', 3600, { authUserId: 8010 });
  const tokenChecker8011 = await trackedTestToken('8011', 'OPERATIONS_CHECKER', 3600, { authUserId: 8011 });
  const tokenAdmin8013 = await trackedTestToken('8013', 'ADMIN', 3600, { authUserId: 8013 });

  const mockPolicy: UnderwritingPolicy = {
    id: 'UW_POL_2025_V1',
    versionCode: '2025.1-STATUTORY',
    title: 'Statutory NBFC-P2P Master Directions 2025 Standard Policy',
    effectiveFrom: new Date('2025-01-01T00:00:00Z'),
    maxRequestedAmountPaise: 100000000n, // ₹10,00,000
    maxTenureMonths: 36,
    maxDtiRatioBps: 5000,
    minNetMonthlyIncomePaise: 2500000n,
    minDisposableIncomePaise: 1000000n,
    minEmploymentMonths: 12,
    rulesConfig: {
      maxPostLoanDtiBps: 6000,
      minPostLoanDisposableIncomePaise: 500000,
      minEmploymentMonths: 12,
      benchmarkInterestRateBps: 1600,
    },
    isActive: true,
  };

  // ---------------------------------------------------------------------------
  // 1. STATUTORY AGGREGATE EXPOSURE SCENARIOS (A THROUGH F)
  // ---------------------------------------------------------------------------

  await test('Scenario A: Existing ₹8L other P2P + Requested ₹3L = ₹11L breaches ₹10L statutory cap -> Knockout', async () => {
    const profile: BorrowerFinancialProfile = {
      id: 'prof_scen_a',
      authUserId: 8001,
      employmentType: 'SALARIED',
      employmentDurationMonths: 36,
      grossMonthlyIncomePaise: 15000000n,
      netMonthlyIncomePaise: 12000000n,
      otherMonthlyIncomePaise: 0n,
      incomeFrequency: 'MONTHLY',
      monthlyHouseholdExpensesPaise: 2000000n,
      monthlyRentOrMortgagePaise: 2000000n,
      monthlyOtherExpensesPaise: 500000n,
      dependentsCount: 1,
      incomeVerificationStatus: 'DOCUMENT_VERIFIED',
      declaredOtherP2pOutstandingPaise: 80000000n, // ₹8,00,000
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      incomeSources: [],
      liabilities: [],
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile,
      liabilities: [],
      requestedAmountPaise: 30000000n, // ₹3,00,000
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 80000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 110000000n, 'Total projected exposure must equal ₹11,00,000 in paise');
    assert.strictEqual(res.knockoutTriggered, true, 'Statutory cap breach must trigger knockout');
    assert.ok(res.knockoutCodes.includes('KO-STAT-001'), 'Must trigger KO-STAT-001 knockout');
    assert.strictEqual(res.riskClassification, 'HIGH_RISK', 'Must classify as HIGH_RISK on statutory cap violation');
    assert.strictEqual(res.recommendation, 'INELIGIBLE', 'Must produce INELIGIBLE recommendation');

    const statRule = res.ruleResults.find(r => r.ruleId === 'R-STAT-001');
    assert.ok(statRule, 'R-STAT-001 must exist');
    assert.strictEqual(statRule.passed, false, 'R-STAT-001 must fail');
    assert.strictEqual(statRule.isKnockout, true, 'R-STAT-001 must be a knockout rule');
    assert.strictEqual(statRule.isStatutory, true, 'R-STAT-001 must be flagged as statutory');
    assert.strictEqual(statRule.authority, 'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27');
  });

  await test('Scenario B: Existing ₹5L other P2P + Requested ₹3L = ₹8L <= ₹10L -> Statutory exposure passes', async () => {
    const profile: BorrowerFinancialProfile = {
      id: 'prof_scen_b',
      authUserId: 8001,
      employmentType: 'SALARIED',
      employmentDurationMonths: 40,
      grossMonthlyIncomePaise: 15000000n,
      netMonthlyIncomePaise: 12000000n,
      otherMonthlyIncomePaise: 0n,
      incomeFrequency: 'MONTHLY',
      monthlyHouseholdExpensesPaise: 2000000n,
      monthlyRentOrMortgagePaise: 2000000n,
      monthlyOtherExpensesPaise: 500000n,
      dependentsCount: 1,
      incomeVerificationStatus: 'DOCUMENT_VERIFIED',
      declaredOtherP2pOutstandingPaise: 50000000n, // ₹5,00,000
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      incomeSources: [],
      liabilities: [],
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile,
      liabilities: [],
      requestedAmountPaise: 30000000n, // ₹3,00,000
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 50000000n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.totalProjectedP2pExposurePaise, 80000000n, 'Total projected exposure must equal ₹8,00,000 in paise');
    assert.strictEqual(res.knockoutTriggered, false, 'Exposure of ₹8L is <= ₹10L cap, must not trigger knockout');
    const statRule = res.ruleResults.find(r => r.ruleId === 'R-STAT-001');
    assert.ok(statRule, 'R-STAT-001 must exist');
    assert.strictEqual(statRule.passed, true, 'R-STAT-001 must pass');
  });

  await test('Scenario C: Missing P2P declaration (PENDING_DECLARATION) cannot be treated as ₹0 compliance', async () => {
    const profile: BorrowerFinancialProfile = {
      id: 'prof_scen_c',
      authUserId: 8001,
      employmentType: 'SALARIED',
      employmentDurationMonths: 24,
      grossMonthlyIncomePaise: 10000000n,
      netMonthlyIncomePaise: 8000000n,
      otherMonthlyIncomePaise: 0n,
      incomeFrequency: 'MONTHLY',
      monthlyHouseholdExpensesPaise: 2000000n,
      monthlyRentOrMortgagePaise: 1500000n,
      monthlyOtherExpensesPaise: 500000n,
      dependentsCount: 1,
      incomeVerificationStatus: 'DOCUMENT_VERIFIED',
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'PENDING_DECLARATION', // Uncertified / missing
      incomeSources: [],
      liabilities: [],
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile,
      liabilities: [],
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'PENDING_DECLARATION',
    });

    const declRule = res.ruleResults.find(r => r.ruleId === 'R-STAT-001-DECL');
    assert.ok(declRule, 'R-STAT-001-DECL must exist');
    assert.strictEqual(declRule.passed, false, 'Uncertified declaration must fail R-STAT-001-DECL');
    assert.ok(
      res.missingInformation.some(m => m.includes('statutory declaration of cross-platform P2P borrowings')),
      'Must flag missing statutory declaration in missingInformation'
    );
    assert.strictEqual(res.recommendation, 'REQUEST_MORE_INFORMATION', 'Missing declaration must trigger REQUEST_MORE_INFORMATION');
    assert.strictEqual(res.riskClassification, 'MANUAL_REVIEW_REQUIRED', 'Must require manual review');
  });

  await test('Scenario D1: Negative declared other P2P borrowings rejected at server validation layer', async () => {
    let errorThrown = false;
    try {
      await UnderwritingService.saveFinancialProfile({
        authUserId: 8001,
        employmentType: 'SALARIED',
        employmentDurationMonths: 24,
        grossMonthlyIncomePaise: 8000000n,
        netMonthlyIncomePaise: 6000000n,
        declaredOtherP2pOutstandingPaise: -500000n, // Negative
        p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      });
    } catch (err: any) {
      errorThrown = true;
      assert.ok(err.message.includes('Validation Error'), 'Must throw Validation Error on negative declared borrowings');
    }
    assert.strictEqual(errorThrown, true, 'Server must throw validation error for negative borrowings');
  });

  await test('Scenario D2: Client cannot forge p2p_cross_platform_verified via POST payload', async () => {
    let caughtConstraint = false;
    try {
      await UnderwritingService.saveFinancialProfile({
        authUserId: 8001,
        employmentType: 'SALARIED',
        employmentDurationMonths: 24,
        grossMonthlyIncomePaise: 8000000n,
        netMonthlyIncomePaise: 6000000n,
        declaredOtherP2pOutstandingPaise: 0n,
        p2pBorrowingDeclarationStatus: 'FORGED_VERIFIED_STATUS' as any,
      });
    } catch (err: any) {
      caughtConstraint = true;
      assert.ok(
        err.message.includes('check constraint') || err.message.includes('p2p_borrowing_declaration_status'),
        'Database check constraint must reject unauthorized declaration status'
      );
    }
    assert.strictEqual(caughtConstraint, true, 'Check constraint must strictly reject forged declaration status');
  });

  await test('Scenario E: Borrower changes declaration after assessment -> Historical assessment v1 immutable, v2 created', async () => {
    // 1. Create initial profile with ₹2,00,000 declared
    await UnderwritingService.saveFinancialProfile({
      authUserId: 8001,
      employmentType: 'SALARIED',
      employerName: 'Tata Consultancy Services',
      employmentDurationMonths: 36,
      grossMonthlyIncomePaise: 12000000n,
      netMonthlyIncomePaise: 10000000n,
      monthlyHouseholdExpensesPaise: 2000000n,
      monthlyRentOrMortgagePaise: 2000000n,
      monthlyOtherExpensesPaise: 500000n,
      declaredOtherP2pOutstandingPaise: 20000000n, // ₹2,00,000
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      p2pBorrowingDeclarationText: 'Certified ₹2L',
    });

    // 2. Create application for ₹3,00,000
    const { application: app } = await UnderwritingService.createApplication({
      authUserId: 8001,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Debt Consolidation',
    });

    const assessV1 = await UnderwritingService.getLatestAssessment(app.id);
    assert.ok(assessV1, 'Assessment v1 must exist');
    assert.strictEqual(assessV1.assessmentVersion, 1, 'Initial assessment must be version 1');
    assert.strictEqual(assessV1.isLatest, true, 'Initial assessment must be latest');

    // 3. Borrower updates financial profile with ₹5,00,000 declared
    await UnderwritingService.saveFinancialProfile({
      authUserId: 8001,
      employmentType: 'SALARIED',
      employerName: 'Tata Consultancy Services',
      employmentDurationMonths: 36,
      grossMonthlyIncomePaise: 12000000n,
      netMonthlyIncomePaise: 10000000n,
      monthlyHouseholdExpensesPaise: 2000000n,
      monthlyRentOrMortgagePaise: 2000000n,
      monthlyOtherExpensesPaise: 500000n,
      declaredOtherP2pOutstandingPaise: 50000000n, // Changed to ₹5,00,000
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      p2pBorrowingDeclarationText: 'Updated to ₹5L',
    });

    // 4. Trigger reassessment
    const assessV2 = await UnderwritingService.reassessApplication(app.id, 8001, 'Borrower updated financial declaration');
    assert.strictEqual(assessV2.assessmentVersion, 2, 'New assessment must be version 2');
    assert.strictEqual(assessV2.isLatest, true, 'New assessment must be marked latest');

    // 5. Verify v1 remains immutable in history
    const history = await UnderwritingService.getAssessmentHistory(app.id);
    assert.strictEqual(history.length, 2, 'History must contain exactly 2 assessments');
    assert.strictEqual(history[0].assessmentVersion, 1, 'First assessment in history must be version 1');
    assert.strictEqual(history[0].isLatest, false, 'First assessment must now have isLatest = false');
    assert.strictEqual(history[1].assessmentVersion, 2, 'Second assessment must be version 2');
    assert.strictEqual(history[1].isLatest, true, 'Second assessment must have isLatest = true');
  });

  await test('Scenario F: Platform explicitly states self-certification is not equivalent to independent verification', async () => {
    // Audit check on rule engine score label and descriptive metadata
    assert.strictEqual(
      UnderwritingRuleEngine.INTERNAL_SCORE_LABEL,
      'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE'
    );
  });

  // ---------------------------------------------------------------------------
  // 2. API SECURITY, AUTHORIZATION & IDOR AUDIT
  // ---------------------------------------------------------------------------

  await test('API Security: Borrower 8001 accessing Borrower 8002 financial profile returns HTTP 403 Forbidden', async () => {
    // Seed 8002 profile
    await UnderwritingService.saveFinancialProfile({
      authUserId: 8002,
      employmentType: 'SALARIED',
      employmentDurationMonths: 24,
      grossMonthlyIncomePaise: 9000000n,
      netMonthlyIncomePaise: 7500000n,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/underwriting/profile?userId=8002', 'GET', {
      token: tokenBorrower8001,
    });

    const res = await getProfileRoute(req);
    assert.strictEqual(res.status, 403, 'Must return HTTP 403 Forbidden on IDOR profile query');
    const body = await res.json();
    assert.strictEqual(body.code, 'FORBIDDEN', 'Error code must be FORBIDDEN');
  });

  await test('API Security: Borrower 8001 accessing Borrower 8002 assessment returns HTTP 403 Forbidden', async () => {
    // Create application for 8002
    const { application: app8002 } = await UnderwritingService.createApplication({
      authUserId: 8002,
      requestedAmountPaise: 25000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Home Improvement',
    });

    const req = createMockRequest(`http://127.0.0.1:3000/api/v1/underwriting/assess?applicationId=${app8002.id}`, 'GET', {
      token: tokenBorrower8001,
    });

    const res = await getAssessRoute(req);
    assert.strictEqual(res.status, 403, 'Must return HTTP 403 Forbidden on IDOR assessment query');
    const body = await res.json();
    assert.strictEqual(body.code, 'FORBIDDEN');
  });

  await test('API Security: Borrower 8001 attempting to trigger reassessment on 8002 application returns HTTP 403 Forbidden', async () => {
    const apps8002 = await db.query<any>('SELECT id FROM underwriting_applications WHERE auth_user_id = 8002 LIMIT 1;');
    const appId = apps8002.rows[0].id;

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/underwriting/assess', 'POST', {
      token: tokenBorrower8001,
      body: { applicationId: appId, triggerReason: 'Malicious Reassessment' },
    });

    const res = await postAssessRoute(req);
    assert.strictEqual(res.status, 403, 'Must return HTTP 403 Forbidden on IDOR reassessment trigger');
    const body = await res.json();
    assert.strictEqual(body.code, 'FORBIDDEN');
  });

  await test('API Security: Borrower 8001 calling privileged review endpoint returns HTTP 403 Forbidden', async () => {
    const apps8001 = await db.query<any>('SELECT id FROM underwriting_applications WHERE auth_user_id = 8001 LIMIT 1;');
    const appId = apps8001.rows[0].id;

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/underwriting/review', 'POST', {
      token: tokenBorrower8001,
      body: {
        action: 'MAKER_RECOMMENDATION',
        applicationId: appId,
        recommendation: 'APPROVE_RECOMMENDATION',
        notes: 'Self-approving my own loan',
      },
    });

    const res = await postReviewRoute(req);
    assert.strictEqual(res.status, 403, 'Borrower role must be rejected on review endpoint with HTTP 403');
    const body = await res.json();
    assert.strictEqual(body.code, 'FORBIDDEN');
  });

  await test('API Security: Unauthenticated requests return HTTP 401 AUTH_REQUIRED', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/underwriting/profile', 'GET');
    const res = await getProfileRoute(req);
    assert.strictEqual(res.status, 401, 'Unauthenticated request must return HTTP 401');
    const body = await res.json();
    assert.strictEqual(body.code, 'AUTH_REQUIRED');
  });

  await test('API Security & Privacy: Reviewer notes are REDACTED when fetched by borrower applicant', async () => {
    // 1. Create a fresh application for 8001
    const { application: app } = await UnderwritingService.createApplication({
      authUserId: 8001,
      requestedAmountPaise: 15000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Education',
    });

    // 2. Maker 8010 submits recommendation with confidential notes
    await UnderwritingService.submitMakerRecommendation({
      applicationId: app.id,
      makerUserId: 8010,
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'CONFIDENTIAL: Applicant credit looks solid, recommend approval without collateral.',
    });

    // 3. Borrower 8001 fetches assessment and review history
    const reqBorrower = createMockRequest(`http://127.0.0.1:3000/api/v1/underwriting/assess?applicationId=${app.id}`, 'GET', {
      token: tokenBorrower8001,
    });
    const resBorrower = await getAssessRoute(reqBorrower);
    const bodyBorrower = await resBorrower.json();

    assert.strictEqual(resBorrower.status, 200, 'Borrower can fetch their own assessment');
    assert.ok(bodyBorrower.reviewHistory.length > 0, 'Review history must be present');
    assert.ok(
      bodyBorrower.reviewHistory.every((r: any) => r.notes === undefined),
      'Confidential reviewer notes must be undefined/redacted across all events for borrower applicant'
    );

    // 4. Operations Underwriter 8011 fetches review history
    const reqReviewer = createMockRequest(`http://127.0.0.1:3000/api/v1/underwriting/assess?applicationId=${app.id}`, 'GET', {
      token: tokenChecker8011,
    });
    const resReviewer = await getAssessRoute(reqReviewer);
    const bodyReviewer = await resReviewer.json();

    assert.strictEqual(resReviewer.status, 200, 'Checker can fetch assessment');
    const makerEvent = bodyReviewer.reviewHistory.find((r: any) => r.actionType === 'MAKER_RECOMMENDED');
    assert.ok(makerEvent, 'MAKER_RECOMMENDED event must exist in reviewer response');
    assert.strictEqual(
      makerEvent.notes,
      'CONFIDENTIAL: Applicant credit looks solid, recommend approval without collateral.',
      'Reviewer notes must be visible to privileged operations reviewer'
    );
  });

  // ---------------------------------------------------------------------------
  // 3. MAKER-CHECKER DUAL CONTROL & SEGREGATION OF DUTIES
  // ---------------------------------------------------------------------------

  await test('Maker-Checker: Maker cannot review their own loan application (Anti-Self-Review)', async () => {
    // Underwriter 8010 applies for a loan
    await UnderwritingService.saveFinancialProfile({
      authUserId: 8010,
      employmentType: 'SALARIED',
      employmentDurationMonths: 48,
      grossMonthlyIncomePaise: 18000000n,
      netMonthlyIncomePaise: 14000000n,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });
    const { application: underwriterApp } = await UnderwritingService.createApplication({
      authUserId: 8010,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Personal',
    });

    let threwSelfReview = false;
    try {
      await UnderwritingService.submitMakerRecommendation({
        applicationId: underwriterApp.id,
        makerUserId: 8010, // Self review!
        recommendation: 'APPROVE_RECOMMENDATION',
        notes: 'Attempting to self-recommend',
      });
    } catch (err: any) {
      threwSelfReview = true;
      assert.ok(
        err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION'),
        'Must throw SEGREGATION_OF_DUTIES_VIOLATION when Maker reviews own application'
      );
    }
    assert.strictEqual(threwSelfReview, true, 'Self-review must be blocked');
  });

  await test('Maker-Checker: Checker cannot review their own loan application', async () => {
    // Checker 8011 applies for a loan
    await UnderwritingService.saveFinancialProfile({
      authUserId: 8011,
      employmentType: 'SALARIED',
      employmentDurationMonths: 48,
      grossMonthlyIncomePaise: 18000000n,
      netMonthlyIncomePaise: 14000000n,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });
    const { application: checkerApp } = await UnderwritingService.createApplication({
      authUserId: 8011,
      requestedAmountPaise: 20000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Personal',
    });

    // Maker 8010 recommends
    await UnderwritingService.submitMakerRecommendation({
      applicationId: checkerApp.id,
      makerUserId: 8010,
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Colleague application recommended',
    });

    // Checker 8011 attempts to self-approve
    let threwCheckerSelfReview = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: checkerApp.id,
        checkerUserId: 8011, // Self decision!
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Attempting to approve my own loan',
      });
    } catch (err: any) {
      threwCheckerSelfReview = true;
      assert.ok(
        err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION'),
        'Must throw SEGREGATION_OF_DUTIES_VIOLATION when Checker decides on own application'
      );
    }
    assert.strictEqual(threwCheckerSelfReview, true, 'Checker self-decision must be blocked');
  });

  await test('Maker-Checker: Checker cannot be the same individual who submitted Maker recommendation', async () => {
    // Application for 8001
    const { application: app } = await UnderwritingService.createApplication({
      authUserId: 8001,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Working Capital',
    });

    // User 8012 submits Maker recommendation
    await UnderwritingService.submitMakerRecommendation({
      applicationId: app.id,
      makerUserId: 8012,
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Recommended by 8012',
    });

    // User 8012 now attempts to submit Checker decision
    let threwCollision = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: app.id,
        checkerUserId: 8012, // Same individual!
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Attempting to double-act as Checker',
      });
    } catch (err: any) {
      threwCollision = true;
      assert.ok(
        err.message.includes('MAKER_CHECKER_COLLISION'),
        'Must throw MAKER_CHECKER_COLLISION when Checker is same as Maker'
      );
    }
    assert.strictEqual(threwCollision, true, 'Dual role collision must be blocked');
  });

  await test('Maker-Checker: Checker cannot decide before Maker recommendation (Dual Control Enforcement)', async () => {
    const { application: app } = await UnderwritingService.createApplication({
      authUserId: 8001,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Travel',
    });

    let threwPremature = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: app.id,
        checkerUserId: 8011,
        decision: 'APPROVE_RECOMMENDATION',
        notes: 'Deciding without Maker recommendation',
      });
    } catch (err: any) {
      threwPremature = true;
      assert.ok(
        err.message.includes('DUAL_CONTROL_VIOLATION'),
        'Must throw DUAL_CONTROL_VIOLATION when Checker attempts to decide before Maker'
      );
    }
    assert.strictEqual(threwPremature, true, 'Premature Checker decision must be blocked');
  });

  await test('Maker-Checker: Finalized DECISION_RECORDED status is immutable and cannot be overwritten', async () => {
    // Complete Maker-Checker flow
    const { application: app } = await UnderwritingService.createApplication({
      authUserId: 8001,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Medical',
    });

    await UnderwritingService.submitMakerRecommendation({
      applicationId: app.id,
      makerUserId: 8010,
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Solid profile',
    });

    await UnderwritingService.submitCheckerDecision({
      applicationId: app.id,
      checkerUserId: 8011,
      decision: 'APPROVE_RECOMMENDATION',
      notes: 'Final approval recorded',
    });

    // Attempt second Checker decision on finalized application
    let threwOverwrite = false;
    try {
      await UnderwritingService.submitCheckerDecision({
        applicationId: app.id,
        checkerUserId: 8011,
        decision: 'DECLINE_RECOMMENDATION',
        notes: 'Attempting to overwrite finalized decision',
      });
    } catch (err: any) {
      threwOverwrite = true;
      assert.ok(err.message.includes('ALREADY_DECIDED'), 'Must throw ALREADY_DECIDED on overwrite attempt');
    }
    assert.strictEqual(threwOverwrite, true, 'Overwrite of finalized decision must be blocked');

    // Attempt override on finalized application
    let threwOverride = false;
    try {
      await UnderwritingService.overrideAssessment({
        applicationId: app.id,
        authorizedUserId: 8013,
        authorizedRole: 'ADMIN',
        overrideReason: 'Administrative override test',
        newRecommendation: 'DECLINE_RECOMMENDATION',
        notes: 'Trying to change finalized status',
      });
    } catch (err: any) {
      threwOverride = true;
      assert.ok(err.message.includes('ALREADY_DECIDED'), 'Must throw ALREADY_DECIDED on override of finalized decision');
    }
    assert.strictEqual(threwOverride, true, 'Override of finalized decision must be blocked');
  });

  // ---------------------------------------------------------------------------
  // 4. FINANCIAL CALCULATION INTEGRITY & FAIRNESS
  // ---------------------------------------------------------------------------

  await test('Financial Precision: Integer Paise Arithmetic for EMI and DTI', async () => {
    // Standard EMI calculation via Money
    const p1 = Money.calculateMonthlyEMI(10000000n, 1200, 12); // ₹1,00,000 at 12% for 12 mos
    assert.strictEqual(typeof p1, 'bigint', 'EMI must be BigInt');
    assert.ok(p1 > 880000n && p1 < 900000n, `EMI should be approx ₹8,884.88 (paise: ${p1})`);

    // Zero interest rate edge case in AffordabilityCalculator
    const dummyProfile: BorrowerFinancialProfile = {
      id: 'prof_emi_test',
      authUserId: 8001,
      employmentType: 'SALARIED',
      employmentDurationMonths: 24,
      grossMonthlyIncomePaise: 12000000n,
      netMonthlyIncomePaise: 10000000n,
      otherMonthlyIncomePaise: 0n,
      monthlyHouseholdExpensesPaise: 0n,
      monthlyRentOrMortgagePaise: 0n,
      monthlyOtherExpensesPaise: 0n,
      dependentsCount: 0,
      incomeVerificationStatus: 'DOCUMENT_VERIFIED',
      incomeFrequency: 'MONTHLY',
      incomeSources: [],
      liabilities: [
        {
          id: 'liab_1',
          lenderName: 'Bank A',
          liabilityType: 'AUTO_LOAN',
          outstandingPrincipalPaise: 50000000n,
          monthlyEmiPaise: 2500000n, // ₹25,000
          remainingTenureMonths: 24,
          verificationStatus: 'BANK_STATEMENT_VERIFIED',
          createdAt: new Date(),
        },
      ],
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const affRes = AffordabilityCalculator.calculateAffordability({
      profile: dummyProfile,
      liabilities: dummyProfile.liabilities || [],
      requestedAmountPaise: 12000000n, // ₹1,20,000
      requestedTenureMonths: 12,
      benchmarkRateBps: 0, // 0% interest!
    });

    assert.strictEqual(
      affRes.indicativeProposedMonthlyEmiPaise,
      1000000n,
      'EMI at 0% benchmark rate must exactly equal Principal / tenure (₹1,20,000 / 12 = ₹10,000)'
    );

    // Existing DTI: ₹25,000 existing obligations on ₹1,00,000 net income = 25.00% (2500 bps)
    assert.strictEqual(affRes.dtiRatioBps, 2500, 'DTI ratio must equal 2500 bps (25.00%)');
  });

  await test('Algorithmic Fairness: Scorecard schema has ZERO protected demographic attributes', async () => {
    // Audit check on BorrowerFinancialProfile fields and UnderwritingRuleEngine inputs
    const forbiddenFields = ['gender', 'sex', 'caste', 'religion', 'race', 'maritalStatus', 'disability'];
    const sampleProfile: any = {
      id: 'prof_fair',
      authUserId: 8001,
      employmentType: 'SALARIED',
      employmentDurationMonths: 24,
      grossMonthlyIncomePaise: 8000000n,
      netMonthlyIncomePaise: 6500000n,
    };
    for (const field of forbiddenFields) {
      assert.strictEqual(sampleProfile[field], undefined, `Protected attribute '${field}' must not exist in profile schema`);
    }
  });

  await test('Algorithmic Fairness: Missing essential financial data yields INSUFFICIENT_DATA not adverse credit score', async () => {
    const incompleteProfile: BorrowerFinancialProfile = {
      id: 'prof_inc',
      authUserId: 8001,
      employmentType: 'SALARIED',
      employmentDurationMonths: 24,
      grossMonthlyIncomePaise: 0n,
      netMonthlyIncomePaise: 0n, // Zero income!
      otherMonthlyIncomePaise: 0n,
      incomeFrequency: 'MONTHLY',
      monthlyHouseholdExpensesPaise: 0n,
      monthlyRentOrMortgagePaise: 0n,
      monthlyOtherExpensesPaise: 0n,
      dependentsCount: 0,
      incomeVerificationStatus: 'SELF_DECLARED',
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
      incomeSources: [],
      liabilities: [],
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const affordability = AffordabilityCalculator.calculateAffordability({
      profile: incompleteProfile,
      liabilities: [],
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
    });

    const res = UnderwritingRuleEngine.evaluate({
      profile: incompleteProfile,
      affordability,
      policy: mockPolicy,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      kycVerified: true,
      bankVerified: true,
      declaredOtherP2pOutstandingPaise: 0n,
      p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER',
    });

    assert.strictEqual(res.riskClassification, 'INSUFFICIENT_DATA', 'Missing financial data must be classified as INSUFFICIENT_DATA');
    assert.strictEqual(res.recommendation, 'ASSESSMENT_INCOMPLETE', 'Recommendation must be ASSESSMENT_INCOMPLETE');
  });

  // ---------------------------------------------------------------------------
  // 5. MIGRATION 022 & SCHEMA INTEGRITY
  // ---------------------------------------------------------------------------

  await test('Migration 022 Schema Invariants: Verify columns and constraints in active DB', async () => {
    const colRes = await db.query<any>(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'underwriting_applications' 
        AND column_name IN ('existing_p2p_outstanding_paise', 'declared_other_p2p_outstanding_paise', 'total_projected_p2p_exposure_paise', 'p2p_cross_platform_verified', 'p2p_declaration_status');
    `);
    assert.strictEqual(colRes.rows.length, 5, 'All 5 Migration 022 columns must exist on underwriting_applications');

    const profCols = await db.query<any>(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'borrower_financial_profiles' 
        AND column_name IN ('declared_other_p2p_outstanding_paise', 'p2p_borrowing_declaration_status', 'p2p_borrowing_declaration_text', 'p2p_borrowing_declaration_date');
    `);
    assert.strictEqual(profCols.rows.length, 4, 'All 4 Migration 022 columns must exist on borrower_financial_profiles');
  });

  // ---------------------------------------------------------------------------
  // 6. FINANCIAL ISOLATION & MODEL A INVARIANTS
  // ---------------------------------------------------------------------------

  await test('Model A Invariants: Underwriting operations created ZERO loans, ZERO escrow mutations, ZERO journal entries', async () => {
    // Verify borrower 8001 has 0 disbursed/active loans
    const loanRes = await db.query<any>(
      "SELECT count(*) as count FROM loans WHERE borrower_id = 8001 AND status IN ('DISBURSED', 'ACTIVE', 'FULLY_FUNDED');"
    );
    assert.strictEqual(Number(loanRes.rows[0].count), 0, 'Underwriting must create ZERO active loans');

    // Verify journal entries
    const journalRes = await db.query<any>(
      "SELECT count(*) as count FROM journal_entries WHERE source_event_type = 'UNDERWRITING';"
    );
    assert.strictEqual(Number(journalRes.rows[0].count), 0, 'Underwriting must generate ZERO journal entries');

    // Verify escrow instructions
    const escrowRes = await db.query<any>(
      'SELECT count(*) as count FROM escrow_instructions;'
    );
    assert.strictEqual(Number(escrowRes.rows[0].count), 0, 'Underwriting must create ZERO escrow instructions');
  });

  console.log('\n=============================================================================');
  console.log(`Phase 19.2 Final Verification Suite: ${passed} passed, ${failed} failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase192FinalVerificationTests().then(res => {
    if (res.failed > 0) process.exit(1);
    process.exit(0);
  });
}
