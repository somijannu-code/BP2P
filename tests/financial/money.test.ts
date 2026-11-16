// =============================================================================
// Financial Precision & Money Model Automated Test Suite
// Verifies: BigInt Paise calculations, reducing balance EMI, and zero-residual allocations
// =============================================================================

import { Money } from '../../src/lib/financial/money';

export async function runMoneyTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Financial Money Model Tests ---');

  // Test 1: Rupee to Paise Conversion
  try {
    const p1 = Money.fromRupees('1000.50');
    assert(p1 === 100050n, 'Convert ₹1,000.50 to 100050 paise');

    const p2 = Money.fromRupees('50000.00');
    assert(p2 === 5000000n, 'Convert ₹50,000.00 to 5,000,000 paise');

    const p3 = Money.fromRupees(100.25);
    assert(p3 === 10025n, 'Convert numeric 100.25 to 10025 paise');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Formatting to Indian Currency String
  try {
    const s1 = Money.toRupeesString(100050n);
    assert(s1 === '₹1,000.50', 'Format 100050 paise to ₹1,000.50');

    const s2 = Money.toRupeesString(10000000n);
    assert(s2 === '₹1,00,000.00', 'Format 10,000,000 paise to Indian ₹1,00,000.00');

    const s3 = Money.toRupeesString(500000000n);
    assert(s3 === '₹50,00,000.00', 'Format 500,000,000 paise to ₹50,00,000.00');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Reducing Balance Monthly EMI Calculation
  try {
    // ₹1,00,000 (10,000,000 paise) at 12.00% p.a. (1200 bps) for 12 months
    const emi1 = Money.calculateMonthlyEMI(10000000n, 1200, 12);
    // Standard EMI formula: 100,000 * 0.01 * (1.01)^12 / ((1.01)^12 - 1) = ₹8,884.88 -> 888488 paise
    assert(emi1 >= 888400n && emi1 <= 888600n, `Monthly EMI for ₹1L @ 12% for 12M: ${emi1} paise (expected ~888488)`);

    // ₹50,000 at 18.00% p.a. for 24 months
    const emi2 = Money.calculateMonthlyEMI(5000000n, 1800, 24);
    assert(emi2 >= 249000n && emi2 <= 250500n, `Monthly EMI for ₹50k @ 18% for 24M: ${emi2} paise (expected ~249621)`);
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Reducing Balance Amortization Schedule Invariant (Zero Residual Loss)
  try {
    const principal = 10000000n; // ₹1,00,000
    const schedule = Money.generateAmortizationSchedule(principal, 1350, 24); // 13.5% for 24M

    assert(schedule.length === 24, 'Amortization schedule has exactly 24 monthly installments');

    const totalPrincipalSum = schedule.reduce((sum, inst) => sum + inst.principalDuePaise, 0n);
    assert(
      totalPrincipalSum === principal,
      `Sum of all principal schedule legs (${totalPrincipalSum} paise) === Disbursed principal (${principal} paise)`
    );

    const lastInstallment = schedule[23];
    assert(lastInstallment.remainingPrincipalPaise === 0n, 'Remaining principal post 24th payment is exactly 0 paise');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 5: Largest Remainder Method Pro-Rata Distribution
  try {
    // Divide ₹1,000 (100000 paise) across 3 lenders with equal weights
    const splits1 = Money.distributeProRata(100000n, [1n, 1n, 1n]);
    assert(splits1.length === 3, 'Split into 3 allocations');
    assert(splits1[0] === 33334n, `Lender 1 receives 33334 paise (absorbed remainder): ${splits1[0]}`);
    assert(splits1[1] === 33333n, `Lender 2 receives 33333 paise: ${splits1[1]}`);
    assert(splits1[2] === 33333n, `Lender 3 receives 33333 paise: ${splits1[2]}`);
    const sum1 = splits1.reduce((a, b) => a + b, 0n);
    assert(sum1 === 100000n, 'Sum of allocations exactly equals 100,000 paise (0 residual drift)');

    // Unequal weights: ₹50,000 loan split as ₹20k, ₹15k, ₹15k receiving a ₹2,500 EMI payment
    const splits2 = Money.distributeProRata(250000n, [20000n, 15000n, 15000n]);
    // 20/50 = 40% -> ₹1,000 (100000 paise)
    // 15/50 = 30% -> ₹750 (75000 paise)
    // 15/50 = 30% -> ₹750 (75000 paise)
    assert(splits2[0] === 100000n, 'Lender A receives exactly 40% (100,000 paise)');
    assert(splits2[1] === 75000n, 'Lender B receives exactly 30% (75,000 paise)');
    assert(splits2[2] === 75000n, 'Lender C receives exactly 30% (75,000 paise)');
    const sum2 = splits2.reduce((a, b) => a + b, 0n);
    assert(sum2 === 250000n, 'Total distributed equals 250,000 paise');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  return { passed, failed, errors };
}
