// =============================================================================
// Phase 82: GET /api/v1/admin/outbox — sandbox email outbox (read-only, ADMIN / COMPLIANCE).
// Emails the platform would have sent while no email provider is configured. Sandbox only:
// refuses with 404 outside the sandbox. Reset links and one-time codes were withheld at write time.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { listSandboxEmails, sandboxOutboxAllowed } from '@/lib/notifications/sandbox-outbox';
import { redactInternal } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    if (!sandboxOutboxAllowed()) {
      return NextResponse.json({ success: false, code: 'NOT_AVAILABLE', error: 'The email outbox exists only in the sandbox.' }, { status: 404 });
    }
    const limit = Number(req.nextUrl.searchParams.get('limit') || 50);
    const recipient = (req.nextUrl.searchParams.get('recipient') || '').slice(0, 320);
    const db = await PostgresConnectionManager.getClient();
    const emails = await listSandboxEmails(db as any, { limit, recipient });
    return NextResponse.json({ success: true, retentionDays: 30, emails }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: redactInternal(String((err as any)?.message || err)) || 'Could not load the outbox.' }, { status: 500 });
  }
}
