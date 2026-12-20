// Phase 73: GET /api/v1/lender/orders — each of the signed-in lender's commitments as an order
// (committed → awaiting pay-in → paid in → disbursed | refunded/withdrawn). Own data only.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { listLenderOrders } from '@/lib/lender/portfolio-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();
    const orders = await listLenderOrders(db, ctx.lenderId);
    return NextResponse.json({ success: true, count: orders.length, orders });
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
