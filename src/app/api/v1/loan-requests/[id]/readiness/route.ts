// =============================================================================
// Bankscart Loan Request Formation Readiness API Route
// GET  /api/v1/loan-requests/[id]/readiness -> Fetch readiness report (IDOR protected, Borrower Redaction)
// POST /api/v1/loan-requests/[id]/readiness -> Trigger on-demand readiness evaluation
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

    const db = await PostgresConnectionManager.getClient();
    const isOps = auth.isOperations || auth.role === 'ADMIN';

    // 1. Fetch loan request to verify ownership (BOLA / IDOR Protection)
    const lrRes = await db.query(
      `SELECT id, auth_user_id, borrower_id, status FROM borrower_loan_requests WHERE id = $1;`,
      [params.id]
    );

    if (lrRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'Loan request not found.' },
        { status: 404 }
      );
    }

    const loanRequest = lrRes.rows[0];

    // Non-operations users must own the loan request
    if (!isOps && loanRequest.auth_user_id.toString() !== authUserId.toString()) {
      return NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN_IDOR',
          error: 'You do not have permission to view readiness for this loan request.',
        },
        { status: 403 }
      );
    }

    // 2. Fetch or compute latest readiness evaluation
    let evaluation = await LoanFormationReadinessService.getLatestReadinessForLoanRequest(
      params.id,
      db
    );

    if (!evaluation) {
      // Evaluate on-demand
      evaluation = await LoanFormationReadinessService.evaluateLoanFormationReadiness(
        {
          loanRequestId: params.id,
          actorUserId: BigInt(authUserId),
          actorRole: isOps ? 'OPERATIONS' : 'BORROWER',
        },
        db
      );
    }

    // 3. For borrowers, redact sensitive lender PII & internal dual-control artifacts
    if (!isOps) {
      const redactedResponse = {
        id: evaluation.id,
        evaluationUuid: evaluation.evaluationUuid,
        loanRequestId: evaluation.loanRequestId,
        requestedPrincipalPaise: evaluation.requestedPrincipalPaise,
        eligibleCommittedPaise: evaluation.eligibleCommittedPaise,
        remainingPrincipalPaise: evaluation.remainingPrincipalPaise,
        commitmentProgressBps: evaluation.commitmentProgressBps,
        eligibleLenderCount: evaluation.eligibleLenderCount,
        aggregationState: evaluation.aggregationState,
        readinessStatus: evaluation.readinessStatus,
        isFormationReady: evaluation.isFormationReady,
        blockers: evaluation.blockers,
        gateResults: evaluation.gateResults.map((g) => ({
          gateId: g.gateId,
          name: g.name,
          passed: g.passed,
          reason: g.reason,
        })),
        updatedAt: evaluation.updatedAt,
      };

      return NextResponse.json({
        success: true,
        readiness: serializeWithBigInt(redactedResponse),
      });
    }

    // Operations / Admin gets the complete unredacted readiness evaluation
    return NextResponse.json({
      success: true,
      readiness: serializeWithBigInt(evaluation),
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to fetch readiness evaluation.';
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: 500 }
    );
  }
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

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const isOps = auth.isOperations || auth.role === 'ADMIN';
    const db = await PostgresConnectionManager.getClient();

    // Verify ownership
    const lrRes = await db.query(
      `SELECT id, auth_user_id FROM borrower_loan_requests WHERE id = $1;`,
      [params.id]
    );

    if (lrRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'Loan request not found.' },
        { status: 404 }
      );
    }

    if (!isOps && lrRes.rows[0].auth_user_id.toString() !== authUserId.toString()) {
      return NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN_IDOR',
          error: 'You do not have permission to trigger readiness evaluation for this loan request.',
        },
        { status: 403 }
      );
    }

    const evaluation = await LoanFormationReadinessService.evaluateLoanFormationReadiness(
      {
        loanRequestId: params.id,
        actorUserId: BigInt(authUserId),
        actorRole: isOps ? 'OPERATIONS' : 'BORROWER',
      },
      db
    );

    // For borrowers, redact sensitive lender PII & internal dual-control artifacts (SEC-23-01)
    if (!isOps) {
      const redactedResponse = {
        id: evaluation.id,
        evaluationUuid: evaluation.evaluationUuid,
        loanRequestId: evaluation.loanRequestId,
        requestedPrincipalPaise: evaluation.requestedPrincipalPaise,
        eligibleCommittedPaise: evaluation.eligibleCommittedPaise,
        remainingPrincipalPaise: evaluation.remainingPrincipalPaise,
        commitmentProgressBps: evaluation.commitmentProgressBps,
        eligibleLenderCount: evaluation.eligibleLenderCount,
        aggregationState: evaluation.aggregationState,
        readinessStatus: evaluation.readinessStatus,
        isFormationReady: evaluation.isFormationReady,
        blockers: evaluation.blockers,
        gateResults: evaluation.gateResults.map((g) => ({
          gateId: g.gateId,
          name: g.name,
          passed: g.passed,
          reason: g.reason,
        })),
        updatedAt: evaluation.updatedAt,
      };

      return NextResponse.json({
        success: true,
        message: 'Loan formation readiness evaluated successfully under atomic lock.',
        readiness: serializeWithBigInt(redactedResponse),
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Loan formation readiness evaluated successfully under atomic lock.',
      readiness: serializeWithBigInt(evaluation),
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to evaluate loan formation readiness.';
    return NextResponse.json(
      { success: false, code: 'EVALUATION_ERROR', error: redactInternal(msg) },
      { status: 500 }
    );
  }
}
