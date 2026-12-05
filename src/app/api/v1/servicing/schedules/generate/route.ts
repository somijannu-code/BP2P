// =============================================================================
// Generate Repayment Schedule API Route
// POST /api/v1/servicing/schedules/generate
// Phase 26: Immutable Repayment Schedule Generation from Accepted Agreements
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentScheduleService } from '@/lib/servicing/schedule-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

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
        error: error.message,
      },
      { status: 400 }
    );
  }
}
