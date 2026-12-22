// GET /api/v1/borrower/loans/[id]/statement[?format=csv] — statement of account for one of the
// signed-in borrower's own loans, with interest and principal paid per financial year (Phase 73).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { buildBorrowerStatement, statementCsv } from '@/lib/borrower/statement';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';
import { borrowerStatementPdf } from '@/lib/documents/pdf/customer-documents';
import { pdfResponseHeaders } from '@/lib/documents/pdf/render';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const st = await buildBorrowerStatement(String(borrowerId), String(id));
    if (!st) return json({ success: false, code: 'NOT_FOUND', error: 'Loan not found.' }, 404);
    if (req.nextUrl.searchParams.get('format') === 'pdf') {
      const pdf = await borrowerStatementPdf(st);
      return new NextResponse(new Uint8Array(pdf), { status: 200, headers: pdfResponseHeaders(`statement-${String(st.loan.agreementNumber)}-${st.generatedOn}.pdf`) });
    }
    if (req.nextUrl.searchParams.get('format') === 'csv') {
      const name = `statement-${String(st.loan.agreementNumber).replace(/[^A-Za-z0-9-]/g, '')}-${st.generatedOn}.csv`;
      return new NextResponse(statementCsv(st), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${name}"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return json({ success: true, statement: st });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
