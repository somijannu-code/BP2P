// Phase 73: GET /api/v1/marketplace/listings/[id]/insights — banded borrower profile, anonymous
// funding history, fees up front and (for the signed-in lender) their own exposure, for
// information only. No borrower identity is returned here.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { getListingInsights } from '@/lib/marketplace/listing-insights';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const { id } = await params;
    if (!/^\d{1,18}$/.test(String(id))) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Loan not found.' }, { status: 404 });
    }
    const db = await PostgresConnectionManager.getClient();
    const viewer = ctx.isOperations ? null : { lenderId: ctx.lenderId, authUserId: BigInt(ctx.authUserId) };
    const insights = await getListingInsights(db, id, viewer);
    if (!insights) return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Loan not found or no longer open.' }, { status: 404 });
    return NextResponse.json({ success: true, insights });
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
