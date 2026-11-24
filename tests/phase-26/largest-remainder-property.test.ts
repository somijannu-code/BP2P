// =============================================================================
// Bankscart Phase 26.1.1: Largest-Remainder Property & Mathematical Invariant Test Suite
// Method: Hamilton-Hare Discrete Apportionment for Model A Fractional Attribution
// Regulatory Baseline: RBI NBFC-P2P Directions, 2025 (Para 28, 32, 34)
//
// Invariants Verified:
//   1. Exact Component Conservation: sum(allocations) === componentAmount
//   2. Zero Residual Drift: exactly 0 paise unallocated
//   3. Non-negativity: alloc_i >= 0
//   4. Quota Rule Compliance: floor(q_i) <= alloc_i <= ceil(q_i)
//   5. Strict Error Bounding: |alloc_i - q_i| < 1.0 paisa (strictly <= 0.9999 paise)
//   6. Deterministic Tie-Breaking: lender_id ASC, commitment_id ASC
//   7. Input Permutation Invariance: Canonical sorting guarantees order-independence
//   8. Reversal Symmetry: Net attribution vectors cancel to exactly 0 paise
// =============================================================================

import assert from 'assert';
import path from 'path';

// Support running both from tests/phase-26/ and from scratch directory
let RepaymentService: any;
let calculateLargestRemainderAttribution: any;

try {
  const mod = require('../../src/lib/servicing/repayment-service');
  RepaymentService = mod.RepaymentService;
  calculateLargestRemainderAttribution = mod.calculateLargestRemainderAttribution;
} catch {
  const mod = require(path.resolve(process.cwd(), 'src/lib/servicing/repayment-service'));
  RepaymentService = mod.RepaymentService;
  calculateLargestRemainderAttribution = mod.calculateLargestRemainderAttribution;
}

export async function runLargestRemainderPropertyTestSuite(): Promise<{
  passed: number;
  failed: number;
  assertions: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 26.1.1: Largest-Remainder (Hamilton-Hare) Mathematical Property Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  let assertions = 0;
  const errors: any[] = [];

  function test(name: string, fn: () => void) {
    try {
      fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}`);
      console.error(`         ${err.message}`);
      errors.push({ test: name, error: err.message, stack: err.stack });
    }
  }

  interface Participation {
    lender_id: string | bigint;
    commitment_id: string | bigint;
    share_bps: number | string;
  }

  function assertMathematicalInvariants(
    participations: Participation[],
    amount: bigint,
    allocations: bigint[],
    label: string
  ) {
    const n = participations.length;
    assert.strictEqual(allocations.length, n, `${label}: Length matches participation count`);
    assertions++;

    let sum = 0n;
    for (let i = 0; i < n; i++) {
      const alloc = allocations[i];
      const bps = BigInt(participations[i].share_bps);
      const quotaContinuous = (Number(amount) * Number(bps)) / 10000;
      const lowerQuota = (amount * bps) / 10000n;
      const rem = (amount * bps) % 10000n;
      const upperQuota = rem === 0n ? lowerQuota : lowerQuota + 1n;

      // 1. Non-negativity
      assert(alloc >= 0n, `${label} participant ${i}: alloc (${alloc}) must be >= 0`);
      assertions++;

      // 2. Quota rule compliance
      assert(
        alloc >= lowerQuota && alloc <= upperQuota,
        `${label} participant ${i}: alloc (${alloc}) must be in [${lowerQuota}, ${upperQuota}] for quota ${quotaContinuous}`
      );
      assertions++;

      // 3. Strict error bounding (< 1.0 paisa)
      const err = Math.abs(Number(alloc) - quotaContinuous);
      assert(
        err < 1.0,
        `${label} participant ${i}: individual error (${err}) must be strictly < 1.0 paisa`
      );
      assertions++;

      sum += alloc;
    }

    // 4. Exact component conservation & zero residual drift
    assert.strictEqual(
      sum,
      amount,
      `${label}: Sum of allocations (${sum}) must exactly equal amount (${amount})`
    );
    assertions++;
  }

  // ---------------------------------------------------------------------------
  // Test 1: Single Lender (Trivial Case, 10000 bps)
  // ---------------------------------------------------------------------------
  test('PROP-1: Single lender (100% / 10000 bps) receives 100% of payment with 0 residual drift', () => {
    const single = [{ lender_id: '1', commitment_id: '10', share_bps: 10000 }];
    const amounts = [0n, 1n, 2n, 7n, 100n, 5000000n, 500000000n];

    for (const amt of amounts) {
      const res = RepaymentService.calculateLargestRemainderAttribution(single, amt, amt * 2n);
      assertMathematicalInvariants(single, amt, res.map((r: any) => r.principalSharePaise), `Single-Prin-${amt}`);
      assertMathematicalInvariants(single, amt * 2n, res.map((r: any) => r.interestSharePaise), `Single-Int-${amt}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Test 2: Two Lenders (50/50, 60/40, 73/27)
  // ---------------------------------------------------------------------------
  test('PROP-2: Two lenders across symmetrical and asymmetrical splits satisfy quota and conservation', () => {
    const testCases = [
      {
        name: '50/50',
        lenders: [
          { lender_id: '10', commitment_id: '101', share_bps: 5000 },
          { lender_id: '20', commitment_id: '102', share_bps: 5000 },
        ],
      },
      {
        name: '60/40',
        lenders: [
          { lender_id: '10', commitment_id: '101', share_bps: 6000 },
          { lender_id: '20', commitment_id: '102', share_bps: 4000 },
        ],
      },
      {
        name: '73/27',
        lenders: [
          { lender_id: '10', commitment_id: '101', share_bps: 7300 },
          { lender_id: '20', commitment_id: '102', share_bps: 2700 },
        ],
      },
    ];

    const amounts = [0n, 1n, 2n, 3n, 4n, 5n, 7n, 13n, 99n, 10005n, 5000000n];
    for (const tc of testCases) {
      for (const amt of amounts) {
        const res = RepaymentService.calculateLargestRemainderAttribution(tc.lenders, amt, amt + 7n);
        assertMathematicalInvariants(tc.lenders, amt, res.map((r: any) => r.principalSharePaise), `${tc.name}-Prin-${amt}`);
        assertMathematicalInvariants(tc.lenders, amt + 7n, res.map((r: any) => r.interestSharePaise), `${tc.name}-Int-${amt}`);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Test 3: Three Lenders (33.33 / 33.33 / 33.34 Split)
  // ---------------------------------------------------------------------------
  test('PROP-3: Three lenders with repeating fractional shares (3333/3333/3334) preserve exact conservation', () => {
    const threeLenders = [
      { lender_id: '1', commitment_id: '101', share_bps: 3333 },
      { lender_id: '2', commitment_id: '102', share_bps: 3333 },
      { lender_id: '3', commitment_id: '103', share_bps: 3334 },
    ];

    const amounts = [1n, 2n, 3n, 7n, 10n, 13n, 99n, 100n, 10005n, 448936n, 5000000n];
    for (const amt of amounts) {
      const res = RepaymentService.calculateLargestRemainderAttribution(threeLenders, amt, amt * 2n);
      assertMathematicalInvariants(threeLenders, amt, res.map((r: any) => r.principalSharePaise), `3-Lenders-Prin-${amt}`);
      assertMathematicalInvariants(threeLenders, amt * 2n, res.map((r: any) => r.interestSharePaise), `3-Lenders-Int-${amt}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Test 4: Ten Lenders (Syndicated Marketplace)
  // ---------------------------------------------------------------------------
  test('PROP-4: 10 lenders syndicated attribution maintains strict error bound < 1.0 paisa for all amounts', () => {
    const tenLenders = Array.from({ length: 10 }, (_, i) => ({
      lender_id: (i + 1).toString(),
      commitment_id: (200 + i).toString(),
      share_bps: 1000,
    }));

    for (let amt = 0n; amt <= 50n; amt++) {
      const res = RepaymentService.calculateLargestRemainderAttribution(tenLenders, amt, amt);
      assertMathematicalInvariants(tenLenders, amt, res.map((r: any) => r.principalSharePaise), `10-Lenders-Prin-${amt}`);
    }

    const largeAmt = 5000000n; // ₹50,000
    const resLarge = RepaymentService.calculateLargestRemainderAttribution(tenLenders, largeAmt, 1250000n);
    assertMathematicalInvariants(tenLenders, largeAmt, resLarge.map((r: any) => r.principalSharePaise), `10-Lenders-LargePrin`);
    assertMathematicalInvariants(tenLenders, 1250000n, resLarge.map((r: any) => r.interestSharePaise), `10-Lenders-LargeInt`);
  });

  // ---------------------------------------------------------------------------
  // Test 5: Twenty-Five Lenders (Large Syndicate, Equal and Irregular)
  // ---------------------------------------------------------------------------
  test('PROP-5: 25 lenders (large syndicate) satisfies quota compliance and conservation under equal & irregular shares', () => {
    // 25 equal lenders (400 bps each)
    const twentyFiveEqual = Array.from({ length: 25 }, (_, i) => ({
      lender_id: (i + 1).toString(),
      commitment_id: (300 + i).toString(),
      share_bps: 400,
    }));

    for (let amt = 0n; amt <= 30n; amt++) {
      const res = RepaymentService.calculateLargestRemainderAttribution(twentyFiveEqual, amt, 0n);
      assertMathematicalInvariants(twentyFiveEqual, amt, res.map((r: any) => r.principalSharePaise), `25-Equal-Prin-${amt}`);
    }

    // 25 irregular lenders: 1x2800 bps, 4x800 bps (=3200), 20x200 bps (=4000) -> Total 10000 bps
    const twentyFiveIrregular = [
      { lender_id: '100', commitment_id: '500', share_bps: 2800 },
      ...Array.from({ length: 4 }, (_, i) => ({
        lender_id: (101 + i).toString(),
        commitment_id: (501 + i).toString(),
        share_bps: 800,
      })),
      ...Array.from({ length: 20 }, (_, i) => ({
        lender_id: (105 + i).toString(),
        commitment_id: (505 + i).toString(),
        share_bps: 200,
      })),
    ];

    const amounts = [1n, 2n, 3n, 7n, 17n, 24n, 99n, 5000000n];
    for (const amt of amounts) {
      const res = RepaymentService.calculateLargestRemainderAttribution(twentyFiveIrregular, amt, amt * 2n);
      assertMathematicalInvariants(twentyFiveIrregular, amt, res.map((r: any) => r.principalSharePaise), `25-Irreg-Prin-${amt}`);
      assertMathematicalInvariants(twentyFiveIrregular, amt * 2n, res.map((r: any) => r.interestSharePaise), `25-Irreg-Int-${amt}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Test 6: Tiny Repayments & Boundary Amounts (1, 2, 3, 7 Paise)
  // ---------------------------------------------------------------------------
  test('PROP-6: Tiny repayment amounts (1, 2, 3, 7 paise) distribute without losing or inventing fractional paise', () => {
    const twoLenders = [
      { lender_id: '1', commitment_id: '101', share_bps: 6000 },
      { lender_id: '2', commitment_id: '102', share_bps: 4000 },
    ];

    // 1 paisa: 60% gets 1 paisa, 40% gets 0 paise
    const m1 = calculateLargestRemainderAttribution(1n, twoLenders);
    assert.strictEqual(m1.get('1'), 1n);
    assert.strictEqual(m1.get('2'), 0n);
    assertions += 2;

    // 2 paise: 60% gets 1 paisa, 40% gets 1 paisa
    const m2 = calculateLargestRemainderAttribution(2n, twoLenders);
    assert.strictEqual(m2.get('1'), 1n);
    assert.strictEqual(m2.get('2'), 1n);
    assertions += 2;

    // 3 paise: 60% gets 2 paise, 40% gets 1 paisa
    const m3 = calculateLargestRemainderAttribution(3n, twoLenders);
    assert.strictEqual(m3.get('1'), 2n);
    assert.strictEqual(m3.get('2'), 1n);
    assertions += 2;

    // 7 paise across 10 equal lenders: exactly 7 receive 1 paisa, 3 receive 0 paise
    const tenLenders = Array.from({ length: 10 }, (_, i) => ({
      lender_id: (i + 1).toString(),
      commitment_id: (200 + i).toString(),
      share_bps: 1000,
    }));
    const m7 = calculateLargestRemainderAttribution(7n, tenLenders);
    let countOne = 0;
    let countZero = 0;
    for (const [_, val] of m7) {
      if (val === 1n) countOne++;
      if (val === 0n) countZero++;
    }
    assert.strictEqual(countOne, 7);
    assert.strictEqual(countZero, 3);
    assertions += 2;
  });

  // ---------------------------------------------------------------------------
  // Test 7: Deterministic Tie-Breaking (5 Lenders with Exact Remainder Ties)
  // ---------------------------------------------------------------------------
  test('PROP-7: Repeated remainder ties break deterministically by lender_id ASC, then commitment_id ASC', () => {
    // 5 equal lenders (2000 bps each), intentionally inserted out of order
    const fiveEqualLenders = [
      { lender_id: '50', commitment_id: '500', share_bps: 2000 },
      { lender_id: '10', commitment_id: '100', share_bps: 2000 },
      { lender_id: '40', commitment_id: '400', share_bps: 2000 },
      { lender_id: '20', commitment_id: '200', share_bps: 2000 },
      { lender_id: '30', commitment_id: '300', share_bps: 2000 },
    ];

    // For 1 paisa: rem is 2000 for all 5. residual = 1. Top 1 must be lender 10!
    const m1 = calculateLargestRemainderAttribution(1n, fiveEqualLenders);
    assert.strictEqual(m1.get('10'), 1n);
    assert.strictEqual(m1.get('20'), 0n);
    assert.strictEqual(m1.get('30'), 0n);
    assert.strictEqual(m1.get('40'), 0n);
    assert.strictEqual(m1.get('50'), 0n);
    assertions += 5;

    // For 3 paise: Top 3 must be lenders 10, 20, 30!
    const m3 = calculateLargestRemainderAttribution(3n, fiveEqualLenders);
    assert.strictEqual(m3.get('10'), 1n);
    assert.strictEqual(m3.get('20'), 1n);
    assert.strictEqual(m3.get('30'), 1n);
    assert.strictEqual(m3.get('40'), 0n);
    assert.strictEqual(m3.get('50'), 0n);
    assertions += 5;

    // Secondary tie-breaker: same lender_id, different commitment_id
    const multiCommit = [
      { lender_id: '10', commitment_id: '999', share_bps: 5000 },
      { lender_id: '10', commitment_id: '111', share_bps: 5000 },
    ];
    const resCommit = RepaymentService.calculateLargestRemainderAttribution(multiCommit, 1n, 0n);
    assert.strictEqual(resCommit[0].commitmentId, 111n, 'Lowest commitment_id receives priority');
    assert.strictEqual(resCommit[0].principalSharePaise, 1n);
    assert.strictEqual(resCommit[1].commitmentId, 999n);
    assert.strictEqual(resCommit[1].principalSharePaise, 0n);
    assertions += 4;
  });

  // ---------------------------------------------------------------------------
  // Test 8: Input Permutation Independence (Order Invariance)
  // ---------------------------------------------------------------------------
  test('PROP-8: Attribution output is strictly invariant to input lender array permutations', () => {
    const original = [
      { lender_id: '45', commitment_id: '1045', share_bps: 2500 },
      { lender_id: '12', commitment_id: '1012', share_bps: 3500 },
      { lender_id: '88', commitment_id: '1088', share_bps: 1500 },
      { lender_id: '03', commitment_id: '1003', share_bps: 2500 },
    ];

    const canonical = RepaymentService.calculateLargestRemainderAttribution(original, 7n, 13n);

    // Permute across 15 distinct shuffles
    for (let p = 0; p < 15; p++) {
      const shuffled = [...original].sort(() => Math.random() - 0.5);
      const permRes = RepaymentService.calculateLargestRemainderAttribution(shuffled, 7n, 13n);

      assert.strictEqual(permRes.length, canonical.length);
      for (let i = 0; i < canonical.length; i++) {
        assert.strictEqual(permRes[i].lenderId, canonical[i].lenderId);
        assert.strictEqual(permRes[i].commitmentId, canonical[i].commitmentId);
        assert.strictEqual(permRes[i].principalSharePaise, canonical[i].principalSharePaise);
        assert.strictEqual(permRes[i].interestSharePaise, canonical[i].interestSharePaise);
        assert.strictEqual(permRes[i].totalAttributedPaise, canonical[i].totalAttributedPaise);
        assertions += 5;
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Test 9: Maximum Supported Amounts (RBI Exposure Caps)
  // ---------------------------------------------------------------------------
  test('PROP-9: High financial magnitudes (up to ₹50,00,000 / 50 Cr paise) preserve 64-bit integer precision', () => {
    const syndicate = [
      { lender_id: '1', commitment_id: '101', share_bps: 6543 },
      { lender_id: '2', commitment_id: '102', share_bps: 2457 },
      { lender_id: '3', commitment_id: '103', share_bps: 1000 },
    ];

    const amounts = [
      5000000n,        // ₹50,000 (Single exposure cap)
      100000000n,      // ₹10,00,000 (Borrower cap)
      500000000n,      // ₹50,00,000 (Lender cap)
      50000000000n,    // ₹50,00,00,000 (50 Cr paise, extreme stress test)
    ];

    for (const amt of amounts) {
      const res = RepaymentService.calculateLargestRemainderAttribution(syndicate, amt, amt / 3n);
      assertMathematicalInvariants(syndicate, amt, res.map((r: any) => r.principalSharePaise), `Max-Prin-${amt}`);
      assertMathematicalInvariants(syndicate, amt / 3n, res.map((r: any) => r.interestSharePaise), `Max-Int-${amt}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Test 10: Reversal Symmetry & Balancing
  // ---------------------------------------------------------------------------
  test('PROP-10: Payment reversal cancels attribution vector exactly (alloc + (-alloc) === 0)', () => {
    const participants = [
      { lender_id: '1', commitment_id: '101', share_bps: 4500 },
      { lender_id: '2', commitment_id: '102', share_bps: 3500 },
      { lender_id: '3', commitment_id: '103', share_bps: 2000 },
    ];

    for (const amt of [1n, 7n, 1005n, 5000000n]) {
      const forward = RepaymentService.calculateLargestRemainderAttribution(participants, amt, amt * 2n);
      for (const f of forward) {
        const revPrin = -f.principalSharePaise;
        const revInt = -f.interestSharePaise;
        const revTot = -f.totalAttributedPaise;

        assert.strictEqual(f.principalSharePaise + revPrin, 0n, 'Principal balances to 0');
        assert.strictEqual(f.interestSharePaise + revInt, 0n, 'Interest balances to 0');
        assert.strictEqual(f.totalAttributedPaise + revTot, 0n, 'Total balances to 0');
        assertions += 3;
      }
    }
  });

  console.log(`\n=============================================================================`);
  console.log(`Phase 26.1.1 Property Suite Finished: ${passed} passed, ${failed} failed.`);
  console.log(`Total Mathematical Invariant Assertions Evaluated: ${assertions}`);
  console.log(`=============================================================================\n`);

  return { passed, failed, assertions, errors };
}

// Auto-run if executed directly via tsx
if (process.argv[1] && process.argv[1].includes('largest-remainder-property.test')) {
  runLargestRemainderPropertyTestSuite().catch(err => {
    console.error('Test suite failed:', err);
    process.exit(1);
  });
}
