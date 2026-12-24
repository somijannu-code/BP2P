// POST /api/v1/admin/staff/setup-links/[id] — Phase 92: { action: 'SEND' } sends the set-up link (again; any earlier link
// stops working) or { action: 'CANCEL', reason }. Invitations: ADMIN. Authenticator resets: ADMIN or COMPLIANCE.
// The link is returned only in the sandbox with no email set up, and only to the person who asked for it.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { accessSchemaReady, SCHEMA_MISSING } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { StaffSetupLinks } from '@/lib/staff/setup-links';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    if (!(await accessSchemaReady())) throw new Error(SCHEMA_MISSING);
    const b = await req.json().catch(() => ({}));
    const actor = staffActor(req, auth);
    if (b?.action === 'SEND') return NextResponse.json({ success: true, ...(await StaffSetupLinks.send(actor, id)) }, { headers: NO_STORE });
    if (b?.action === 'CANCEL') {
      await StaffSetupLinks.cancel(actor, id, b.reason);
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    }
    throw new Error('VALIDATION_ERROR: Unknown action.');
  } catch (err) {
    return accessErrorResponse(err);
  }
}
