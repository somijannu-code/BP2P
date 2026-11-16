// =============================================================================
// Loan Pricing, APR & Key Fact Statement Automated Test Suite
// Verifies: Reducing balance calculations, fee deductions, APR, and statutory disclosures
// =============================================================================

import { LoanPricingService } from '../../src/lib/pricing/pricing';

export async function runPricingTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Loan Pricing & KFS Disclosures Tests ---');

  // Test 1: Pricing Calculation for ₹50,000 @ 13.50% for 24 Months (Grade A)
  try {
    const pricing = LoanPricingService.calculatePricing(5000000n, 1350, 24);

    assert(pricing.principalAmountPaise === 5000000n, 'Principal is 5,000,000 paise (₹50,000)');
    assert(pricing.monthlyEmiPaise > 0n, `Monthly EMI is ${pricing.monthlyEmiPaise} paise`);
    assert(pricing.totalRepaymentPaise === pricing.monthlyEmiPaise * 24n, 'Total repayment equals 24 * monthly EMI');
    assert(pricing.totalInterestPaise === pricing.totalRepaymentPaise - 5000000n, 'Total interest equals repayment minus principal');

    // Platform fee: 200 bps (₹1,000) + 18% GST (₹180) = ₹1,180 (118,000 paise)
    assert(pricing.upfrontPlatformFeePaise === 118000n, `Upfront platform fee is ₹1,180 (118,000 paise): got ${pricing.upfrontPlatformFeePaise}`);
    assert(pricing.netDisbursementPaise === 5000000n - 118000n, 'Net disbursement is ₹48,820');
    assert(pricing.annualPercentageRateBps > 1350, `APR (${pricing.annualPercentageRateBps} bps) exceeds nominal rate (1350 bps) due to fees`);
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Standardized Key Fact Statement (KFS)
  try {
    const kfs = LoanPricingService.generateKeyFactStatement(
      101n,
      'BL-7712',
      'GRADE_A',
      5000000n,
      1350,
      24
    );

    assert(kfs.borrowerCode === 'BL-7712', 'KFS has anonymized borrower code BL-7712');
    assert(kfs.riskGrade === 'GRADE_A', 'KFS risk grade is GRADE_A');
    assert(kfs.coolingOffPeriodDays === 3, 'KFS specifies statutory 3-day cooling-off period');
    assert(kfs.statutoryWarnings.length >= 4, 'KFS contains at least 4 statutory risk notices');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Statutory Non-Dismissible Risk Disclosures
  try {
    const warnings = LoanPricingService.getStatutoryLenderDisclosures();
    const joined = warnings.join(' ');
    assert(joined.includes('unsecured marketplace'), 'Discloses unsecured nature of P2P loans');
    assert(joined.includes('guarantee'), 'Discloses zero government or platform guarantee');
    assert(joined.includes('lose partial or entire principal'), 'Discloses potential loss of principal');
    assert(joined.includes('DICGC'), 'Discloses lack of DICGC insurance');
    assert(joined.includes('does not assure or guarantee any fixed return'), 'Discloses zero fixed return guarantee');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  return { passed, failed, errors };
}
