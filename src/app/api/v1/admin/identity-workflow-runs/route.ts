// =============================================================================
// Phase 68: GET /api/v1/admin/identity-workflow-runs — recent hosted identity runs for the KYC queue.
// Check outcomes and result fields only; no links or images.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { IdentityWorkflowService } from '@/lib/kyc/identity/identity-workflow-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_KYC_QUEUE');
    const limit = Number(req.nextUrl.searchParams.get('limit') || 50);
    const runs = await IdentityWorkflowService.recentForStaff(Number.isFinite(limit) ? limit : 50);
    return NextResponse.json({ success: true, runs });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
