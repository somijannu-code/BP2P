// Phase 92: changes that need two people.
// GET  /api/v1/admin/access-requests — requests this role may see, open ones first.
// POST /api/v1/admin/access-requests — { kind: 'AUTHENTICATOR_RESET', targetAuthUserId, reason }: ask for a colleague's
//      authenticator to be reset. (Invitations, role changes and settings are asked for on their own screens.)
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { AccessRequests, accessSchemaReady } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER', 'AUDITOR']);
    const schemaReady = await accessSchemaReady();
    const requests = schemaReady ? await AccessRequests.list(staffActor(req, auth)) : [];
    return NextResponse.json({ success: true, schemaReady, requests }, { headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const b = await req.json().catch(() => ({}));
    if (b?.kind !== 'AUTHENTICATOR_RESET') throw new Error('VALIDATION_ERROR: Unknown request.');
    const request = await AccessRequests.resetAuthenticator(staffActor(req, auth), { targetAuthUserId: b.targetAuthUserId, reason: b.reason });
    return NextResponse.json({ success: true, pendingApproval: true, request }, { status: 202, headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}
