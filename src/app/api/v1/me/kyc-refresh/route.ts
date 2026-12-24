// Phase 93: the signed-in customer's own KYC refresh.
// GET  — when it is due and what they can do.
// POST — { kind: NOTHING_CHANGED | CHANGED, accepted: true, version }.
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { participantForAuthUser } from '@/lib/notifications/lifecycle';
import { clientIp } from '@/lib/security/request-throttle';
import { customerRefresh, declare } from '@/lib/compliance/kyc-refresh';
import { NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const pid = await participantForAuthUser(resolveActorUserId(auth));
    return NextResponse.json({ success: true, ...(pid ? await customerRefresh(await getDb(), pid) : { schemaReady: true, due: null }) }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const authUserId = resolveActorUserId(auth);
    const pid = await participantForAuthUser(authUserId);
    if (!pid) throw new Error('NOT_ALLOWED_NOW: Finish verifying your identity first.');
    const b = await req.json().catch(() => ({}));
    const r = await declare({ participantId: pid, authUserId, kind: String(b?.kind || ''), accepted: b?.accepted, version: b?.version, ip: clientIp(req), userAgent: req.headers.get('user-agent') || undefined });
    return NextResponse.json({ success: true, ...r, ...(await customerRefresh(await getDb(), pid)) }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
