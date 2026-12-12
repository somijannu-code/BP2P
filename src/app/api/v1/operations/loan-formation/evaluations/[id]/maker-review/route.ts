// =============================================================================
// Operations Loan Formation Readiness Maker Review Submission API Route
// POST /api/v1/operations/loan-formation/evaluations/[id]/maker-review
// Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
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

    // Phase 70: the named permission decides (OPERATIONS, OPERATIONS_MAKER, FINANCE_OPERATOR, ADMIN).
    if (!AdminRbacService.hasPermission(auth, 'MANAGE_LOAN_FORMATION_MAKER')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Your role cannot record the maker review for loan formation.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { recommendation, notes } = body;

    if (!recommendation || (recommendation !== 'RECOMMEND_FORMATION' && recommendation !== 'RECOMMEND_BLOCK')) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: "Invalid recommendation. Must be 'RECOMMEND_FORMATION' or 'RECOMMEND_BLOCK'.",
        },
        { status: 400 }
      );
    }

    // The maker writes their own reason; no default text is ever substituted.
    if (!notes || typeof notes !== 'string' || notes.trim().length < 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: Write the reason for your recommendation in your own words (at least 10 characters).' },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const evaluation = await LoanFormationReadinessService.submitMakerReview(
      {
        evaluationId: params.id,
        makerUserId: BigInt(authUserId),
        makerRole: auth.role || 'OPERATIONS',
        recommendation,
        notes: notes.trim(),
      },
      db
    );

    return NextResponse.json({
      success: true,
      message: 'Maker review recorded successfully. Ready for independent Checker decision.',
      evaluation: serializeWithBigInt(evaluation),
    });
  } catch (err: any) {
    const msg = err.message || 'Maker review submission failed.';
    const isConflict = msg.includes('CONFLICT') || msg.includes('Anti-Self-Approval');
    const isNotFound = msg.includes('not found');

    return NextResponse.json(
      {
        success: false,
        code: isConflict ? 'CONFLICT_ERROR' : isNotFound ? 'NOT_FOUND' : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      { status: isConflict ? 403 : isNotFound ? 404 : 500 }
    );
  }
}
