// =============================================================================
// Bankscart Loan Formation Readiness Item API Route
// GET /api/v1/loan-formation/readiness/[id]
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
    const evaluation = await LoanFormationReadinessService.getReadinessEvaluation(params.id, db);

    const isOps = auth.isOperations || auth.role === 'ADMIN';

    // IDOR check: if borrower, must own the loan request
    if (!isOps) {
      const lrRes = await db.query(
        `SELECT auth_user_id FROM borrower_loan_requests WHERE id = $1;`,
        [evaluation.loanRequestId]
      );
      if (lrRes.rows.length === 0 || lrRes.rows[0].auth_user_id.toString() !== authUserId.toString()) {
        return NextResponse.json(
          {
            success: false,
            code: 'FORBIDDEN_IDOR',
            error: 'You do not have permission to view this readiness evaluation.',
          },
          { status: 403 }
        );
      }

      // Redact lender PII for borrower
      const redacted = {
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
        evaluation: serializeWithBigInt(redacted),
      });
    }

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
