// Phase 73: GET /api/v1/lender/interest-certificate?fy=2026-27 — interest paid to the signed-in
// lender's bank in one financial year (April to March), loan by loan. Own data only.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { interestCertificate, currentFinancialYear } from '@/lib/lender/portfolio-service';
import { interestCertificatePdf } from '@/lib/documents/pdf/customer-documents';
import { pdfResponseHeaders } from '@/lib/documents/pdf/render';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const fy = req.nextUrl.searchParams.get('fy') || currentFinancialYear();
    const db = await PostgresConnectionManager.getClient();
    try {
      const certificate = await interestCertificate(db, ctx.lenderId, fy);
      const lender = { name: ctx.fullName, participantRef: `L-${ctx.lenderId.toString().padStart(6, '0')}` };
      if (req.nextUrl.searchParams.get('format') === 'pdf') {
        const pdf = await interestCertificatePdf(lender, certificate);
        return new NextResponse(new Uint8Array(pdf), { status: 200, headers: pdfResponseHeaders(`interest-certificate-${lender.participantRef}-${certificate.financialYear}.pdf`) });
      }
      return NextResponse.json({ success: true, lender, certificate });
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
