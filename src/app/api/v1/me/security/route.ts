// GET  /api/v1/me/security — the signed-in borrower's or lender's sign-in security: two-step status,
//      active sessions (device, masked location, times; never session ids) and recent sign-in activity.
// POST /api/v1/me/security — { action, ... }:
//      CHANGE_PASSWORD { currentPassword, newPassword }   → other sessions are signed out
//      SIGN_OUT_OTHERS                                     → every session except this one
//      SIGN_OUT_SESSION { ref }                            → one of your own sessions
//      TWO_STEP_START                                      → secret + otpauth URI (inactive until confirmed)
//      TWO_STEP_CONFIRM { code }                           → turns two-step sign-in on
//      TWO_STEP_DISABLE { password, code }                 → turns it off
// Customers only (staff MFA is mandatory and admin-managed). CSRF on every POST; repeated wrong
// passwords or codes are rate-limited per account.
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { AccountSecurityService } from '@/lib/auth/account-security';
import { MfaRecoveryService } from '@/lib/auth/mfa-recovery';
import { TotpMfa } from '@/lib/auth/totp';
import { verifyPassword } from '@/lib/auth/staging-auth-service';
import { SecurityRateLimiter } from '@/lib/security/rate-limiter';
import { internalErrorMessage } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, number> = {
  WRONG_PASSWORD: 400, WEAK_PASSWORD: 400, SAME_PASSWORD: 400, INVALID_CODE: 400, INVALID_SESSION: 404,
  TWO_STEP_ALREADY_ON: 409, TWO_STEP_NOT_STARTED: 409, MFA_NOT_ENABLED: 409, STAFF_ACCOUNT: 403, ACCOUNT_NOT_ACTIVE: 403,
  ACCOUNT_NOT_FOUND: 404, TOO_MANY_ATTEMPTS: 429, INVALID_ACTION: 400,
};

function errorResponse(err: unknown) {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'SECURITY_ERROR';
  const status = STATUS[code] || 500;
  return NextResponse.json(
    { success: false, code, error: status === 500 ? internalErrorMessage(err, 'Could not update your sign-in security.') : msg.replace(/^[A-Z0-9_]+:\s*/, '') },
    { status }
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const db = await getDb();
    const authUserId = resolveActorUserId(auth);
    const svc = new AccountSecurityService(db);
    const recoveryCodesRemaining = await MfaRecoveryService.countRemaining(db, authUserId);
    return NextResponse.json({ success: true, ...(await svc.overview(authUserId, auth.sessionId)), recoveryCodesRemaining });
  } catch (err) {
    return errorResponse(err);
  }
}

const LIMIT = { maxAttempts: 5, windowMs: 15 * 60 * 1000, lockoutMs: 15 * 60 * 1000 };

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const authUserId = resolveActorUserId(auth);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const svc = new AccountSecurityService(await getDb());
    const guarded = async <T,>(fn: () => Promise<T>): Promise<T> => {
      const key = `account-security:${authUserId}`;
      if (!SecurityRateLimiter.checkLimit(key, LIMIT).allowed) throw new Error('TOO_MANY_ATTEMPTS: Too many attempts. Try again in 15 minutes.');
      try {
        const r = await fn();
        SecurityRateLimiter.reset(key);
        return r;
      } catch (e: any) {
        if (/^(WRONG_PASSWORD|INVALID_CODE):/.test(String(e?.message))) SecurityRateLimiter.recordFailure(key, LIMIT);
        throw e;
      }
    };
    switch (action) {
      case 'CHANGE_PASSWORD':
        return NextResponse.json({ success: true, ...(await guarded(() => svc.changePassword({ authUserId, currentSessionId: auth.sessionId, currentPassword: body.currentPassword, newPassword: body.newPassword }))) });
      case 'SIGN_OUT_OTHERS':
        return NextResponse.json({ success: true, signedOut: await svc.signOutOthers(authUserId, auth.sessionId) });
      case 'SIGN_OUT_SESSION':
        return NextResponse.json({ success: true, ...(await svc.signOutSession(authUserId, auth.sessionId, String(body.ref || ''))) });
      case 'TWO_STEP_START':
        return NextResponse.json({ success: true, ...(await svc.startTwoStep(authUserId)) });
      case 'TWO_STEP_CONFIRM':
        return NextResponse.json({ success: true, ...(await guarded(() => svc.confirmTwoStep(authUserId, auth.sessionId, String(body.code || '')))) });
      case 'TWO_STEP_DISABLE':
        return NextResponse.json({ success: true, ...(await guarded(() => svc.disableTwoStep({ authUserId, currentSessionId: auth.sessionId, password: body.password, code: String(body.code || '') }))) });
      case 'GENERATE_RECOVERY_CODES':
        return NextResponse.json({
          success: true,
          ...(await guarded(async () => {
            const db = await getDb();
            const u = (await db.query<any>(`SELECT password_hash, password_salt, mfa_enabled, mfa_totp_secret FROM auth_users WHERE id = $1;`, [authUserId])).rows[0];
            if (!u) throw new Error('ACCOUNT_NOT_FOUND: Account not found.');
            if (!verifyPassword(String(body.password || ''), u.password_hash, u.password_salt)) {
              throw new Error('WRONG_PASSWORD: Confirm your current password to generate recovery codes.');
            }
            if (!u.mfa_enabled) {
              throw new Error('MFA_NOT_ENABLED: Turn on two-step sign-in before generating recovery codes.');
            }
            // The codes open the account without the authenticator, so a stolen password alone must not be able to print them.
            if (!u.mfa_totp_secret || !TotpMfa.verifyCode(String(u.mfa_totp_secret), String(body.code || ''))) {
              throw new Error('INVALID_CODE: Enter the code your authenticator app shows now.');
            }
            const codes = await MfaRecoveryService.generateCodes(db, authUserId, 10);
            return { codes, remaining: codes.length };
          })),
        });
      default:
        throw new Error('INVALID_ACTION: Unknown action.');
    }
  } catch (err) {
    return errorResponse(err);
  }
}
