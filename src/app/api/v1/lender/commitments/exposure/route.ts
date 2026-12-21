// =============================================================================
// Bankscart Lender Exposure API Route
// GET /api/v1/lender/commitments/exposure
// Phase 22: Lender Commitment Workflow Foundation
// Regulatory Baseline: RBI NBFC-P2P Master Directions 2025 (Paragraph 26)
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LenderExposureService } from '@/lib/lender-commitment/exposure-service';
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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to view lender exposure.' },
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

    const exposure = await LenderExposureService.calculateLenderExposure(
      lenderId,
      BigInt(authUserId),
      0n,
      undefined,
      db
    );

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(exposure),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'EXPOSURE_ERROR', error: redactInternal(err.message) || 'Failed to calculate lender exposure.' },
      { status: 500 }
    );
  }
}
