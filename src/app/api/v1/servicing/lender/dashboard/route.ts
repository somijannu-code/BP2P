// =============================================================================
// Lender Servicing Dashboard API Route
// GET /api/v1/servicing/lender/dashboard
// Phase 26: Model A Individual Lender Attribution & Borrower Privacy
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DashboardService } from '@/lib/servicing/dashboard-service';
import { PostgresConnectionManager } from '@/db/client';
import { authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const db = await PostgresConnectionManager.getClient();

    // Resolve participant ID for lender
    let lenderId: bigint | undefined;

    if (auth.role === 'LENDER') {
      const partRes = await db.query(
        `SELECT participant_id FROM auth_users WHERE id = $1 AND role = 'LENDER';`,
        [authUserId]
      );
      if (partRes.rows.length === 0 || !partRes.rows[0].participant_id) {
        return NextResponse.json(
          { success: false, code: 'LENDER_NOT_FOUND', error: 'No lender profile found for authenticated user.' },
          { status: 404 }
        );
      }
      lenderId = BigInt(partRes.rows[0].participant_id);
    } else if (['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'].includes(auth.role || '')) {
      const queryLenderId = req.nextUrl.searchParams.get('lenderId');
      if (queryLenderId) {
        lenderId = BigInt(queryLenderId);
      } else {
        return NextResponse.json(
          { success: false, code: 'MISSING_PARAM', error: 'lenderId query parameter is required for staff roles.' },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED_ROLE', error: 'Only lenders or servicing staff can access lender servicing dashboard.' },
        { status: 403 }
      );
    }

    const dashboard = await DashboardService.getLenderDashboard(lenderId);

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        data: dashboard,
      }),
      { status: 200 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'DASHBOARD_ERROR',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
