// Phase 93: one suspicious-activity case. ADMIN and COMPLIANCE only; every look is recorded.
// GET  — the case and its history.
// POST — { action: START_REVIEW | ADD_NOTE | LINK_CUSTOMERS | PROPOSE | DECIDE | RECORD_FILING, … }. Nothing is filed from here.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { staffActor } from '@/lib/staff/tx';
import { actOnCase, viewCase } from '@/lib/compliance/suspicious-activity';
import { NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    return NextResponse.json({ success: true, case: await viewCase(staffActor(req, auth), id) }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    await actOnCase(staffActor(req, auth), id, await req.json().catch(() => ({})));
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
