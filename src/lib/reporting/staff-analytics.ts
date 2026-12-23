// =============================================================================
// Phase 79: figures for the staff Reports screen. No new tables and no estimates: the loan-book
// figures are the same snapshot the public portfolio-performance page publishes (so staff and the
// public see one number), plus escrow collections received this calendar month (India time).
// =============================================================================

import { loadPerformanceFacts, snapshot } from './portfolio-performance';
import { todayIndia } from '@/lib/lender/portfolio-service';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export async function staffAnalytics(db: Db, opts: { today?: string } = {}) {
  const today = opts.today || todayIndia();
  const monthStart = `${today.slice(0, 7)}-01`;
  // Phase 85: the loan-book facts and this month's collections are independent reads; run them together.
  const [facts, monthRes] = await Promise.all([
    loadPerformanceFacts(db),
    db.query(
      `SELECT COUNT(*)::int AS n,
              COALESCE(SUM(amount_paise), 0)::text AS received,
              COALESCE(SUM(amount_paise) FILTER (WHERE status = 'DISTRIBUTED'), 0)::text AS distributed
         FROM p2p_borrower_collections
        WHERE received_on >= $1::date AND received_on <= $2::date;`,
      [monthStart, today]
    ),
  ]);
  const book = snapshot(facts.loans, facts.collections, today, facts.payins);
  const c = monthRes.rows[0] || { n: 0, received: '0', distributed: '0' };
  return {
    asOn: today,
    book,
    collectionsThisMonth: {
      from: monthStart,
      to: today,
      count: Number(c.n || 0),
      receivedPaise: String(c.received ?? '0'),
      passedToLendersPaise: String(c.distributed ?? '0'),
    },
  };
}
