// =============================================================================
// Repayment Schedule Retrieval API Route
// GET /api/v1/servicing/schedules/[id]
// Phase 26: Model A Repayment Schedule & Installment Progress
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { RepaymentScheduleService } from '@/lib/servicing/schedule-service';
import { authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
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

    const agreementId = BigInt(params.id);
    const db = await PostgresConnectionManager.getClient();

    const isOps = auth.isOperations || auth.isCompliance || auth.role === 'ADMIN';
    if (!isOps) {
      const userRes = await db.query(
        `SELECT participant_id FROM auth_users WHERE id = $1;`,
        [authUserId]
      );
      const callerParticipantId = userRes.rows[0]?.participant_id?.toString();

      const agreementRes = await db.query(
        `SELECT borrower_id FROM p2p_loan_agreements WHERE id = $1;`,
        [params.id]
      );
      if (agreementRes.rows.length === 0) {
        return NextResponse.json(
          { success: false, code: 'NOT_FOUND', error: `Agreement ${params.id} not found.` },
          { status: 404 }
        );
      }

      const borrowerId = agreementRes.rows[0].borrower_id?.toString();
      const isBorrower = callerParticipantId && borrowerId === callerParticipantId;

      let isLender = false;
      if (!isBorrower && callerParticipantId) {
        const partRes = await db.query(
          `SELECT 1 FROM p2p_loan_agreement_lender_participations 
           WHERE agreement_id = $1 AND lender_id = $2 LIMIT 1;`,
          [params.id, callerParticipantId]
        );
        isLender = partRes.rows.length > 0;
      }

      if (!isBorrower && !isLender) {
        return NextResponse.json(
          {
            success: false,
            code: 'FORBIDDEN_IDOR',
            error: 'You do not have authorization to view this repayment schedule.',
          },
          { status: 403 }
        );
      }
    }

    const result = await RepaymentScheduleService.getRepaymentSchedule(agreementId);

    if (!result.schedule) {
      return NextResponse.json(
        { success: false, code: 'SCHEDULE_NOT_FOUND', error: `Repayment schedule for agreement ${params.id} does not exist.` },
        { status: 404 }
      );
    }

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        data: result,
      }),
      { status: 200 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'RETRIEVAL_FAILED',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
