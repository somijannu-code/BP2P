// Phase 95: POST /api/v1/servicing/cases/[id]/assign { assigneeUserId | null } — who follows this case up.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { followUpActor, followUpErrorResponse, NO_STORE } from '@/lib/servicing/follow-up-http';
import { assignCase } from '@/lib/servicing/follow-ups';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json({ success: true, ...(await assignCase(followUpActor(req, auth), id, body?.assigneeUserId)) }, { headers: NO_STORE });
  } catch (err) {
    return followUpErrorResponse(err);
  }
}
