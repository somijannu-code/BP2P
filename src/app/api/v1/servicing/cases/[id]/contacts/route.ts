// Phase 95: POST /api/v1/servicing/cases/[id]/contacts — logs one contact with a borrower about an overdue loan, with an
// optional promise to pay and next step. Refuses contacts outside 8 am to 7 pm India time. Contacts nobody itself.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { followUpActor, followUpErrorResponse, NO_STORE } from '@/lib/servicing/follow-up-http';
import { logContact } from '@/lib/servicing/follow-ups';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const saved = await logContact(followUpActor(req, auth), id, body && typeof body === 'object' ? body : {});
    return NextResponse.json({ success: true, contactId: saved.id }, { status: saved.repeated ? 200 : 201, headers: NO_STORE });
  } catch (err) {
    return followUpErrorResponse(err);
  }
}
