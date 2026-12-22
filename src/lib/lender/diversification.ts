// =============================================================================
// Phase 84: how a lender's outstanding money is spread (information only, like the diversification
// views other P2P platforms offer). Shares are of outstanding principal on active loans, in basis
// points (1% = 100). Nothing here suggests a loan or an amount: Model A leaves every choice to the lender.
// =============================================================================
export interface ActiveLoanRow {
  agreementId: string;
  borrowerCode: string | null;
  riskGrade: string | null;
  purpose: string | null;
  outstandingPrincipalPaise: string;
  status: string;
}

export interface Slice { key: string; loans: number; outstandingPaise: string; shareBps: number }

export interface Diversification {
  activeLoans: number;
  outstandingPaise: string;
  largestShareBps: number;
  largestBorrowerCode: string | null;
  top5ShareBps: number;
  byGrade: Slice[];
  byPurpose: Slice[];
  byStatus: Slice[];
  /** Neutral, factual notes (never advice to lend more or to pick a loan). pct is a whole or one-decimal %. */
  notes: Array<{ code: 'SINGLE_BORROWER' | 'LARGEST_SHARE' | 'BEHIND_ON_PAYMENTS'; pct?: string }>;
}

const share = (part: bigint, total: bigint) => (total > 0n ? Number((part * 10000n) / total) : 0);

function group(rows: ActiveLoanRow[], key: (r: ActiveLoanRow) => string, total: bigint): Slice[] {
  const m = new Map<string, { loans: number; out: bigint }>();
  for (const r of rows) {
    const k = key(r);
    const cur = m.get(k) || { loans: 0, out: 0n };
    cur.loans += 1;
    cur.out += BigInt(r.outstandingPrincipalPaise || '0');
    m.set(k, cur);
  }
  return [...m.entries()]
    .map(([k, v]) => ({ key: k, loans: v.loans, outstandingPaise: v.out.toString(), shareBps: share(v.out, total) }))
    .sort((a, b) => (BigInt(b.outstandingPaise) > BigInt(a.outstandingPaise) ? 1 : BigInt(b.outstandingPaise) < BigInt(a.outstandingPaise) ? -1 : a.key.localeCompare(b.key)));
}

export function diversification(active: ActiveLoanRow[]): Diversification {
  const rows = active.filter((r) => BigInt(r.outstandingPrincipalPaise || '0') > 0n);
  const total = rows.reduce((t, r) => t + BigInt(r.outstandingPrincipalPaise || '0'), 0n);
  const byBorrower = group(rows, (r) => r.borrowerCode || `loan ${r.agreementId}`, total);
  const largest = byBorrower[0];
  const top5 = byBorrower.slice(0, 5).reduce((t, s) => t + BigInt(s.outstandingPaise), 0n);
  const d: Diversification = {
    activeLoans: rows.length,
    outstandingPaise: total.toString(),
    largestShareBps: largest ? largest.shareBps : 0,
    largestBorrowerCode: largest ? largest.key : null,
    top5ShareBps: share(top5, total),
    byGrade: group(rows, (r) => r.riskGrade || 'NOT_GRADED', total),
    byPurpose: group(rows, (r) => r.purpose || 'Other', total),
    byStatus: group(rows, (r) => r.status || 'ON_TIME', total),
    notes: [],
  };
  if (rows.length === 0) return d;
  if (rows.length === 1) d.notes.push({ code: 'SINGLE_BORROWER' });
  else if (d.largestShareBps >= 2500) d.notes.push({ code: 'LARGEST_SHARE', pct: (d.largestShareBps / 100).toFixed(0) });
  const overdue = d.byStatus.filter((s) => s.key !== 'ON_TIME').reduce((t, s) => t + s.shareBps, 0);
  if (overdue > 0) d.notes.push({ code: 'BEHIND_ON_PAYMENTS', pct: (overdue / 100).toFixed(1) });
  return d;
}
