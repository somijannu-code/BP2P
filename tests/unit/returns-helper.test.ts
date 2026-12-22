// Unit test for server-side lender XIRR & trailing monthly cash-flow helper.
import { computeXirrPct, computeMonthlyCashFlows } from '../../src/lib/lender/returns-helper';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

export async function runReturnsHelperTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Lender Returns Helper (XIRR & Trailing Monthly Cash Flows)');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${name}`);
    } else {
      failed++;
      const msg = `returns-helper ${name}${detail !== undefined ? `: ${String(detail)}` : ''}`;
      errors.push(msg);
      console.log(`  ✗ ${name}`);
    }
  };

  // 1. Exact 1-year 12% cash flow: -100,000 on 2025-01-01, +112,000 on 2026-01-01 => 12.0%
  const xirr1 = computeXirrPct([
    { date: '2025-01-01', amountPaise: -100_000_00n },
    { date: '2026-01-01', amountPaise: 112_000_00n },
  ]);
  check('1-year 12% cash flow computes 12.0%', xirr1 === 12.0, `got ${xirr1}`);

  // 2. Window < 30 days returns null (never fakes noisy extrapolated rate)
  const shortSpan = computeXirrPct([
    { date: '2026-12-01', amountPaise: -100_000_00n },
    { date: '2026-12-10', amountPaise: 101_000_00n },
  ]);
  check('short span < 30 days returns null', shortSpan === null, `got ${shortSpan}`);

  // 3. Empty or single-sign flows return null
  check('empty flows return null', computeXirrPct([]) === null);
  check(
    'single-sign flow returns null',
    computeXirrPct([{ date: '2025-01-01', amountPaise: -100_000n }]) === null
  );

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
  check('trailing bucket count is 6', monthly.buckets.length === 6, monthly.buckets.length);
  check('current bucket month is 2026-12', monthly.buckets[5].month === '2026-12', monthly.buckets[5].month);
  check('current bucket total is 920000 paise', monthly.buckets[5].totalPaise === '920000', monthly.buckets[5].totalPaise);
  check('receivedThisMonthPaise equals 920000n', monthly.receivedThisMonthPaise === 920_000n, monthly.receivedThisMonthPaise);
  check('receivedThisMonthPrincipalPaise equals 750000n', monthly.receivedThisMonthPrincipalPaise === 750_000n, monthly.receivedThisMonthPrincipalPaise);
  check('receivedThisMonthInterestPaise equals 170000n', monthly.receivedThisMonthInterestPaise === 170_000n, monthly.receivedThisMonthInterestPaise);
  check('October bucket month is 2026-10', monthly.buckets[3].month === '2026-10', monthly.buckets[3].month);
  check('October bucket total is 120000 paise', monthly.buckets[3].totalPaise === '120000', monthly.buckets[3].totalPaise);

  // 5. Negative return (loss/default): -100,000 -> +80,000 after 1 year => -20.0%
  const loss = computeXirrPct([
    { date: '2025-01-01', amountPaise: -100_000_00n },
    { date: '2026-01-01', amountPaise: 80_000_00n },
  ]);
  check('negative return computes -20.0%', loss === -20.0, `got ${loss}`);

  // 6. Same-day multiple flows sum cleanly
  const sameDay = computeXirrPct([
    { date: '2025-01-01', amountPaise: -50_000_00n },
    { date: '2025-01-01', amountPaise: -50_000_00n },
    { date: '2026-01-01', amountPaise: 112_000_00n },
  ]);
  check('split same-day outflows compute 12.0%', sameDay === 12.0, `got ${sameDay}`);

  // 7. Cross-year 6-month bucket rollover (Jan 2027 ends at 2027-01, starts at 2026-08)
  const rollover = computeMonthlyCashFlows(
    [{ date: '2026-12-20', principalPaise: 100_000n, interestPaise: 10_000n }],
    '2027-01-15',
    6
  );
  check('cross-year rollover starts at 2026-08 and ends at 2027-01',
    rollover.buckets[0].month === '2026-08' && rollover.buckets[4].month === '2026-12'
      && rollover.buckets[4].totalPaise === '110000' && rollover.buckets[5].month === '2027-01'
      && rollover.receivedThisMonthPaise === 0n,
    JSON.stringify(rollover.buckets.map((b) => `${b.month}:${b.totalPaise}`))
  );

  return { passed, failed, errors };
}
