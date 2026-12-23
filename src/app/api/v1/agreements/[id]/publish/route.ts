// =============================================================================
// Publish Agreement API Route
// POST /api/v1/agreements/[id]/publish
// Phase 25: Operations State Machine Gate
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { LoanAgreementService } from '@/lib/agreements/agreement-service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    // PUBLISH_AGREEMENT: ADMIN, OPERATIONS, OPERATIONS_CHECKER, FINANCE_OPERATOR (not OPERATIONS_MAKER).
    if (!AdminRbacService.hasPermission(auth, 'PUBLISH_AGREEMENT')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Your role cannot publish loan agreements.' },
        { status: 403 }
      );
    }

    // No client is passed: the service then runs its own transaction and, once it has committed, sends
    // "your loan agreement is ready" to the borrower and every lender (a shared client suppressed it).
    const updated = await LoanAgreementService.publishAgreementForAcceptance(
      BigInt(params.id),
      BigInt(authUserId),
      auth.role
    );

    return NextResponse.json({
      success: true,
      agreement: serializeWithBigInt(updated),
    });
  } catch (err: any) {
    const status = err.message.includes('NOT_FOUND') ? 404 : err.message.includes('INVALID_TRANSITION') ? 409 : 400;
    return NextResponse.json(
      { success: false, code: 'PUBLISH_FAILED', error: redactInternal(err.message) },
      { status }
    );
  }
}
