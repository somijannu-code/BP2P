// POST /api/v1/operations/loan-closures/[agreementId]/decision — checker: { decision: APPROVE|REJECT, notes }
// A different person from the maker. Approval closes the loan and issues the no-dues certificate.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { P2pLoanClosureService } from '@/lib/servicing/p2p-closure';
import { closureErrorResponse } from '../../http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ agreementId: string }> }) {
  try {
    const { agreementId } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS_CHECKER']);
    if (!/^\d+$/.test(String(agreementId))) throw new Error('VALIDATION_ERROR: agreementId is required.');
    const b = await req.json().catch(() => ({}));
    const decision = String(b.decision || '').toUpperCase() as 'APPROVE' | 'REJECT';
    const row = await P2pLoanClosureService.decideClosure({
      agreementId: String(agreementId),
      checkerUserId: resolveActorUserId(auth),
      decision,
      notes: typeof b.notes === 'string' ? b.notes : '',
    });
    return NextResponse.json({
      success: true,
      closure: { agreementId: String(row.agreement_id), status: row.status, nocNumber: row.noc_number || null },
    });
  } catch (err) {
    return closureErrorResponse(err);
  }
}
