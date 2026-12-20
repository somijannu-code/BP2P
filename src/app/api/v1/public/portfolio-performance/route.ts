// Phase 73: GET /api/v1/public/portfolio-performance — public, no sign-in. Aggregate figures only
// (no loan, borrower or lender identifiers), computed from recorded P2P rows.
import { NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { PostgresConnectionManager } from '@/db/client';
import { portfolioPerformance } from '@/lib/reporting/portfolio-performance';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = await PostgresConnectionManager.getClient();
    const report = await portfolioPerformance(db);
    return NextResponse.json({ success: true, report }, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: redactInternal(err?.message) || 'Portfolio performance is unavailable right now.' }, { status: 500 });
  }
}
