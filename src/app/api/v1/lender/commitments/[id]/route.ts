// =============================================================================
// Bankscart Lender Commitment Details & Audit Lineage API Route
// GET /api/v1/lender/commitments/[id]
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

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to view commitment.' },
        { status: 401 }
      );
    }

    const commitmentId = BigInt(params.id);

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

    const result = await LenderCommitmentService.getLenderCommitmentDetails(
      commitmentId,
      lenderId,
      false // lenders only reach this point (checked above): always scoped to the caller's own commitment
    );

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(result),
      commitment: serializeWithBigInt(result.commitment),
      events: serializeWithBigInt(result.events),
    });
  } catch (err: any) {
    const isForbidden = err.message?.includes('Unauthorized');
    const isNotFound = err.message?.includes('not found');

    let status = 500;
    let code = 'FETCH_FAILED';

    if (isForbidden) {
      status = 403;
      code = 'FORBIDDEN';
    } else if (isNotFound) {
      status = 404;
      code = 'NOT_FOUND';
    }

    return NextResponse.json(
      {
        success: false,
        code,
        error: redactInternal(err.message) || 'Failed to fetch commitment details.',
      },
      { status }
    );
  }
}
