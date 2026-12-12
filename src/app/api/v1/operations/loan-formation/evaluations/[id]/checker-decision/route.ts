// =============================================================================
// Operations Loan Formation Readiness Checker Decision API Route
// POST /api/v1/operations/loan-formation/evaluations/[id]/checker-decision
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

    // Phase 70: the named permission decides (OPERATIONS, OPERATIONS_CHECKER, COMPLIANCE, ADMIN).
    if (!AdminRbacService.hasPermission(auth, 'DECIDE_LOAN_FORMATION_CHECKER')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Your role cannot record the checker decision for loan formation.' },
        { status: 403 }
      );
    }

    // Segregation of duties: an operations maker can never record a checker decision.
    if (auth.role === 'OPERATIONS_MAKER') {
      return NextResponse.json(
        { success: false, code: 'MAKER_CANNOT_DECIDE', error: 'Operations makers cannot record checker decisions.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { decision, notes, expectedSnapshotHash } = body;

    if (!decision || (decision !== 'APPROVED' && decision !== 'REJECTED')) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: "Invalid decision. Must be 'APPROVED' or 'REJECTED'.",
        },
        { status: 400 }
      );
    }

    // The checker writes their own reason; no default text is ever substituted.
    if (!notes || typeof notes !== 'string' || notes.trim().length < 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: Write the reason for your decision in your own words (at least 10 characters).' },
        { status: 400 }
      );
    }

    if (!expectedSnapshotHash || typeof expectedSnapshotHash !== 'string') {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: 'Cryptographic expectedSnapshotHash is required to ensure terms-drift integrity.',
        },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const evaluation = await LoanFormationReadinessService.submitCheckerDecision(
      {
        evaluationId: params.id,
        checkerUserId: BigInt(authUserId),
        checkerRole: auth.role || 'OPERATIONS',
        decision,
        notes: notes.trim(),
        expectedSnapshotHash,
      },
      db
    );

    return NextResponse.json({
      success: true,
      message: `Checker decision recorded: ${decision}. Formation readiness is ${
        evaluation.isFormationReady ? 'AUTHORIZED' : 'BLOCKED'
      }.`,
      evaluation: serializeWithBigInt(evaluation),
    });
  } catch (err: any) {
    const msg = err.message || 'Checker decision failed.';
    const isMakerCheckerCollision = msg.includes('MAKER_CHECKER_COLLISION');
    const isRoleRefusal = msg.startsWith('Unauthorized:');
    const isAlreadyDecided = msg.includes('CHECKER_DECISION_ALREADY_RECORDED');
    const isConflict = msg.includes('CONFLICT');
    const isHashMismatch = msg.includes('SNAPSHOT_HASH_MISMATCH');
    const isNotFound = msg.includes('not found');
    const isValidationError =
      msg.includes('Cannot approve') || msg.includes('active blockers');

    return NextResponse.json(
      {
        success: false,
        code: isMakerCheckerCollision
          ? 'MAKER_CHECKER_COLLISION'
          : isRoleRefusal
          ? 'FORBIDDEN'
          : isAlreadyDecided
          ? 'CHECKER_DECISION_ALREADY_RECORDED'
          : isHashMismatch
          ? 'SNAPSHOT_HASH_MISMATCH'
          : isConflict
          ? 'CONFLICT_ERROR'
          : isNotFound
          ? 'NOT_FOUND'
          : isValidationError
          ? 'VALIDATION_ERROR'
          : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      {
        status: isMakerCheckerCollision || isRoleRefusal || isConflict
          ? 403
          : isAlreadyDecided || isHashMismatch
          ? 409
          : isNotFound
          ? 404
          : isValidationError
          ? 400
          : 500,
      }
    );
  }
}
