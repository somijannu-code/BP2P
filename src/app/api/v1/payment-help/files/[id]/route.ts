// GET /api/v1/payment-help/files/[id] — Phase 91: opens a file on a payment-help request. The borrower who made the
// request, or staff who work on these requests. Every opening by staff is written to the audit log.
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { fileDownload, openHelpFile } from '@/lib/cases/files';
import { caseErrorResponse, ownParticipantId } from '@/lib/cases/http';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS']);
    const db = await PostgresConnectionManager.getClient();
    const file = await openHelpFile(db, id, auth.role === 'BORROWER' ? ownParticipantId(auth) : undefined);
    if (auth.role !== 'BORROWER') await recordAdminAuditEvent({ auth, client: db, actionType: 'PAYMENT_HELP_FILE_OPENED', targetEntityType: 'PAYMENT_HELP', targetEntityId: String(file.caseId), details: { fileId: id } });
    return fileDownload(file);
  } catch (err) {
    return caseErrorResponse(err);
  }
}
