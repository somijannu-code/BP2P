// Phase 73: GET /api/v1/lender/statements?from=YYYY-MM-DD&to=YYYY-MM-DD[&format=csv]
// The signed-in lender's own commitments, pay-ins, refunds and repayment payouts in a date range.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { lenderStatement, statementToCsv } from '@/lib/lender/portfolio-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const q = req.nextUrl.searchParams;
    const from = q.get('from') || '';
    const to = q.get('to') || '';
    const db = await PostgresConnectionManager.getClient();
    let entries;
    try {
      entries = await lenderStatement(db, ctx.lenderId, from, to);
    } catch (e: any) {
      if (/^INVALID_DATE_RANGE/.test(String(e?.message))) {
        return NextResponse.json({ success: false, code: 'INVALID_DATE_RANGE', error: 'Choose a valid date range (from on or before to).' }, { status: 400 });
      }
      throw e;
    }
    if (q.get('format') === 'csv') {
      return new NextResponse(statementToCsv(entries), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="bankscart-lender-statement-${from}-to-${to}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json({ success: true, from, to, count: entries.length, entries });
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
