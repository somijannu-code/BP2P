import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { UnderwritingEngine } from '@/lib/underwriting/engine';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const applicationId = BigInt(params.id);
    const result = await UnderwritingEngine.evaluateApplication(applicationId);

    return NextResponse.json({
      success: true,
      evaluationUuid: result.evaluationUuid,
      decision: result.decision,
      scorecard: result.scorecard,
      knockouts: result.knockouts,
      adverseReasons: result.adverseReasons,
      loanId: result.loanId ? result.loanId.toString() : null,
      manualTaskId: result.manualTaskId ? result.manualTaskId.toString() : null,
    });
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized') || err.message?.includes('CSRF_')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
