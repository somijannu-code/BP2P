// =============================================================================
// Server-side helper for Lender Returns (XIRR) and Trailing Monthly Cash Flows.
// Pure integer-paise arithmetic where amounts are summed; XIRR solves on actual
// dated cash flows only. Never fabricates or extrapolates noisy short-window rates.
// =============================================================================

import { daysBetween } from './portfolio-service';

export interface DatedCashFlow {
  /** YYYY-MM-DD India calendar day */
  date: string;
  /** Negative for lender cash outflow (disbursement), positive for inflow (repayment / valuation) */
  amountPaise: bigint;
}

export interface RepaymentCashRow {
  /** YYYY-MM-DD India calendar day */
  date: string;
  principalPaise: bigint;
  interestPaise: bigint;
}

export interface MonthlyCashFlowBucket {
  /** YYYY-MM */
  month: string;
  /** Short month label e.g. 'Dec' */
  label: string;
  principalPaise: string;
  interestPaise: string;
  totalPaise: string;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Computes annualised money-weighted return (XIRR, as a percentage e.g. 12.4 for 12.4% p.a.)
 * from actual dated cash flows using Newton-Raphson with a bisection fallback.
 * Returns null if fewer than 2 flows, lacks both positive and negative flows,
 * or spans fewer than `minSpanDays` (default 30 days) so early loans never show noisy guesses.
 */
export function computeXirrPct(
  flows: DatedCashFlow[],
  opts: { minSpanDays?: number } = {}
): number | null {
  const minSpanDays = opts.minSpanDays ?? 30;
  const valid = flows
    .filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.amountPaise !== 0n)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  if (valid.length < 2) return null;
  const hasNeg = valid.some((f) => f.amountPaise < 0n);
  const hasPos = valid.some((f) => f.amountPaise > 0n);
  if (!hasNeg || !hasPos) return null;

  const baseDate = valid[0].date;
  const lastDate = valid[valid.length - 1].date;
  const spanDays = daysBetween(baseDate, lastDate);
  if (spanDays < minSpanDays) return null;

  const points = valid.map((f) => ({
    years: daysBetween(baseDate, f.date) / 365,
    amount: Number(f.amountPaise) / 100,
  }));

  const npv = (rate: number) =>
    points.reduce((acc, p) => acc + p.amount / Math.pow(1 + rate, p.years), 0);
  const dNpv = (rate: number) =>
    points.reduce((acc, p) => acc - (p.years * p.amount) / Math.pow(1 + rate, p.years + 1), 0);

  // Try Newton-Raphson from a conservative starting point
  let r = 0.12;
  for (let i = 0; i < 60; i++) {
    const f = npv(r);
    if (!Number.isFinite(f)) break;
    if (Math.abs(f) < 1e-6) return Math.round(r * 1000) / 10;
    const df = dNpv(r);
    if (!Number.isFinite(df) || Math.abs(df) < 1e-10) break;
    const next = r - f / df;
    if (!Number.isFinite(next) || next <= -0.99 || next > 5) break;
    if (Math.abs(next - r) < 1e-7) return Math.round(next * 1000) / 10;
    r = next;
  }

  // Safe bisection fallback across [-0.95, 2.0] (-95% to +200% p.a.)
  let lo = -0.95;
  let hi = 2.0;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;

  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-6 || (hi - lo) / 2 < 1e-6) {
      return Math.round(mid * 1000) / 10;
    }
    if (fLo * fMid <= 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return null;
}

/**
 * Aggregates repayment attribution rows into `months` trailing India calendar months
 * ending at `asOfDate` (YYYY-MM-DD), returning both the chart series and the current month total.
 */
export function computeMonthlyCashFlows(
  rows: RepaymentCashRow[],
  asOfDate: string,
  months = 6
): {
  buckets: MonthlyCashFlowBucket[];
  receivedThisMonthPrincipalPaise: bigint;
  receivedThisMonthInterestPaise: bigint;
  receivedThisMonthPaise: bigint;
} {
  const year = Number(asOfDate.slice(0, 4));
  const monthIdx = Number(asOfDate.slice(5, 7)) - 1; // 0..11

  const keys: string[] = [];
  const map = new Map<string, { p: bigint; i: bigint; label: string }>();

  for (let offset = months - 1; offset >= 0; offset--) {
    const d = new Date(Date.UTC(year, monthIdx - offset, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    keys.push(key);
    map.set(key, { p: 0n, i: 0n, label: MONTH_LABELS[m] });
  }

  const currentKey = keys[keys.length - 1];
  let curP = 0n;
  let curI = 0n;

  for (const row of rows) {
    if (!/^\d{4}-\d{2}/.test(row.date)) continue;
    const key = row.date.slice(0, 7);
    const entry = map.get(key);
    if (entry) {
      entry.p += row.principalPaise;
      entry.i += row.interestPaise;
    }
    if (key === currentKey) {
      curP += row.principalPaise;
      curI += row.interestPaise;
    }
  }

  const buckets: MonthlyCashFlowBucket[] = keys.map((k) => {
    const e = map.get(k)!;
    return {
      month: k,
      label: e.label,
      principalPaise: e.p.toString(),
      interestPaise: e.i.toString(),
      totalPaise: (e.p + e.i).toString(),
    };
  });

  return {
    buckets,
    receivedThisMonthPrincipalPaise: curP,
    receivedThisMonthInterestPaise: curI,
    receivedThisMonthPaise: curP + curI,
  };
}
