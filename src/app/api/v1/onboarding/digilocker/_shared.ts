// Shared helpers for the DigiLocker / selfie routes (Phase 72).
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { CHECK_UNAVAILABLE_MESSAGE } from '@/lib/kyc/identity/digilocker-selfie-service';

export async function customerContext(req: NextRequest, mutation: boolean) {
  const auth = await RBACGuard.extractAuthVerified(req);
  requireExactRole(auth, ['BORROWER', 'LENDER']);
  if (mutation) RBACGuard.requireCsrfForCookieMutation(req, auth);
  const authUserId = resolveActorUserId(auth);
  const db = await PostgresConnectionManager.getClient();
  const pid = (await db.query('SELECT participant_id FROM auth_users WHERE id = $1;', [authUserId])).rows[0]?.participant_id;
  const participantId = Number(pid ?? auth.userId);
  if (!Number.isSafeInteger(participantId) || participantId <= 0) throw new Error('Authentication Required: no customer record for this login.');
  return { auth, authUserId, participantId, role: auth.role as 'BORROWER' | 'LENDER' };
}

export function identityDocsError(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'IDENTITY_CHECK_ERROR';
  const text = msg.replace(/^[A-Z][A-Z0-9_]+:\s*/, '');
  if (code === 'DIGILOCKER_PROVIDER_UNAVAILABLE') {
    return NextResponse.json({ success: false, code, error: CHECK_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  const status = code === 'DIGILOCKER_UNAVAILABLE' ? 409 : /^(DIGILOCKER_SESSION_INVALID|SELFIE_INVALID|SELFIE_NEEDS_AADHAAR)$/.test(code) ? 400 : 500;
  return NextResponse.json({ success: false, code, error: status === 500 ? 'Something went wrong. Please try again.' : text }, { status });
}
