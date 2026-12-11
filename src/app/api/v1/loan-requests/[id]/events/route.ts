// =============================================================================
// Bankscart Loan Request Lifecycle Events Timeline API Route
// GET /api/v1/loan-requests/[id]/events -> Fetch immutable audit events timeline
// Phase 20: Audit Logging, IDOR Protection & Note Redaction
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const isOps = auth.isOperations || auth.role === 'ADMIN';
    const events = await BorrowerLoanRequestService.getLifecycleEvents(
      params.id,
      authUserId,
      isOps
    );

    return NextResponse.json({
      success: true,
      events: serializeWithBigInt(events),
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to fetch events';
    const isIdor = msg.includes('FORBIDDEN_IDOR');
    return NextResponse.json(
      { success: false, code: isIdor ? 'FORBIDDEN_IDOR' : 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: isIdor ? 403 : 500 }
    );
  }
}
