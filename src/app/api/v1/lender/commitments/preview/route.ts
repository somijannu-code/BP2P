// =============================================================================
// Bankscart Lender Commitment Preview API Route
// POST /api/v1/lender/commitments/preview
// Phase 22: Model A Manual Marketplace & Borrower Opportunity Discovery
// Regulatory Baseline: RBI NBFC-P2P Master Directions 2025 (Paragraphs 26, 28, 34, 46)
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

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to preview investment commitment.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const listingIdRaw = body.listingId || body.marketplaceListingId;
    const amountPaiseRaw = body.amountPaise || body.proposedAmountPaise || body.commitmentAmountPaise;

    if (!listingIdRaw) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'listingId is required.' },
        { status: 400 }
      );
    }

    if (amountPaiseRaw === undefined || amountPaiseRaw === null) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'amountPaise is required.' },
        { status: 400 }
      );
    }

    let proposedAmountPaise: bigint;
    try {
      proposedAmountPaise = BigInt(amountPaiseRaw);
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'amountPaise must be a valid integer.' },
        { status: 400 }
      );
    }

    if (proposedAmountPaise <= 0n) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Commitment amount must be greater than zero.' },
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

    const preview = await LenderCommitmentService.previewLenderCommitment({
      lenderId,
      authUserId: BigInt(authUserId),
      marketplaceListingId,
      proposedAmountPaise,
    });

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(preview),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'PREVIEW_ERROR', error: redactInternal(err.message) || 'Failed to preview commitment.' },
      { status: 400 }
    );
  }
}
