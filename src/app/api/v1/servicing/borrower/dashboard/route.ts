// =============================================================================
// Borrower Servicing Dashboard API Route
// GET /api/v1/servicing/borrower/dashboard
// Phase 26: Borrower-Scoped Servicing, Schedule Progress & Co-Lender Privacy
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

    // Resolve participant ID for borrower
    let borrowerId: bigint | undefined;

    if (auth.role === 'BORROWER') {
      const userRes = await db.query(
        `SELECT participant_id FROM auth_users WHERE id = $1 AND role = 'BORROWER';`,
        [authUserId?.toString()]
      );
      if (userRes.rows.length === 0 || !userRes.rows[0].participant_id) {
        return NextResponse.json(
          { success: false, code: 'BORROWER_NOT_FOUND', error: 'No borrower profile found for authenticated user.' },
          { status: 404 }
        );
      }
      borrowerId = BigInt(userRes.rows[0].participant_id);
    } else if (['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'].includes(auth.role || '')) {
      const queryBorrowerId = req.nextUrl.searchParams.get('borrowerId');
      if (queryBorrowerId) {
        borrowerId = BigInt(queryBorrowerId);
      } else {
        return NextResponse.json(
          { success: false, code: 'MISSING_PARAM', error: 'borrowerId query parameter is required for staff roles.' },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED_ROLE', error: 'Only borrowers or servicing staff can access borrower servicing dashboard.' },
        { status: 403 }
      );
    }

    const dashboard = await DashboardService.getBorrowerDashboard(borrowerId);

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
