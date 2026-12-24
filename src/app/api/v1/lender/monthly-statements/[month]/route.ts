// GET /api/v1/lender/monthly-statements/2026-12[?format=pdf|csv] — one of the signed-in lender's own statements (Phase 94).
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';
import { lenderMonthlyStatementPdf } from '@/lib/documents/pdf/customer-documents';
import { pdfResponseHeaders } from '@/lib/documents/pdf/render';
import { getMonthlyStatement, monthlyStatementCsv, statementsReady } from '@/lib/lender/monthly-statement';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ month: string }> }) {
  try {
    const { month } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['LENDER']);
    const lenderId = String(await requireLenderParticipantId(resolveActorUserId(auth)));
    const db = await PostgresConnectionManager.getClient();
    const figures = (await statementsReady(db)) ? await getMonthlyStatement(db, lenderId, String(month)) : null;
    if (!figures) return json({ success: false, code: 'STATEMENT_NOT_FOUND', error: 'There is no statement for that month.' }, 404);
    const format = req.nextUrl.searchParams.get('format');
    const name = `bankscart-lender-statement-${figures.month}`;
    if (format === 'pdf') {
      const { fullName } = await LenderAuthHelper.resolveLender(req);
      const pdf = await lenderMonthlyStatementPdf({ name: fullName, participantRef: `L-${lenderId.padStart(6, '0')}` }, figures);
      return new NextResponse(new Uint8Array(pdf), { status: 200, headers: pdfResponseHeaders(`${name}.pdf`) });
    }
    if (format === 'csv') {
      return new NextResponse(monthlyStatementCsv(figures), { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`, 'Cache-Control': 'no-store' } });
    }
    return json({ success: true, statement: figures });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
