// GET /api/v1/borrower/repayments/noc — the signed-in borrower's closed loans and their no-dues certificates.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { P2pLoanClosureService } from '@/lib/servicing/p2p-closure';
import { closureErrorResponse } from '../../../operations/loan-closures/http';
import { noDuesCertificatePdf } from '@/lib/documents/pdf/customer-documents';
import { pdfResponseHeaders } from '@/lib/documents/pdf/render';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const certificates = await P2pLoanClosureService.nocsForBorrower(String(borrowerId));
    if (req.nextUrl.searchParams.get('format') === 'pdf') {
      // Only one of this borrower's own certificates can be downloaded.
      const wanted = String(req.nextUrl.searchParams.get('agreementId') || '');
      const noc = certificates.find((c: any) => String(c.agreementId) === wanted);
      if (!noc) return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Certificate not found.' }, { status: 404 });
      const pdf = await noDuesCertificatePdf(noc);
      return new NextResponse(new Uint8Array(pdf), { status: 200, headers: pdfResponseHeaders(`no-dues-${String(noc.nocNumber)}.pdf`) });
    }
    return NextResponse.json({ success: true, certificates });
  } catch (err) {
    return closureErrorResponse(err);
  }
}
