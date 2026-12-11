// =============================================================================
// Operations Loan Formation Readiness Evaluation Item API Route
// GET /api/v1/operations/loan-formation/evaluations/[id] -> Fetch single evaluation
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

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Operations role required.' },
        { status: 403 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const evaluation = await LoanFormationReadinessService.getReadinessEvaluation(params.id, db);

    return NextResponse.json({
      success: true,
      evaluation: serializeWithBigInt(evaluation),
    });
  } catch (err: any) {
    const msg = err.message || 'Evaluation not found.';
    const isNotFound = msg.includes('not found');
    return NextResponse.json(
      { success: false, code: isNotFound ? 'NOT_FOUND' : 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: isNotFound ? 404 : 500 }
    );
  }
}
