// =============================================================================
// Participant Agreement Acceptance API Route
// POST /api/v1/agreements/[id]/accept
// Phase 25: Model A Explicit Individual Acceptance (Borrower / Lender)
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LoanAgreementService } from '@/lib/agreements/agreement-service';
import { PostgresConnectionManager } from '@/db/client';
import { recordKfsAcknowledgement } from '@/lib/borrower/kfs';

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
    const { expectedContentHash, commitmentId, acceptanceMethod, kfsHash } = body;

    if (acceptanceMethod && acceptanceMethod !== 'EXPLICIT_AFFIRMATIVE_CLICK') {
      return NextResponse.json(
        {
          success: false,
          code: 'UNSUPPORTED_ACCEPTANCE_METHOD',
          error: `Acceptance method '${acceptanceMethod}' is reserved for future licensed Certifying Authority integration (IT Act 2000 Section 3/3A) and cannot be used in sandbox.`,
        },
        { status: 400 }
      );
    }

    if (!expectedContentHash || typeof expectedContentHash !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_PAYLOAD', error: 'expectedContentHash is required for cryptographic integrity.' },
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
    const ipAddress = req.headers.get('x-forwarded-for') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'Bankscart-Browser/1.0';

    if (auth.isBorrower) {
      // Phase 73: the borrower must have read the Key Fact Statement for these exact terms before signing.
      if (!kfsHash || typeof kfsHash !== 'string') {
        return NextResponse.json(
          { success: false, code: 'KFS_ACKNOWLEDGEMENT_REQUIRED', error: 'Read the Key Fact Statement and tick that you have read it before signing.' },
          { status: 400 }
        );
      }
      try {
        await recordKfsAcknowledgement({
          agreementId: String(params.id), borrowerParticipantId: participantId.toString(), authUserId,
          kfsHash, ipAddress, userAgent,
        }, db);
      } catch (kfsErr: any) {
        const m = String(kfsErr?.message || '');
        const code = m.startsWith('KFS_CHANGED') ? 'KFS_CHANGED' : m.includes('NOT_FOUND') ? 'NOT_FOUND' : 'KFS_ACKNOWLEDGEMENT_FAILED';
        return NextResponse.json(
          { success: false, code, error: code === 'KFS_ACKNOWLEDGEMENT_FAILED' ? 'We could not record that you read the Key Fact Statement. Try again.' : redactInternal(m) },
          { status: code === 'NOT_FOUND' ? 404 : code === 'KFS_CHANGED' ? 409 : 503 }
        );
      }
      const result = await LoanAgreementService.recordBorrowerAcceptance(
        BigInt(params.id),
        participantId,
        BigInt(authUserId),
        expectedContentHash,
        ipAddress,
        userAgent,
        db
      );

      return NextResponse.json({
        success: true,
        role: 'BORROWER',
        agreement: serializeWithBigInt(result.agreement),
        acceptance: serializeWithBigInt(result.acceptance),
      });
    } else if (auth.isLender) {
      if (!commitmentId) {
        return NextResponse.json(
          { success: false, code: 'COMMITMENT_ID_REQUIRED', error: 'commitmentId is required for lender agreement acceptance.' },
          { status: 400 }
        );
      }

      const result = await LoanAgreementService.recordLenderAcceptance(
        BigInt(params.id),
        participantId,
        BigInt(authUserId),
        BigInt(commitmentId),
        expectedContentHash,
        ipAddress,
        userAgent,
        db
      );

      return NextResponse.json({
        success: true,
        role: 'LENDER',
        agreement: serializeWithBigInt(result.agreement),
        acceptance: serializeWithBigInt(result.acceptance),
      });
    } else {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_ROLE', error: 'Only registered Borrower or Lender can accept agreements.' },
        { status: 403 }
      );
    }
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const status = err.message.includes('NOT_FOUND') ? 404 : err.message.includes('DUPLICATE') || err.message.includes('MISMATCH') || err.message.includes('INVALID_STATE') ? 409 : 400;
    return NextResponse.json(
      { success: false, code: 'ACCEPTANCE_FAILED', error: redactInternal(err.message) },
      { status }
    );
  }
}
