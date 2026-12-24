// Phase 90: GET /api/v1/admin/underwriting/[requestId] -> one loan request with everything needed to decide it.
// Actions stay where they were: POST /api/v1/admin/underwriting (review) and /api/v1/admin/income-checks (income).
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { resolveActorUserId } from '@/lib/auth/route-auth';
import { INCOME_CHECKER_ROLES, INCOME_MAKER_ROLES } from '@/lib/income/income-check-service';
import { loadUnderwritingRequest } from '@/lib/underwriting/request-detail';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ requestId: string }> }) {
  try {
    const { requestId } = await context.params;
    const auth = await AdminRbacService.authorize(req, 'VIEW_UNDERWRITING_QUEUE');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) throw new Error('NOT_FOUND: That loan request was not found.');
    const db = await PostgresConnectionManager.getClient();
    const userId = resolveActorUserId(auth);
    const can = (p: Parameters<typeof AdminRbacService.hasPermission>[1]) => AdminRbacService.hasPermission(auth, p);
    const canSeeDocuments = can('VIEW_BORROWER_DOCUMENTS');
    const detail = await loadUnderwritingRequest(db, requestId, { userId, canSeeDocuments });
    if (!detail) throw new Error('NOT_FOUND: That loan request was not found.');
    await recordAdminAuditEvent({
      auth, actionType: 'ADMIN_LOAN_REQUEST_VIEWED', targetEntityType: 'BORROWER_LOAN_REQUEST', targetEntityId: requestId, client: db,
      details: { participantId: detail.borrower.participantId, documentsListed: canSeeDocuments },
    });
    return NextResponse.json(
      {
        success: true, ...detail,
        viewer: {
          userId, role: auth.role,
          canReview: can('PERFORM_UNDERWRITING_REVIEW'),
          canDecide: ['ADMIN', 'OPERATIONS_CHECKER', 'UNDERWRITER'].includes(auth.role),
          canRecordIncome: INCOME_MAKER_ROLES.includes(auth.role),
          canCheckIncome: INCOME_CHECKER_ROLES.includes(auth.role),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
