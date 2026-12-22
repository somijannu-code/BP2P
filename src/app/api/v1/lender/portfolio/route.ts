// Phase 73: GET /api/v1/lender/portfolio — the signed-in lender's active and closed loans with
// principal and interest received, fees, outstanding principal, days past due and NPA flag.
// Phase 84: plus `diversification` — how outstanding money is spread (information only).
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { listLenderLoans, LENDER_FEE_SCHEDULE, NPA_DPD_THRESHOLD } from '@/lib/lender/portfolio-service';
import { diversification } from '@/lib/lender/diversification';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();
    const portfolio = await listLenderLoans(db, ctx.lenderId);
    return NextResponse.json({ success: true, ...portfolio, diversification: diversification(portfolio.active), feeSchedule: LENDER_FEE_SCHEDULE, npaDpdThreshold: NPA_DPD_THRESHOLD });
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
