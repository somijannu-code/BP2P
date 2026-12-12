import { NextRequest, NextResponse } from 'next/server';
import { LoanSettlementService } from '@/lib/servicing/settlement';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, authErrorResponse, resolveActorUserId } from '@/lib/auth/route-auth';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const loanId = parseInt(params.id, 10);
    if (isNaN(loanId)) {
      return NextResponse.json({ success: false, error: 'Invalid loan ID' }, { status: 400 });
    }

    const auth = await RBACGuard.extractAuthVerified(request);
    RBACGuard.requireCsrfForCookieMutation(request, auth);
    // Loan closure and formal NOC issuance strictly restricted to Operations and Admin
    requireExactRole(auth, ['OPERATIONS', 'ADMIN', 'SYSTEM']);

    const body = await request.json();
    const { closureType = 'EARLY_SETTLEMENT' } = body;
    // Phase 70: the closing officer is always the signed-in user (a body-supplied id could misattribute it).
    const actor = String(resolveActorUserId(auth));

    const record = await LoanSettlementService.issueClosureCertificate(
      loanId,
      closureType,
      actor
    );

    const safeRecord = JSON.parse(
      JSON.stringify(record, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: 'Loan successfully closed and No-Objection Certificate issued',
      data: safeRecord,
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}
