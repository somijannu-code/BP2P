import { NextRequest, NextResponse } from 'next/server';
import { ServicingReconciliationEngine } from '@/lib/servicing/reconciliation';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, authErrorResponse } from '@/lib/auth/route-auth';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    requireExactRole(auth, ['OPERATIONS', 'ADMIN', 'SYSTEM']);

    const batches = await ServicingReconciliationEngine.listBatches(20);
    const safeBatches = JSON.parse(
      JSON.stringify(batches, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );
    return NextResponse.json({
      success: true,
      count: safeBatches.length,
      data: safeBatches,
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    RBACGuard.requireCsrfForCookieMutation(request, auth);
    requireExactRole(auth, ['OPERATIONS', 'ADMIN', 'SYSTEM']);

    const body = await request.json().catch(() => ({}));
    const reconciliationDate = body.reconciliationDate || istBusinessDate();

    const result = await ServicingReconciliationEngine.run5WayReconciliation(reconciliationDate);
    const safeResult = JSON.parse(
      JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: safeResult.is_5way_balanced
        ? '5-Way Servicing Reconciliation internally balanced in development sandbox'
        : 'Reconciliation completed with discrepancies flagged',
      data: safeResult,
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}
