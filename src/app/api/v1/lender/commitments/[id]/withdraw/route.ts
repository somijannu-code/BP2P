// =============================================================================
// Bankscart Lender Commitment Withdrawal API Route
// POST /api/v1/lender/commitments/[id]/withdraw
// Phase 22: Lender Commitment Workflow Foundation
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LenderCommitmentService } from '@/lib/lender-commitment/service';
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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to withdraw commitment.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const commitmentId = BigInt(params.id);
    const body = await req.json().catch(() => ({}));
    const reason = body.reason || 'Lender voluntarily withdrew commitment prior to funding closure';

    const db = await PostgresConnectionManager.getClient();
    const userRes = await db.query(
      `SELECT participant_id FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    // A commitment always belongs to a lender participant: never fall back to the login id.
    if (auth.role !== 'LENDER' || !userRes.rows[0]?.participant_id) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only a signed-in lender account can do this.' },
        { status: 403 }
      );
    }
    const lenderId = BigInt(userRes.rows[0].participant_id);

    const withdrawnCommitment = await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId,
      lenderId,
      authUserId: BigInt(authUserId),
      reason,
    });

    return NextResponse.json({
      success: true,
      message: 'Commitment withdrawn successfully and listing capacity released.',
      data: serializeWithBigInt(withdrawnCommitment),
      commitment: serializeWithBigInt(withdrawnCommitment),
    });
  } catch (err: any) {
    const isForbidden = err.message?.includes('Unauthorized');
    const isValidationError = err.message?.includes('cannot be withdrawn') || err.message?.includes('reason');

    let status = 500;
    let code = 'WITHDRAWAL_FAILED';

    if (isForbidden) {
      status = 403;
      code = 'FORBIDDEN';
    } else if (isValidationError) {
      status = 400;
      code = 'VALIDATION_ERROR';
    }

    return NextResponse.json(
      {
        success: false,
        code,
        error: redactInternal(err.message) || 'Failed to withdraw commitment.',
      },
      { status }
    );
  }
}
