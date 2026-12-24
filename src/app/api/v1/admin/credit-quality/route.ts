// Phase 90: GET /api/v1/admin/credit-quality -> paid-out loans by grade, month, purpose and income basis: how much is
// outstanding, overdue and written off. Counts and amounts only, no borrower details. Read only.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { creditQuality } from '@/lib/reporting/credit-quality';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_REPORTS_ANALYTICS');
    const db = await PostgresConnectionManager.getClient();
    return NextResponse.json({ success: true, report: await creditQuality(db) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
