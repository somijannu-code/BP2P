// =============================================================================
// Operations Loan Formation Readiness Revocation API Route
// POST /api/v1/operations/loan-formation/evaluations/[id]/revoke
// Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LoanFormationReadinessService } from '@/lib/loan-formation/readiness-service';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function POST(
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

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Operations role required.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { reason } = body;

    if (!reason || typeof reason !== 'string' || reason.trim().length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Revocation reason is required.' },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const evaluation = await LoanFormationReadinessService.revokeReadiness(
      {
        evaluationId: params.id,
        actorUserId: BigInt(authUserId),
        actorRole: auth.role || 'OPERATIONS',
        reason: reason.trim(),
      },
      db
    );

    return NextResponse.json({
      success: true,
      message: 'Loan formation readiness revoked successfully.',
      evaluation: serializeWithBigInt(evaluation),
    });
  } catch (err: any) {
    const msg = err.message || 'Revocation failed.';
    const isNotFound = msg.includes('not found');
    return NextResponse.json(
      { success: false, code: isNotFound ? 'NOT_FOUND' : 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: isNotFound ? 404 : 500 }
    );
  }
}
