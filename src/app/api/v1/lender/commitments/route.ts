// =============================================================================
// Bankscart Lender Commitments Collection API Route
// GET  /api/v1/lender/commitments -> List active portfolio & commitment history
// POST /api/v1/lender/commitments -> Create initial commitment draft in PENDING_CONFIRMATION
// Phase 22: Lender Commitment Workflow Foundation
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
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

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to view commitments.' },
        { status: 401 }
      );
    }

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

    const portfolio = await LenderCommitmentService.getLenderCommitmentPortfolio(
      lenderId,
      BigInt(authUserId)
    );

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(portfolio),
      commitments: serializeWithBigInt(portfolio.commitments),
      exposure: serializeWithBigInt(portfolio.exposure),
      totalCommittedPaise: portfolio.totalCommittedPaise.toString(),
      activeCommitmentsCount: portfolio.activeCommitmentsCount,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'PORTFOLIO_ERROR', error: redactInternal(err.message) || 'Failed to fetch commitments.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to create commitment.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const listingIdRaw = body.listingId || body.marketplaceListingId;
    const amountPaiseRaw = body.amountPaise || body.commitmentAmountPaise;
    const idempotencyKey = body.idempotencyKey || req.headers.get('x-idempotency-key') || undefined;

    if (!listingIdRaw) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'marketplaceListingId is required.' },
        { status: 400 }
      );
    }

    if (amountPaiseRaw === undefined || amountPaiseRaw === null) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'commitmentAmountPaise is required.' },
        { status: 400 }
      );
    }

    let commitmentAmountPaise: bigint;
    try {
      commitmentAmountPaise = BigInt(amountPaiseRaw);
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'commitmentAmountPaise must be a valid integer.' },
        { status: 400 }
      );
    }

    const marketplaceListingId = BigInt(listingIdRaw);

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

    const commitment = await LenderCommitmentService.createCommitmentDraft({
      lenderId,
      authUserId: BigInt(authUserId),
      marketplaceListingId,
      commitmentAmountPaise,
      idempotencyKey,
    });

    return NextResponse.json(
      {
        success: true,
        data: serializeWithBigInt(commitment),
        commitment: serializeWithBigInt(commitment),
      },
      { status: 201 }
    );
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const isValidationError =
      err.message?.includes('exceeds') ||
      err.message?.includes('breach') ||
      err.message?.includes('greater than zero') ||
      err.message?.includes('below the minimum') ||
      err.message?.includes('already exists') ||
      err.message?.includes('not available');

    return NextResponse.json(
      {
        success: false,
        code: isValidationError ? 'VALIDATION_ERROR' : 'COMMITMENT_CREATION_FAILED',
        error: redactInternal(err.message) || 'Failed to create commitment draft.',
      },
      { status: isValidationError ? 400 : 500 }
    );
  }
}
