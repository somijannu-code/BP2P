// Unit test for server-side lender XIRR & trailing monthly cash-flow helper.
import assert from 'assert';
import { computeXirrPct, computeMonthlyCashFlows } from '../../src/lib/lender/returns-helper';

function run() {
  // 1. Exact 1-year 12% cash flow: -100,000 on 2025-01-01, +112,000 on 2026-01-01 => 12.0%
  const xirr1 = computeXirrPct([
    { date: '2025-01-01', amountPaise: -100_000_00n },
    { date: '2026-01-01', amountPaise: 112_000_00n },
  ]);
  assert.strictEqual(xirr1, 12.0, `Expected 12.0, got ${xirr1}`);

  // 2. Window < 30 days returns null (never fakes noisy extrapolated rate)
  const shortSpan = computeXirrPct([
    { date: '2026-12-01', amountPaise: -100_000_00n },
    { date: '2026-12-10', amountPaise: 101_000_00n },
  ]);
  assert.strictEqual(shortSpan, null, 'Short span < 30 days must return null');

  // 3. Single sign or empty returns null
  assert.strictEqual(computeXirrPct([]), null);
  assert.strictEqual(computeXirrPct([{ date: '2025-01-01', amountPaise: -100_000n }]), null);

  // 4. Monthly buckets & current month totals
  const monthly = computeMonthlyCashFlows(
    [
      { date: '2026-12-05', principalPaise: 500_000n, interestPaise: 120_000n },
      { date: '2026-12-15', principalPaise: 250_000n, interestPaise: 50_000n },
      { date: '2026-10-10', principalPaise: 100_000n, interestPaise: 20_000n },
      { date: '2025-01-01', principalPaise: 999_999n, interestPaise: 999_999n }, // outside 6m
    ],
    '2026-12-22',
    6
  );
  assert.strictEqual(monthly.buckets.length, 6);
  assert.strictEqual(monthly.buckets[5].month, '2026-12');
  assert.strictEqual(monthly.buckets[5].totalPaise, '920000');
  assert.strictEqual(monthly.receivedThisMonthPaise, 920_000n);
  assert.strictEqual(monthly.receivedThisMonthPrincipalPaise, 750_000n);
  assert.strictEqual(monthly.receivedThisMonthInterestPaise, 170_000n);
  assert.strictEqual(monthly.buckets[3].month, '2026-10');
  assert.strictEqual(monthly.buckets[3].totalPaise, '120000');

  // 5. Negative return (loss/default): -100,000 -> +80,000 after 1 year => -20.0%
  const loss = computeXirrPct([
    { date: '2025-01-01', amountPaise: -100_000_00n },
    { date: '2026-01-01', amountPaise: 80_000_00n },
  ]);
  assert.strictEqual(loss, -20.0, `Expected -20.0, got ${loss}`);

  // 6. Same-day multiple flows sum cleanly
  const sameDay = computeXirrPct([
    { date: '2025-01-01', amountPaise: -50_000_00n },
    { date: '2025-01-01', amountPaise: -50_000_00n },
    { date: '2026-01-01', amountPaise: 112_000_00n },
  ]);
  assert.strictEqual(sameDay, 12.0, `Expected 12.0 for split outflow, got ${sameDay}`);

  // 7. Cross-year 6-month bucket rollover (Jan 2027 ends at 2027-01, starts at 2026-08)
  const rollover = computeMonthlyCashFlows(
    [{ date: '2026-12-20', principalPaise: 100_000n, interestPaise: 10_000n }],
    '2027-01-15',
    6
  );
  assert.strictEqual(rollover.buckets[0].month, '2026-08');
  assert.strictEqual(rollover.buckets[4].month, '2026-12');
  assert.strictEqual(rollover.buckets[4].totalPaise, '110000');
  assert.strictEqual(rollover.buckets[5].month, '2027-01');
  assert.strictEqual(rollover.receivedThisMonthPaise, 0n);

  console.log('✓ returns-helper.test.ts: all 15 assertions passed');
}

run();
