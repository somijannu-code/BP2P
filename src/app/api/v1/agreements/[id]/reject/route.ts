// =============================================================================
// Participant Agreement Explicit Rejection API Route
// POST /api/v1/agreements/[id]/reject
// Phase 25.1: Model A Explicit Individual Participant Rejection (Borrower / Lender)
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LoanAgreementService } from '@/lib/agreements/agreement-service';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { rejectionReason } = body;

    if (!rejectionReason || typeof rejectionReason !== 'string' || rejectionReason.trim().length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVALID_PAYLOAD', error: 'rejectionReason is required for explicit participant rejection.' },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();

    // Determine participant ID and role
    const userRes = await db.query(
      `SELECT participant_id, role FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    const user = userRes.rows[0];

    if (!user || !user.participant_id) {
      return NextResponse.json(
        { success: false, code: 'NO_PARTICIPANT_PROFILE', error: 'User is not linked to an active participant.' },
        { status: 403 }
      );
    }

    const participantId = BigInt(user.participant_id);
    let participantRole: 'BORROWER' | 'LENDER';

    if (auth.isBorrower) {
      participantRole = 'BORROWER';
    } else if (auth.isLender) {
      participantRole = 'LENDER';
    } else {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_ROLE', error: 'Only registered Borrower or Lender can reject agreements.' },
        { status: 403 }
      );
    }

    const updatedAgreement = await LoanAgreementService.recordParticipantRejection(
      BigInt(params.id),
      participantId,
      participantRole,
      BigInt(authUserId),
      rejectionReason.trim(),
      db
    );

    return NextResponse.json({
      success: true,
      role: participantRole,
      agreement: serializeWithBigInt(updatedAgreement),
    });
  } catch (err: any) {
    const status = err.message.includes('NOT_FOUND')
      ? 404
      : err.message.includes('UNAUTHORIZED_PARTICIPANT')
      ? 403
      : err.message.includes('ALREADY_TERMINATED') || err.message.includes('INVALID_STATE')
      ? 409
      : 400;
    return NextResponse.json(
      { success: false, code: 'REJECTION_FAILED', error: redactInternal(err.message) },
      { status }
    );
  }
}
