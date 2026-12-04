import { NextRequest, NextResponse } from 'next/server';
import { LoanSettlementService } from '@/lib/servicing/settlement';
import { RBACGuard } from '@/lib/auth/rbac';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const loanId = parseInt(params.id, 10);
    if (isNaN(loanId)) {
      return NextResponse.json({ success: false, error: 'Invalid loan ID' }, { status: 400 });
    }

    const auth = RBACGuard.extractAuth(request);
    RBACGuard.requireCsrfForCookieMutation(request, auth);
    // Loan closure and formal NOC issuance strictly restricted to Operations and Admin
    RBACGuard.requireRole(auth, ['OPERATIONS', 'ADMIN', 'SYSTEM']);

    const body = await request.json();
    const { closureType = 'EARLY_SETTLEMENT', closedByUserId } = body;
    const actor = closedByUserId || auth.userId || 'OPERATIONS_OFFICER';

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
    return RBACGuard.handleAuthError(error);
  }
}
