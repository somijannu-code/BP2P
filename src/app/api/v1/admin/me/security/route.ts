// =============================================================================
// Phase 89 (A7): Self-service sign-in security for authenticated staff members.
// GET  /api/v1/admin/me/security -> MFA status, active sessions (masked IP/device), recent auth activity
// POST /api/v1/admin/me/security -> { action, ... }:
//      CHANGE_PASSWORD { currentPassword, newPassword, code } -> needs a current authenticator code; signs out other sessions
//      SIGN_OUT_OTHERS                                     -> every session except this one
//      SIGN_OUT_SESSION { ref }                            -> one of your own sessions
//      TWO_STEP_START { currentPassword, code }            -> pending secret + otpauth URI (active secret untouched!); `code`
//                                                            comes from the authenticator in use now (Phase 92)
//      TWO_STEP_CONFIRM { code }                           -> a code from the new one, same session, within 15 minutes:
//                                                            promotes it atomically and signs out other sessions
//      TWO_STEP_DISABLE                                    -> ALWAYS 403 STAFF_MFA_MANDATORY
// Kept separate from /api/v1/me/security so customer-vs-staff route separation stays strict.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { ADMIN_ROLE_DEFINITIONS, AdminRbacService } from '@/lib/admin/admin-rbac';
import { TotpMfa } from '@/lib/auth/totp';
import { hashPassword, verifyPassword, validatePasswordPolicy, StagingAuthService } from '@/lib/auth/staging-auth-service';
import { SessionManager } from '@/lib/auth/session';
import { RedisService } from '@/lib/infra/redis';
import { SecurityRateLimiter } from '@/lib/security/rate-limiter';
import { describeDevice, maskIp, sessionRef } from '@/lib/auth/account-security';
import { MfaRecoveryService } from '@/lib/auth/mfa-recovery';
import { internalErrorMessage } from '@/lib/http/safe-error';
import { sendStaffNotice } from '@/lib/staff/staff-emails';

export const dynamic = 'force-dynamic';

const LIMIT = { maxAttempts: 5, windowMs: 15 * 60 * 1000, lockoutMs: 15 * 60 * 1000 };
const ACTIVITY_EVENTS = [
  'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_MFA_FAILED', 'LOGIN_ACCOUNT_LOCKED',
  'PASSWORD_CHANGED', 'STAFF_MFA_ROTATED', 'STAFF_AUTHENTICATOR_RESET', 'STAFF_ACCOUNT_ACTIVATED', 'ROLE_ASSIGNED', 'PASSWORD_RECOVERY_COMPLETED', 'MFA_RECOVERY_CODES_GENERATED', 'LOGIN_MFA_RECOVERY_CODE_USED', 'SESSION_SIGNED_OUT_BY_USER', 'OTHER_SESSIONS_SIGNED_OUT',
];

async function audit(db: any, eventType: string, outcome: string, authUserId: number, sessionId: string | null, role: string, details: Record<string, unknown> = {}) {
  await db.query(
    `INSERT INTO auth_audit_events (event_type, auth_user_id, session_id, actor_role, ip_address, outcome, details_json)
     VALUES ($1, $2, $3, $4, NULL, $5, $6);`,
    [eventType, authUserId, sessionId, role, outcome, JSON.stringify(details)]
  ).catch(() => {});
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER', 'COMPLIANCE', 'FINANCE_OPERATOR', 'GRO', 'COLLECTIONS', 'AUDITOR']);
    const authUserId = resolveActorUserId(auth);
    const db = await getDb();
    const userRes = await db.query<any>(
      `SELECT id, email, display_name, role, status, mfa_enabled, mfa_pending_secret FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    const user = userRes.rows[0];
    if (!user) {
      return NextResponse.json({ success: false, code: 'ACCOUNT_NOT_FOUND', error: 'Account not found.' }, { status: 404 });
    }

    const sessions = (await db.query<any>(
      `SELECT session_id, issued_at, expires_at, ip_address, user_agent
       FROM auth_sessions
       WHERE auth_user_id = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
       ORDER BY issued_at DESC LIMIT 20;`,
      [authUserId]
    )).rows.map((s: any) => ({
      ref: sessionRef(s.session_id),
      current: Boolean(auth.sessionId && s.session_id === auth.sessionId),
      device: describeDevice(s.user_agent),
      location: maskIp(s.ip_address),
      signedInAt: new Date(s.issued_at).toISOString(),
      expiresAt: new Date(s.expires_at).toISOString(),
    }));

    const activity = (await db.query<any>(
      `SELECT event_type, outcome, ip_address, created_at
       FROM auth_audit_events
       WHERE auth_user_id = $1 AND event_type = ANY($2::text[])
       ORDER BY created_at DESC, id DESC LIMIT 15;`,
      [authUserId, ACTIVITY_EVENTS]
    )).rows.map((a: any) => ({
      event: a.event_type,
      outcome: a.outcome,
      location: maskIp(a.ip_address),
      at: new Date(a.created_at).toISOString(),
    }));

    const recoveryCodesRemaining = await MfaRecoveryService.countRemaining(db, authUserId);

    return NextResponse.json({
      success: true,
      account: { email: user.email, displayName: user.display_name || null, roleLabel: ADMIN_ROLE_DEFINITIONS[user.role]?.label || user.role },
      twoStepEnabled: Boolean(user.mfa_enabled),
      twoStepRotationPending: Boolean(user.mfa_pending_secret),
      mfaMandatory: true,
      recoveryCodesRemaining,
      sessions,
      activity,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const denied = authErrorResponse(err);
    if (denied) return denied;
    return NextResponse.json({ success: false, code: 'SECURITY_ERROR', error: internalErrorMessage(err, 'Could not load staff security settings.') }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    if (!AdminRbacService.isPrivilegedStaffRole(auth.role)) {
      return NextResponse.json({ success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: 'Staff access required.' }, { status: 403 });
    }
    const authUserId = resolveActorUserId(auth);
    const db = await getDb();
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').toUpperCase();

    if (action === 'TWO_STEP_DISABLE') {
      return NextResponse.json(
        { success: false, code: 'STAFF_MFA_MANDATORY', error: 'Multi-factor authentication is mandatory for staff accounts and cannot be disabled.' },
        { status: 403 }
      );
    }

    const userRes = await db.query<any>(
      `SELECT id, email, role, status, password_hash, password_salt, mfa_enabled, mfa_totp_secret, mfa_pending_secret
       FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    const user = userRes.rows[0];
    if (!user || user.status !== 'ACTIVE') {
      return NextResponse.json({ success: false, code: 'ACCOUNT_NOT_ACTIVE', error: 'Staff account is not active.' }, { status: 403 });
    }

    const rlKey = `staff-security:${authUserId}`;
    const checkLimit = () => {
      if (!SecurityRateLimiter.checkLimit(rlKey, LIMIT).allowed) {
        throw new Error('TOO_MANY_ATTEMPTS: Too many attempts. Try again in 15 minutes.');
      }
    };

    // Phase 92: a stolen session or password alone cannot change either sign-in factor.
    const currentCodeRefused = async (): Promise<NextResponse | null> => {
      if (user.mfa_enabled && user.mfa_totp_secret && TotpMfa.verifyCode(String(user.mfa_totp_secret), String(body.code || ''))) return null;
      // Someone who lost their phone can move to a new authenticator with one of their recovery codes, used up by this.
      if (action === 'TWO_STEP_START' && user.mfa_enabled && (await MfaRecoveryService.consumeCode(db, authUserId, String(body.code || '')))) return null;
      SecurityRateLimiter.recordFailure(rlKey, LIMIT);
      await audit(db, 'STAFF_SECURITY_CHANGE_DENIED', 'DENIED', authUserId, auth.sessionId || null, user.role, { reason: 'WRONG_CURRENT_CODE', action });
      return NextResponse.json({ success: false, code: 'INVALID_CODE', error: 'Enter the code your current authenticator shows now. If you have lost it, ask a colleague to request a reset.' }, { status: 400 });
    };
    const signOutOthers = async (reason: string): Promise<number> => {
      const revoked = (await db.query<{ session_id: string }>(
        `UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP, revocation_reason = $3
         WHERE auth_user_id = $1 AND revoked_at IS NULL AND ($2::text IS NULL OR session_id <> $2)
         RETURNING session_id;`,
        [authUserId, auth.sessionId || null, reason]
      )).rows;
      for (const r of revoked) {
        SessionManager.revokeSessionSync(r.session_id);
        await RedisService.markSessionRevoked(r.session_id, 3600);
      }
      return revoked.length;
    };

    if (action === 'CHANGE_PASSWORD') {
      checkLimit();
      if (!verifyPassword(String(body.currentPassword || ''), user.password_hash, user.password_salt)) {
        SecurityRateLimiter.recordFailure(rlKey, LIMIT);
        await audit(db, 'PASSWORD_CHANGE_DENIED', 'DENIED', authUserId, auth.sessionId || null, user.role, { reason: 'WRONG_CURRENT_PASSWORD' });
        return NextResponse.json({ success: false, code: 'WRONG_PASSWORD', error: 'Your current password is not correct.' }, { status: 400 });
      }
      const noCode = await currentCodeRefused();
      if (noCode) return noCode;
      const policy = validatePasswordPolicy(String(body.newPassword || ''));
      if (policy) {
        return NextResponse.json({ success: false, code: 'WEAK_PASSWORD', error: policy }, { status: 400 });
      }
      if (verifyPassword(String(body.newPassword), user.password_hash, user.password_salt)) {
        return NextResponse.json({ success: false, code: 'SAME_PASSWORD', error: 'Choose a password you are not using now.' }, { status: 400 });
      }
      const { hash, salt } = hashPassword(String(body.newPassword));
      await db.query(
        `UPDATE auth_users SET password_hash = $1, password_salt = $2, failed_login_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $3;`,
        [hash, salt, authUserId]
      );
      const signedOut = await signOutOthers('PASSWORD_CHANGED');
      SecurityRateLimiter.reset(rlKey);
      await audit(db, 'PASSWORD_CHANGED', 'SUCCESS', authUserId, auth.sessionId || null, user.role, { otherSessionsSignedOut: signedOut });
      await sendStaffNotice(db, user.email, 'STAFF_PASSWORD_CHANGED');
      return NextResponse.json({ success: true, otherSessionsSignedOut: signedOut });
    }

    if (action === 'SIGN_OUT_OTHERS') {
      const count = await signOutOthers('USER_SIGNED_OUT_OTHERS');
      await audit(db, 'OTHER_SESSIONS_SIGNED_OUT', 'SUCCESS', authUserId, auth.sessionId || null, user.role, { count });
      return NextResponse.json({ success: true, signedOut: count });
    }

    if (action === 'SIGN_OUT_SESSION') {
      const ref = String(body.ref || '');
      if (!/^[0-9a-f]{16}$/.test(ref)) {
        return NextResponse.json({ success: false, code: 'INVALID_SESSION', error: 'Unknown session.' }, { status: 404 });
      }
      const active = (await db.query<any>(
        `SELECT session_id FROM auth_sessions WHERE auth_user_id = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP;`,
        [authUserId]
      )).rows.find((s: any) => sessionRef(s.session_id) === ref);
      if (!active) {
        return NextResponse.json({ success: false, code: 'INVALID_SESSION', error: 'That session is not active.' }, { status: 404 });
      }
      const isCurrent = active.session_id === auth.sessionId;
      await new StagingAuthService(db).logoutSession(active.session_id, 'USER_SIGNED_OUT_SESSION');
      await audit(db, 'SESSION_SIGNED_OUT_BY_USER', 'SUCCESS', authUserId, auth.sessionId || null, user.role, { current: isCurrent });
      return NextResponse.json({ success: true, signedOutCurrent: isCurrent });
    }

    if (action === 'TWO_STEP_START') {
      checkLimit();
      if (!verifyPassword(String(body.currentPassword || ''), user.password_hash, user.password_salt)) {
        SecurityRateLimiter.recordFailure(rlKey, LIMIT);
        return NextResponse.json({ success: false, code: 'WRONG_PASSWORD', error: 'Your current password is not correct.' }, { status: 400 });
      }
      const noCode = await currentCodeRefused();
      if (noCode) return noCode;
      const pendingSecret = TotpMfa.generateSecret();
      await db.query(
        `UPDATE auth_users SET mfa_pending_secret = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
        [pendingSecret, authUserId]
      );
      SecurityRateLimiter.reset(rlKey);
      await audit(db, 'STAFF_MFA_ROTATION_STARTED', 'SUCCESS', authUserId, auth.sessionId || null, user.role);
      return NextResponse.json({
        success: true,
        secret: pendingSecret,
        otpauthUri: TotpMfa.buildOtpAuthUri(String(user.email), pendingSecret, 'Bankscart'),
      });
    }

    if (action === 'TWO_STEP_CONFIRM') {
      checkLimit();
      // Only the session that proved the password and the current code, and only for 15 minutes.
      const started = (await db.query(
        `SELECT 1 FROM auth_audit_events WHERE auth_user_id = $1 AND event_type = 'STAFF_MFA_ROTATION_STARTED' AND session_id = $2
            AND created_at > CURRENT_TIMESTAMP - INTERVAL '15 minutes' LIMIT 1;`,
        [authUserId, auth.sessionId || '']
      )).rows.length > 0;
      if (!user.mfa_pending_secret || !started) {
        return NextResponse.json({ success: false, code: 'TWO_STEP_NOT_STARTED', error: 'Start again: enter your password and current code first.' }, { status: 409 });
      }
      if (!TotpMfa.verifyCode(String(user.mfa_pending_secret), String(body.code || ''))) {
        SecurityRateLimiter.recordFailure(rlKey, LIMIT);
        return NextResponse.json({ success: false, code: 'INVALID_CODE', error: 'That code did not match. Use the newest code from the authenticator you have just added.' }, { status: 400 });
      }
      await db.query(
        `UPDATE auth_users SET mfa_totp_secret = mfa_pending_secret, mfa_pending_secret = NULL, mfa_enabled = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND mfa_pending_secret = $2;`,
        [authUserId, user.mfa_pending_secret]
      );
      const signedOut = await signOutOthers('AUTHENTICATOR_REPLACED');
      SecurityRateLimiter.reset(rlKey);
      await audit(db, 'STAFF_MFA_ROTATED', 'SUCCESS', authUserId, auth.sessionId || null, user.role, { otherSessionsSignedOut: signedOut });
      await sendStaffNotice(db, user.email, 'STAFF_AUTHENTICATOR_CHANGED');
      return NextResponse.json({ success: true, twoStepEnabled: true, otherSessionsSignedOut: signedOut });
    }

    if (action === 'GENERATE_RECOVERY_CODES') {
      checkLimit();
      if (!verifyPassword(String(body.currentPassword || ''), user.password_hash, user.password_salt)) {
        SecurityRateLimiter.recordFailure(rlKey, LIMIT);
        return NextResponse.json({ success: false, code: 'WRONG_PASSWORD', error: 'Confirm your current password to generate recovery codes.' }, { status: 400 });
      }
      if (!user.mfa_enabled) {
        return NextResponse.json({ success: false, code: 'MFA_NOT_ENABLED', error: 'Enable multi-factor authentication first.' }, { status: 409 });
      }
      const refused = await currentCodeRefused();
      if (refused) return refused;
      const codes = await MfaRecoveryService.generateCodes(db, authUserId, 10);
      SecurityRateLimiter.reset(rlKey);
      await audit(db, 'MFA_RECOVERY_CODES_GENERATED', 'SUCCESS', authUserId, auth.sessionId || null, user.role, { count: codes.length });
      return NextResponse.json({ success: true, codes, remaining: codes.length });
    }

    return NextResponse.json({ success: false, code: 'INVALID_ACTION', error: 'Unknown action.' }, { status: 400 });
  } catch (err: any) {
    const denied = authErrorResponse(err);
    if (denied) return denied;
    if (String(err?.message || '').startsWith('TOO_MANY_ATTEMPTS:')) {
      return NextResponse.json({ success: false, code: 'TOO_MANY_ATTEMPTS', error: 'Too many attempts. Try again in 15 minutes.' }, { status: 429 });
    }
    return NextResponse.json({ success: false, code: 'SECURITY_ERROR', error: internalErrorMessage(err, 'Could not update staff security settings.') }, { status: 500 });
  }
}
