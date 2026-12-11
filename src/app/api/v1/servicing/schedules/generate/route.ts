// =============================================================================
// Generate Repayment Schedule API Route
// POST /api/v1/servicing/schedules/generate
// Phase 26: Immutable Repayment Schedule Generation from Accepted Agreements
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentScheduleService } from '@/lib/servicing/schedule-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS', 'SYSTEM']);

    const authUserId = resolveActorUserId(auth);
    const actorRole = auth.role;

    const body = await req.json();
    const { agreementId } = body;

    if (!agreementId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_PAYLOAD', error: 'agreementId is required.' },
        { status: 400 }
      );
    }

    // Phase 65C: a repayment schedule exists only once the loan has been disbursed (it is created
    // automatically at settlement, anchored to the value date); this route re-fetches it idempotently.
    const db = await PostgresConnectionManager.getClient();
    const ag = (await db.query(`SELECT status FROM p2p_loan_agreements WHERE id = $1;`, [String(agreementId)])).rows[0];
    if (!ag) {
      return NextResponse.json({ success: false, code: 'AGREEMENT_NOT_FOUND', error: 'Agreement not found.' }, { status: 404 });
    }
    if (ag.status !== 'DISBURSED') {
      return NextResponse.json(
        { success: false, code: 'SCHEDULE_REQUIRES_DISBURSEMENT', error: `Agreement is '${ag.status}'; the repayment schedule is created at disbursement.` },
        { status: 409 }
      );
    }

    const result = await RepaymentScheduleService.generateRepaymentSchedule(
      BigInt(agreementId),
      BigInt(authUserId),
      actorRole
    );

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: result.isExisting
          ? 'Repayment schedule already exists for this agreement.'
          : 'Repayment schedule successfully generated.',
        data: result,
      }),
      { status: result.isExisting ? 200 : 201 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'SCHEDULE_GENERATION_FAILED',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
