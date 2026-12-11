// =============================================================================
// Operations Servicing Dashboard API Route
// GET /api/v1/servicing/operations/dashboard
// Phase 26: Servicing Queue, Overdue Tracking, Exceptions & Payment Events
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DashboardService } from '@/lib/servicing/dashboard-service';
import { requireExactRole, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SYSTEM']);

    const dashboard = await DashboardService.getOperationsDashboard();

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
