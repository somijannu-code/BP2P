// Phase 73: GET /api/v1/lender/interest-certificate?fy=2026-27 — interest paid to the signed-in
// lender's bank in one financial year (April to March), loan by loan. Own data only.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { interestCertificate, currentFinancialYear } from '@/lib/lender/portfolio-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const fy = req.nextUrl.searchParams.get('fy') || currentFinancialYear();
    const db = await PostgresConnectionManager.getClient();
    try {
      const certificate = await interestCertificate(db, ctx.lenderId, fy);
      return NextResponse.json({ success: true, lender: { name: ctx.fullName, participantRef: `L-${ctx.lenderId.toString().padStart(6, '0')}` }, certificate });
    } catch (e: any) {
      if (/^INVALID_FINANCIAL_YEAR/.test(String(e?.message))) {
        return NextResponse.json({ success: false, code: 'INVALID_FINANCIAL_YEAR', error: 'Choose a financial year such as 2026-27.' }, { status: 400 });
      }
      throw e;
    }
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
