// =============================================================================
// Generate Repayment Schedule API Route
// POST /api/v1/servicing/schedules/generate
// Phase 26: Immutable Repayment Schedule Generation from Accepted Agreements
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentScheduleService } from '@/lib/servicing/schedule-service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    RBACGuard.requireRole(auth, ['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS', 'SYSTEM']);

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : 1);
    const actorRole = auth.role || 'OPERATIONS_MAKER';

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
