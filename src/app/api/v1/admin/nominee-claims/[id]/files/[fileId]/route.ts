// GET /api/v1/admin/nominee-claims/[id]/files/[fileId] — Phase 91: opens a claimant's document. Only roles that may open
// identity documents (NOMINEE_FILE_ROLES). Every opening is written to the audit log.
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { fileDownload, openClaimFile } from '@/lib/cases/files';
import { caseErrorResponse, NEEDS_080 } from '@/lib/cases/http';
import { nomineeClaimsReady } from '@/lib/compliance/nominee-claims';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string; fileId: string }> }) {
  try {
    const { id, fileId } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER']);
    const db = await PostgresConnectionManager.getClient();
    if (!(await nomineeClaimsReady(db))) throw new Error(NEEDS_080);
    const file = await openClaimFile(db, id, fileId);
    const actor = staffActor(req, auth);
    await recordAdminAuditEvent({ auth, client: db, actionType: 'NOMINEE_CLAIM_FILE_OPENED', targetEntityType: 'NOMINEE_CLAIM', targetEntityId: id, ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { fileId } });
    return fileDownload(file);
  } catch (err) {
    return caseErrorResponse(err);
  }
}
