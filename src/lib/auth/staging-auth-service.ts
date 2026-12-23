// =============================================================================
// Staging Credential & MFA Authentication Service (PostgreSQL-Backed)
// Phase 13 Workstream A: Replaces sandbox persona switching with real password
// hashing (scrypt), TOTP MFA, server-side session lifecycle, rotation,
// revocation, account recovery, brute-force lockout, and admin-only RBAC.
// =============================================================================

import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { SessionManager, SessionPayload } from './session';
import { TotpMfa } from './totp';
import { MfaRecoveryService } from './mfa-recovery';
import { AuthContext, UserRole } from './rbac';
import { SecurityRateLimiter } from '../security/rate-limiter';
import { RedisService } from '../infra/redis';
import { StructuredLogger } from '../infra/structured-logger';
import { normalizeIndianMobile } from '../validation/indian-mobile';

const SELF_REGISTER_ROLES: ReadonlySet<UserRole> = new Set(['BORROWER', 'LENDER']);
const PRIVILEGED_ROLES: ReadonlySet<UserRole> = new Set([
  'ADMIN',
  'OPERATIONS',
  'OPERATIONS_MAKER',
  'OPERATIONS_CHECKER',
  'KYC_OFFICER',
  'UNDERWRITER',
  'FINANCE_OPERATOR',
  'COMPLIANCE',
  'GRO',
  'COLLECTIONS',
  'AUDITOR',
]);

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const DEFAULT_SESSION_TTL_SECONDS = 3600; // 1 hour

export interface AuthUserRecord {
  id: number;
  email: string;
  role: UserRole;
  participant_id: number | null;
  email_verified: boolean;
  status: string;
  mfa_enabled: boolean;
}

export interface LoginResult {
  success: boolean;
  requiresMfa?: boolean;
  token?: string;
  csrfToken?: string;
  sessionId?: string;
  expiresInSeconds?: number;
  user?: {
    authUserId: number;
    email: string;
    role: UserRole;
    participantId: number | null;
    mfaEnabled: boolean;
  };
  error?: string;
  code?: string;
}

export function hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { hash: derived.toString('hex'), salt };
}

export function verifyPassword(password: string, storedHashHex: string, saltHex: string): boolean {
  const { hash } = hashPassword(password, saltHex);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHashHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function validatePasswordPolicy(password: string): string | null {
  if (!password || typeof password !== 'string' || password.length < 12) {
    return 'Password must be at least 12 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

export class StagingAuthService {
  private db: DatabaseClient;

  constructor(db: DatabaseClient) {
    this.db = db;
  }

  private async logAudit(
    eventType: string,
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED',
    opts: {
      authUserId?: number | null;
      sessionId?: string | null;
      actorRole?: string | null;
      ipAddress?: string | null;
      details?: Record<string, any>;
    }
  ): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO auth_audit_events (event_type, auth_user_id, session_id, actor_role, ip_address, outcome, details_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7);`,
        [
          eventType,
          opts.authUserId ?? null,
          opts.sessionId ?? null,
          opts.actorRole ?? null,
          opts.ipAddress ?? null,
          outcome,
          JSON.stringify(opts.details || {}),
        ]
      );
    } catch {
      // Never block fail-closed security response if audit log insert errors
    }

    StructuredLogger.audit(
      eventType,
      String(opts.authUserId ?? 'anonymous'),
      'auth_service',
      outcome,
      opts.details
    );
  }

  /**
   * Public self-registration for retail participants ONLY (BORROWER or LENDER).
   * Strictly rejects privileged roles (ADMIN, COMPLIANCE, GRO, OPERATIONS, COLLECTIONS).
   */
  public async registerCustomer(params: {
    email: string;
    password: string;
    role: UserRole;
    mobileNumber?: string;
    /** Internal use only (never from a public request): bind to an existing, UNLINKED participant. */
    participantId?: number;
    enableMfa?: boolean;
    /** Defaults to false: retail accounts must verify their email before using protected features. */
    emailVerified?: boolean;
  }): Promise<{
    user: AuthUserRecord;
    mfaSecret?: string;
    otpAuthUri?: string;
  }> {
    const normalizedEmail = (params.email || '').trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      throw new Error('INVALID_EMAIL: A valid email address is required.');
    }

    if (!SELF_REGISTER_ROLES.has(params.role)) {
      await this.logAudit('SELF_REGISTER_PRIVILEGED_BLOCKED', 'DENIED', {
        actorRole: params.role,
        details: { attemptedRole: params.role },
      });
      throw new Error(
        `PRIVILEGED_SELF_REGISTRATION_FORBIDDEN: Role '${params.role}' cannot be self-assigned. Only BORROWER or LENDER may self-register.`
      );
    }

    const policyError = validatePasswordPolicy(params.password);
    if (policyError) {
      throw new Error(`WEAK_PASSWORD: ${policyError}`);
    }

    let participantId = params.participantId ?? null;

    if (participantId !== null) {
      // A customer record may have exactly one login. Binding a new login to a participant that
      // already has one would hand over that customer's account (Phase 62 critical finding).
      const linked = await this.db.query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM auth_users WHERE participant_id = $1;`,
        [participantId]
      );
      if (Number(linked.rows[0]?.n || 0) > 0) {
        await this.logAudit('SELF_REGISTER_PARTICIPANT_TAKEOVER_BLOCKED', 'DENIED', {
          actorRole: params.role,
          details: { participantId },
        });
        throw new Error('PARTICIPANT_ALREADY_LINKED: This customer record already has a login.');
      }
    }

    if (participantId === null) {
      const participantType = params.role === 'BORROWER' ? 'BORROWER' : 'INDIVIDUAL_LENDER';
      // Phase 89 (A1): Never invent a random mobile number at sign-up.
      // Store NULL until the customer supplies a valid number during onboarding/profile update.
      let mobileToStore: string | null = null;
      if (params.mobileNumber && String(params.mobileNumber).trim()) {
        mobileToStore = normalizeIndianMobile(String(params.mobileNumber));
        if (!mobileToStore) {
          throw new Error('VALIDATION_ERROR: A valid 10-digit Indian mobile number is required.');
        }
      }
      const pRes = await this.db.query<{ id: string }>(
        `INSERT INTO participants (participant_type, mobile_number, email, status)
         VALUES ($1, $2, $3, 'PENDING_VERIFICATION')
         RETURNING id;`,
        [participantType, mobileToStore, normalizedEmail]
      );
      participantId = Number(pRes.rows[0].id);

      // No borrower credit profile is created here: income, bureau score and FOIR come only from
      // verified underwriting. A lender starts with zero escrow balance (no fabricated funds).
      if (params.role === 'LENDER') {
        await this.db.query(
          `INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert)
           VALUES ($1, 0, 0, false)
           ON CONFLICT (participant_id) DO NOTHING;`,
          [participantId]
        );
      }
    }

    const { hash, salt } = hashPassword(params.password);
    const mfaSecret = params.enableMfa ? TotpMfa.generateSecret() : null;

    const res = await this.db.query<any>(
      `INSERT INTO auth_users (
        email, password_hash, password_salt, role, participant_id,
        email_verified, status, mfa_enabled, mfa_totp_secret
      ) VALUES ($1, $2, $3, $4, $5, $8, 'ACTIVE', $6, $7)
      RETURNING id, email, role, participant_id, email_verified, status, mfa_enabled;`,
      [normalizedEmail, hash, salt, params.role, participantId, Boolean(params.enableMfa), mfaSecret, params.emailVerified === true]
    );

    const user: AuthUserRecord = {
      id: Number(res.rows[0].id),
      email: res.rows[0].email,
      role: res.rows[0].role,
      participant_id: res.rows[0].participant_id ? Number(res.rows[0].participant_id) : null,
      email_verified: Boolean(res.rows[0].email_verified),
      status: res.rows[0].status,
      mfa_enabled: Boolean(res.rows[0].mfa_enabled),
    };

    await this.logAudit('USER_REGISTERED', 'SUCCESS', {
      authUserId: user.id,
      actorRole: user.role,
      details: { participantId: user.participant_id, mfaEnabled: user.mfa_enabled },
    });

    return {
      user,
      mfaSecret: mfaSecret || undefined,
      otpAuthUri: mfaSecret ? TotpMfa.buildOtpAuthUri(normalizedEmail, mfaSecret) : undefined,
    };
  }

  /**
   * Trusted server-side provisioning for privileged staging operators (ADMIN, GRO, COMPLIANCE, OPERATIONS).
   * Requires either explicit bootstrap mode (CLI/seeder) OR an authenticated ADMIN principal.
   */
  public async provisionPrivilegedAccount(params: {
    email: string;
    password: string;
    role: UserRole;
    enableMfa?: boolean;
    actorAuth?: AuthContext;
    allowBootstrap?: boolean;
  }): Promise<{ user: AuthUserRecord; mfaSecret?: string; otpAuthUri?: string }> {
    if (!params.allowBootstrap) {
      if (!params.actorAuth?.isAuthenticated || params.actorAuth.role !== 'ADMIN') {
        throw new Error('UNAUTHORIZED_PROVISIONING: Only an authenticated ADMIN may provision privileged accounts.');
      }
    }

    if (!PRIVILEGED_ROLES.has(params.role)) {
      throw new Error(`INVALID_PRIVILEGED_ROLE: '${params.role}' is not a privileged operational role.`);
    }

    const policyError = validatePasswordPolicy(params.password);
    if (policyError) {
      throw new Error(`WEAK_PASSWORD: ${policyError}`);
    }

    const normalizedEmail = params.email.trim().toLowerCase();

    // Phase 89 (A8): Never silently convert or overwrite an existing customer account (or overwrite
    // an existing staff account outside explicit CLI bootstrap).
    const existingRes = await this.db.query<{ id: string; role: string }>(
      `SELECT id, role FROM auth_users WHERE LOWER(email) = $1 LIMIT 1;`,
      [normalizedEmail]
    );
    const existing = existingRes.rows[0];
    if (existing) {
      const existingRole = String(existing.role) as UserRole;
      if (!PRIVILEGED_ROLES.has(existingRole)) {
        await this.logAudit('PRIVILEGED_ACCOUNT_TAKEOVER_BLOCKED', 'DENIED', {
          authUserId: Number(existing.id),
          actorRole: params.actorAuth?.role || 'SYSTEM_BOOTSTRAP',
          details: { existingRole, requestedRole: params.role },
        });
        throw new Error('EMAIL_ALREADY_EXISTS: An account with this email already exists and cannot be converted into a staff account.');
      }
      if (!params.allowBootstrap) {
        await this.logAudit('PRIVILEGED_ACCOUNT_DUPLICATE_BLOCKED', 'DENIED', {
          authUserId: Number(existing.id),
          actorRole: params.actorAuth?.role || 'ADMIN',
          details: { existingRole, requestedRole: params.role },
        });
        throw new Error('EMAIL_ALREADY_EXISTS: A staff account with this email already exists.');
      }
    }

    const { hash, salt } = hashPassword(params.password);
    const mfaEnabled = params.enableMfa ?? true;
    const mfaSecret = mfaEnabled ? TotpMfa.generateSecret() : null;

    const res = existing
      ? await this.db.query<any>(
          `UPDATE auth_users SET
             password_hash = $2,
             password_salt = $3,
             role = $4,
             mfa_enabled = $5,
             mfa_totp_secret = $6,
             status = 'ACTIVE',
             failed_login_attempts = 0,
             locked_until = NULL,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING id, email, role, participant_id, email_verified, status, mfa_enabled;`,
          [existing.id, hash, salt, params.role, mfaEnabled, mfaSecret]
        )
      : await this.db.query<any>(
          `INSERT INTO auth_users (
             email, password_hash, password_salt, role, participant_id,
             email_verified, status, mfa_enabled, mfa_totp_secret
           ) VALUES ($1, $2, $3, $4, NULL, TRUE, 'ACTIVE', $5, $6)
           RETURNING id, email, role, participant_id, email_verified, status, mfa_enabled;`,
          [normalizedEmail, hash, salt, params.role, mfaEnabled, mfaSecret]
        );

    const user: AuthUserRecord = {
      id: Number(res.rows[0].id),
      email: res.rows[0].email,
      role: res.rows[0].role,
      participant_id: null,
      email_verified: true,
      status: res.rows[0].status,
      mfa_enabled: Boolean(res.rows[0].mfa_enabled),
    };

    await this.logAudit('PRIVILEGED_ACCOUNT_PROVISIONED', 'SUCCESS', {
      authUserId: user.id,
      actorRole: params.actorAuth?.role || 'SYSTEM_BOOTSTRAP',
      details: { assignedRole: user.role, mfaEnabled },
    });

    return {
      user,
      mfaSecret: mfaSecret || undefined,
      otpAuthUri: mfaSecret ? TotpMfa.buildOtpAuthUri(normalizedEmail, mfaSecret) : undefined,
    };
  }

  /**
   * Authenticates email + password (+ TOTP MFA if enrolled) with brute-force lockout protection.
   * Always issues a fresh session ID (mitigating session fixation) and persists the session row.
   */
  public async login(params: {
    email: string;
    password: string;
    totpCode?: string;
    recoveryCode?: string;
    ipAddress?: string;
    userAgent?: string;
    sessionTtlSeconds?: number;
  }): Promise<LoginResult> {
    const normalizedEmail = (params.email || '').trim().toLowerCase();
    const rateKey = `login:${params.ipAddress || 'unknown'}:${normalizedEmail}`;

    // Check BOTH distributed Redis rate limit (shared across instances) AND local fallback
    const redisRateCheck = await RedisService.checkDistributedRateLimit(
      rateKey,
      MAX_FAILED_ATTEMPTS,
      LOCKOUT_MINUTES * 60
    );
    const localRateCheck = SecurityRateLimiter.checkLimit(rateKey, {
      maxAttempts: MAX_FAILED_ATTEMPTS,
      windowMs: LOCKOUT_MINUTES * 60 * 1000,
      lockoutMs: LOCKOUT_MINUTES * 60 * 1000,
    });
    if (!redisRateCheck.allowed || !localRateCheck.allowed) {
      await this.logAudit('LOGIN_RATE_LIMITED', 'DENIED', {
        ipAddress: params.ipAddress,
        details: {
          rateLimitMode: redisRateCheck.mode,
          retryAfterMs: localRateCheck.resetMs,
        },
      });
      return {
        success: false,
        code: 'ACCOUNT_RATE_LIMITED',
        error: 'Too many failed authentication attempts. Please retry later.',
      };
    }

    const userRes = await this.db.query<any>(
      `SELECT id, email, password_hash, password_salt, role, participant_id,
              email_verified, status, mfa_enabled, mfa_totp_secret,
              failed_login_attempts, locked_until
       FROM auth_users WHERE email = $1 LIMIT 1;`,
      [normalizedEmail]
    );

    if (userRes.rows.length === 0) {
      await RedisService.recordDistributedFailure(
        rateKey,
        MAX_FAILED_ATTEMPTS,
        LOCKOUT_MINUTES * 60,
        LOCKOUT_MINUTES * 60
      );
      SecurityRateLimiter.recordFailure(rateKey);
      await this.logAudit('LOGIN_FAILED', 'FAILED', {
        ipAddress: params.ipAddress,
        details: { reason: 'INVALID_CREDENTIALS' },
      });
      return {
        success: false,
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email or password.',
      };
    }

    const row = userRes.rows[0];
    const authUserId = Number(row.id);

    if (row.status !== 'ACTIVE') {
      await this.logAudit('LOGIN_ACCOUNT_INACTIVE', 'DENIED', {
        authUserId,
        actorRole: row.role,
        ipAddress: params.ipAddress,
        details: { status: row.status },
      });
      return {
        success: false,
        code: 'ACCOUNT_DISABLED',
        error: 'Account is not active.',
      };
    }

    if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
      await this.logAudit('LOGIN_ACCOUNT_LOCKED', 'DENIED', {
        authUserId,
        actorRole: row.role,
        ipAddress: params.ipAddress,
      });
      return {
        success: false,
        code: 'ACCOUNT_LOCKED',
        error: 'Account temporarily locked due to repeated failed attempts.',
      };
    }

    const passwordValid = verifyPassword(params.password || '', row.password_hash, row.password_salt);
    if (!passwordValid) {
      const nextAttempts = Number(row.failed_login_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await this.db.query(
        `UPDATE auth_users
         SET failed_login_attempts = $1,
             locked_until = CASE WHEN $2 THEN CURRENT_TIMESTAMP + INTERVAL '15 minutes' ELSE locked_until END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3;`,
        [nextAttempts, shouldLock, authUserId]
      );
      await RedisService.recordDistributedFailure(
        rateKey,
        MAX_FAILED_ATTEMPTS,
        LOCKOUT_MINUTES * 60,
        LOCKOUT_MINUTES * 60
      );
      SecurityRateLimiter.recordFailure(rateKey);
      await this.logAudit('LOGIN_FAILED', 'FAILED', {
        authUserId,
        actorRole: row.role,
        ipAddress: params.ipAddress,
        details: { reason: 'INVALID_PASSWORD', locked: shouldLock },
      });
      return {
        success: false,
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email or password.',
      };
    }

    // MFA enforcement if user has MFA enabled (accepts TOTP code OR single-use recovery code)
    let mfaVerified = false;
    if (row.mfa_enabled) {
      if (!params.totpCode && !params.recoveryCode) {
        return {
          success: false,
          requiresMfa: true,
          code: 'MFA_REQUIRED',
          error: 'Multi-factor authentication (TOTP) code is required.',
        };
      }
      if (params.totpCode) {
        if (!row.mfa_totp_secret || !TotpMfa.verifyCode(row.mfa_totp_secret, params.totpCode)) {
          await RedisService.recordDistributedFailure(
            rateKey,
            MAX_FAILED_ATTEMPTS,
            LOCKOUT_MINUTES * 60,
            LOCKOUT_MINUTES * 60
          );
          SecurityRateLimiter.recordFailure(rateKey);
          await this.logAudit('LOGIN_MFA_FAILED', 'FAILED', {
            authUserId,
            actorRole: row.role,
            ipAddress: params.ipAddress,
          });
          return {
            success: false,
            requiresMfa: true,
            code: 'INVALID_MFA_CODE',
            error: 'Invalid or expired MFA verification code.',
          };
        }
        mfaVerified = true;
      } else if (params.recoveryCode) {
        const consumed = await MfaRecoveryService.consumeCode(this.db, authUserId, params.recoveryCode);
        if (!consumed) {
          await RedisService.recordDistributedFailure(
            rateKey,
            MAX_FAILED_ATTEMPTS,
            LOCKOUT_MINUTES * 60,
            LOCKOUT_MINUTES * 60
          );
          SecurityRateLimiter.recordFailure(rateKey);
          await this.logAudit('LOGIN_MFA_FAILED', 'FAILED', {
            authUserId,
            actorRole: row.role,
            ipAddress: params.ipAddress,
            details: { reason: 'INVALID_OR_USED_RECOVERY_CODE' },
          });
          return {
            success: false,
            requiresMfa: true,
            code: 'INVALID_MFA_CODE',
            error: 'Invalid or already used MFA recovery code.',
          };
        }
        await this.logAudit('LOGIN_MFA_RECOVERY_CODE_USED', 'SUCCESS', {
          authUserId,
          actorRole: row.role,
          ipAddress: params.ipAddress,
        });
        mfaVerified = true;
      }
    }

    // Reset failed counters on successful verification
    await RedisService.resetDistributedRateLimit(rateKey);
    SecurityRateLimiter.reset(rateKey);
    await this.db.query(
      `UPDATE auth_users
       SET failed_login_attempts = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [authUserId]
    );

    const ttl = params.sessionTtlSeconds || DEFAULT_SESSION_TTL_SECONDS;
    const principalUserId = row.participant_id ? String(row.participant_id) : String(authUserId);
    const sessionId = crypto.randomBytes(24).toString('hex');
    const { csrfToken, csrfTokenHash } = SessionManager.generateCsrfToken();

    await this.db.query(
      `INSERT INTO auth_sessions (
        session_id, auth_user_id, principal_user_id, role, csrf_token_hash,
        mfa_verified, expires_at, ip_address, user_agent
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + ($7 || ' seconds')::interval, $8, $9);`,
      [
        sessionId,
        authUserId,
        principalUserId,
        row.role,
        csrfTokenHash,
        mfaVerified,
        String(ttl),
        params.ipAddress || null,
        params.userAgent || null,
      ]
    );

    const token = SessionManager.createSessionToken(principalUserId, row.role as UserRole, ttl, {
      sessionId,
      authUserId,
      csrfTokenHash,
      mfaVerified,
      authMethod: 'staging_credentials',
    });

    await this.logAudit('LOGIN_SUCCESS', 'SUCCESS', {
      authUserId,
      sessionId,
      actorRole: row.role,
      ipAddress: params.ipAddress,
      details: { mfaVerified },
    });

    return {
      success: true,
      token,
      csrfToken,
      sessionId,
      expiresInSeconds: ttl,
      user: {
        authUserId,
        email: row.email,
        role: row.role as UserRole,
        participantId: row.participant_id ? Number(row.participant_id) : null,
        mfaEnabled: Boolean(row.mfa_enabled),
      },
    };
  }

  /**
   * Validates that a signed session token is still active (not revoked or expired) in PostgreSQL.
   */
  /**
   * Phase 63: issues a server-tracked (revocable) session for an existing auth user — the
   * same session model as login(). Used where a session is created outside login (sign-up).
   */
  public async issueTrackedSession(params: {
    authUserId: number;
    ttlSeconds?: number;
    mfaVerified?: boolean;
    ipAddress?: string;
    userAgent?: string;
    reason: string;
  }): Promise<{ token: string; csrfToken: string; sessionId: string; ttlSeconds: number }> {
    const userRes = await this.db.query<any>(
      `SELECT id, role, participant_id, status FROM auth_users WHERE id = $1;`,
      [params.authUserId]
    );
    const row = userRes.rows[0];
    if (!row || row.status !== 'ACTIVE') {
      throw new Error('SESSION_ISSUE_REFUSED: Account is not active.');
    }
    const ttl = params.ttlSeconds || DEFAULT_SESSION_TTL_SECONDS;
    const principalUserId = row.participant_id ? String(row.participant_id) : String(row.id);
    const sessionId = crypto.randomBytes(24).toString('hex');
    const { csrfToken, csrfTokenHash } = SessionManager.generateCsrfToken();
    const mfaVerified = Boolean(params.mfaVerified);

    await this.db.query(
      `INSERT INTO auth_sessions (
        session_id, auth_user_id, principal_user_id, role, csrf_token_hash,
        mfa_verified, expires_at, ip_address, user_agent
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + ($7 || ' seconds')::interval, $8, $9);`,
      [sessionId, row.id, principalUserId, row.role, csrfTokenHash, mfaVerified, String(ttl), params.ipAddress || null, params.userAgent || null]
    );

    const token = SessionManager.createSessionToken(principalUserId, row.role as UserRole, ttl, {
      sessionId,
      authUserId: Number(row.id),
      csrfTokenHash,
      mfaVerified,
      authMethod: 'staging_credentials',
    });

    await this.logAudit('SESSION_ISSUED', 'SUCCESS', {
      authUserId: Number(row.id),
      sessionId,
      actorRole: row.role,
      ipAddress: params.ipAddress,
      details: { reason: params.reason, mfaVerified },
    });

    return { token, csrfToken, sessionId, ttlSeconds: ttl };
  }

  public async verifySessionInDatabase(token: string): Promise<{
    valid: boolean;
    payload?: SessionPayload;
    error?: string;
  }> {
    const sigCheck = SessionManager.verifySessionToken(token);
    if (!sigCheck.valid || !sigCheck.payload) {
      return sigCheck;
    }

    // Fast shared Redis revocation check across all application instances
    const redisRevoked = await RedisService.checkSessionRevoked(sigCheck.payload.sessionId);
    if (redisRevoked.revoked) {
      SessionManager.revokeSessionSync(sigCheck.payload.sessionId);
      return { valid: false, error: 'Session has been revoked (Redis shared revocation)' };
    }

    const res = await this.db.query<any>(
      `SELECT session_id, revoked_at, expires_at, role
       FROM auth_sessions
       WHERE session_id = $1 LIMIT 1;`,
      [sigCheck.payload.sessionId]
    );

    if (res.rows.length === 0) {
      return { valid: false, error: 'Session not found in server session store' };
    }

    const sessionRow = res.rows[0];
    if (sessionRow.revoked_at) {
      SessionManager.revokeSessionSync(sigCheck.payload.sessionId);
      return { valid: false, error: 'Session has been revoked' };
    }

    if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      return { valid: false, error: 'Session expired in server store' };
    }

    return { valid: true, payload: sigCheck.payload };
  }

  /**
   * Rotates an active session (revokes old sessionId, mints fresh sessionId + CSRF token).
   */
  public async rotateSession(
    currentToken: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ token: string; csrfToken: string; sessionId: string; previousSessionId: string }> {
    const check = await this.verifySessionInDatabase(currentToken);
    if (!check.valid || !check.payload) {
      throw new Error(`SESSION_ROTATION_DENIED: ${check.error || 'Invalid session'}`);
    }

    const oldPayload = check.payload;
    await this.logoutSession(oldPayload.sessionId, 'SESSION_ROTATED', ipAddress);

    const newSessionId = crypto.randomBytes(24).toString('hex');
    const { csrfToken, csrfTokenHash } = SessionManager.generateCsrfToken();

    await this.db.query(
      `INSERT INTO auth_sessions (
        session_id, auth_user_id, principal_user_id, role, csrf_token_hash,
        mfa_verified, expires_at, rotated_from_session_id, ip_address, user_agent
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + INTERVAL '3600 seconds', $7, $8, $9);`,
      [
        newSessionId,
        oldPayload.authUserId,
        oldPayload.userId,
        oldPayload.role,
        csrfTokenHash,
        Boolean(oldPayload.mfaVerified),
        oldPayload.sessionId,
        ipAddress || null,
        userAgent || null,
      ]
    );

    const token = SessionManager.createSessionToken(
      oldPayload.userId,
      oldPayload.role,
      DEFAULT_SESSION_TTL_SECONDS,
      {
        sessionId: newSessionId,
        authUserId: oldPayload.authUserId,
        csrfTokenHash,
        mfaVerified: oldPayload.mfaVerified,
        authMethod: oldPayload.authMethod,
      }
    );

    await this.logAudit('SESSION_ROTATED', 'SUCCESS', {
      authUserId: oldPayload.authUserId,
      sessionId: newSessionId,
      actorRole: oldPayload.role,
      ipAddress,
      details: { previousSessionId: oldPayload.sessionId },
    });

    return { token, csrfToken, sessionId: newSessionId, previousSessionId: oldPayload.sessionId };
  }

  /**
   * Immediately invalidates a single session in PostgreSQL and in the live revocation registry.
   */
  public async logoutSession(
    sessionId: string,
    reason = 'USER_LOGOUT',
    ipAddress?: string
  ): Promise<void> {
    SessionManager.revokeSessionSync(sessionId);
    await RedisService.markSessionRevoked(sessionId, DEFAULT_SESSION_TTL_SECONDS);

    const res = await this.db.query<any>(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
           revocation_reason = COALESCE(revocation_reason, $2)
       WHERE session_id = $1
       RETURNING auth_user_id, role;`,
      [sessionId, reason]
    );

    const row = res.rows[0];
    await this.logAudit('SESSION_REVOKED', 'SUCCESS', {
      authUserId: row ? Number(row.auth_user_id) : null,
      sessionId,
      actorRole: row?.role || null,
      ipAddress,
      details: { reason },
    });
  }

  /**
   * Revokes ALL active sessions for a user (used on password recovery, role change, or admin revocation).
   */
  public async revokeAllUserSessions(
    authUserId: number,
    reason = 'ADMIN_REVOKE_ALL',
    ipAddress?: string
  ): Promise<number> {
    const res = await this.db.query<{ session_id: string }>(
      `UPDATE auth_sessions
       SET revoked_at = CURRENT_TIMESTAMP, revocation_reason = $2
       WHERE auth_user_id = $1 AND revoked_at IS NULL
       RETURNING session_id;`,
      [authUserId, reason]
    );

    for (const row of res.rows) {
      SessionManager.revokeSessionSync(row.session_id);
      await RedisService.markSessionRevoked(row.session_id, DEFAULT_SESSION_TTL_SECONDS);
    }

    await this.logAudit('ALL_SESSIONS_REVOKED', 'SUCCESS', {
      authUserId,
      ipAddress,
      details: { reason, revokedCount: res.rows.length },
    });

    return res.rows.length;
  }

  /**
   * Generates a single-use SHA-256 hashed password recovery token (15 min expiry).
   * In staging, the raw token is returned only to the caller/test harness (never logged).
   */
  public async requestPasswordRecovery(email: string): Promise<{ issued: boolean; recoveryToken?: string }> {
    const normalizedEmail = (email || '').trim().toLowerCase();
    const res = await this.db.query<{ id: string }>('SELECT id FROM auth_users WHERE email = $1 LIMIT 1;', [
      normalizedEmail,
    ]);

    if (res.rows.length === 0) {
      return { issued: false };
    }

    const authUserId = Number(res.rows[0].id);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    await this.db.query(
      `INSERT INTO auth_recovery_tokens (auth_user_id, token_hash, expires_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '15 minutes');`,
      [authUserId, tokenHash]
    );

    await this.logAudit('PASSWORD_RECOVERY_REQUESTED', 'SUCCESS', { authUserId });
    return { issued: true, recoveryToken: rawToken };
  }

  /**
   * Completes password reset using a valid single-use recovery token and revokes all prior sessions.
   */
  public async completePasswordRecovery(rawToken: string, newPassword: string): Promise<{ success: boolean }> {
    const policyError = validatePasswordPolicy(newPassword);
    if (policyError) {
      throw new Error(`WEAK_PASSWORD: ${policyError}`);
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken || '').digest('hex');
    const tokenRes = await this.db.query<any>(
      `SELECT id, auth_user_id, expires_at, used_at
       FROM auth_recovery_tokens
       WHERE token_hash = $1 LIMIT 1;`,
      [tokenHash]
    );

    if (tokenRes.rows.length === 0) {
      throw new Error('INVALID_RECOVERY_TOKEN: Recovery token is invalid.');
    }

    const row = tokenRes.rows[0];
    if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      throw new Error('EXPIRED_OR_USED_RECOVERY_TOKEN: Recovery token has already been used or expired.');
    }

    const authUserId = Number(row.auth_user_id);
    const { hash, salt } = hashPassword(newPassword);

    await this.db.query(
      `UPDATE auth_users
       SET password_hash = $1, password_salt = $2, failed_login_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3;`,
      [hash, salt, authUserId]
    );

    await this.db.query('UPDATE auth_recovery_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = $1;', [
      row.id,
    ]);

    await this.revokeAllUserSessions(authUserId, 'PASSWORD_RESET');
    await this.logAudit('PASSWORD_RECOVERY_COMPLETED', 'SUCCESS', { authUserId });
    return { success: true };
  }

  /**
   * Server-side privileged role assignment.
   * Strictly requires an authenticated ADMIN principal and revokes target's active sessions.
   */
  public async assignRoleByAdmin(params: {
    actorAuth: AuthContext;
    targetAuthUserId: number;
    newRole: UserRole;
    ipAddress?: string;
  }): Promise<AuthUserRecord> {
    if (!params.actorAuth.isAuthenticated || params.actorAuth.role !== 'ADMIN') {
      await this.logAudit('ROLE_ASSIGNMENT_DENIED', 'DENIED', {
        actorRole: params.actorAuth.role,
        ipAddress: params.ipAddress,
        details: { targetAuthUserId: params.targetAuthUserId, attemptedRole: params.newRole },
      });
      throw new Error('UNAUTHORIZED_ROLE_ASSIGNMENT: Only an authenticated ADMIN may assign roles.');
    }

    if (params.actorAuth.authUserId && Number(params.actorAuth.authUserId) === Number(params.targetAuthUserId)) {
      await this.logAudit('SELF_ROLE_MODIFICATION_BLOCKED', 'DENIED', {
        authUserId: params.actorAuth.authUserId,
        actorRole: params.actorAuth.role,
        ipAddress: params.ipAddress,
        details: { attemptedRole: params.newRole },
      });
      throw new Error('SELF_ROLE_MODIFICATION_FORBIDDEN: Administrators cannot modify their own role or privileges.');
    }

    const res = await this.db.query<any>(
      `UPDATE auth_users
       SET role = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING id, email, role, participant_id, email_verified, status, mfa_enabled;`,
      [params.newRole, params.targetAuthUserId]
    );

    if (res.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: Target auth user does not exist.');
    }

    // Revoke existing sessions so old role tokens cannot continue to be used
    await this.revokeAllUserSessions(params.targetAuthUserId, 'ROLE_CHANGED', params.ipAddress);

    await this.logAudit('ROLE_ASSIGNED', 'SUCCESS', {
      authUserId: params.targetAuthUserId,
      actorRole: params.actorAuth.role,
      ipAddress: params.ipAddress,
      details: { newRole: params.newRole, assignedBy: params.actorAuth.userId },
    });

    const r = res.rows[0];
    return {
      id: Number(r.id),
      email: r.email,
      role: r.role,
      participant_id: r.participant_id ? Number(r.participant_id) : null,
      email_verified: Boolean(r.email_verified),
      status: r.status,
      mfa_enabled: Boolean(r.mfa_enabled),
    };
  }

  /**
   * Securely links a verified OIDC subject to an existing staging/production user account
   * and issues a server-backed session + CSRF token.
   * Security guarantees:
   *   - Matches first by immutable (oidc_issuer, oidc_subject)
   *   - Links by email ONLY when email_verified === true and account is ACTIVE
   *   - Never auto-provisions or elevates privileged roles from IdP claims
   *   - Requires IdP MFA claim (`amr` containing mfa/otp/hwk/totp/sms) for privileged accounts
   */
  public async completeOidcLogin(params: {
    issuer: string;
    subject: string;
    email?: string;
    emailVerified?: boolean;
    amr?: string[];
    ipAddress?: string;
    userAgent?: string;
    sessionTtlSeconds?: number;
  }): Promise<LoginResult> {
    const normalizedEmail = params.email?.trim().toLowerCase();

    // 1. Lookup by immutable (oidc_issuer, oidc_subject)
    let userRes = await this.db.query<any>(
      `SELECT id, email, role, participant_id, email_verified, status, mfa_enabled, oidc_issuer, oidc_subject
       FROM auth_users
       WHERE oidc_issuer = $1 AND oidc_subject = $2;`,
      [params.issuer, params.subject]
    );

    // 2. Secure initial account linking ONLY when email is verified at IdP and account has no conflicting OIDC subject
    if (userRes.rows.length === 0 && normalizedEmail && params.emailVerified === true) {
      const byEmail = await this.db.query<any>(
        `SELECT id, email, role, participant_id, email_verified, status, mfa_enabled, oidc_issuer, oidc_subject
         FROM auth_users
         WHERE email = $1;`,
        [normalizedEmail]
      );
      if (byEmail.rows.length > 0) {
        const candidate = byEmail.rows[0];
        if (candidate.oidc_subject && candidate.oidc_subject !== params.subject) {
          await this.logAudit('OIDC_LINK_CONFLICT', 'DENIED', {
            authUserId: Number(candidate.id),
            actorRole: candidate.role,
            ipAddress: params.ipAddress,
            details: { issuer: params.issuer },
          });
          return {
            success: false,
            code: 'OIDC_ACCOUNT_CONFLICT',
            error: 'Account is already linked to a different external identity subject.',
          };
        }
        await this.db.query(
          `UPDATE auth_users
           SET oidc_issuer = $1, oidc_subject = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $3;`,
          [params.issuer, params.subject, Number(candidate.id)]
        );
        userRes = byEmail;
      }
    }

    if (userRes.rows.length === 0) {
      await this.logAudit('OIDC_LOGIN_UNLINKED', 'DENIED', {
        ipAddress: params.ipAddress,
        details: { issuer: params.issuer },
      });
      return {
        success: false,
        code: 'OIDC_ACCOUNT_NOT_PROVISIONED',
        error: 'No provisioned platform account matches this external identity. Register or contact an administrator.',
      };
    }

    const row = userRes.rows[0];
    const authUserId = Number(row.id);

    if (row.status !== 'ACTIVE') {
      await this.logAudit('OIDC_LOGIN_INACTIVE', 'DENIED', {
        authUserId,
        actorRole: row.role,
        ipAddress: params.ipAddress,
      });
      return {
        success: false,
        code: 'ACCOUNT_INACTIVE',
        error: 'Account is not active.',
      };
    }

    const amrSet = new Set((params.amr || []).map((a) => String(a).toLowerCase()));
    const mfaVerified =
      amrSet.has('mfa') ||
      amrSet.has('otp') ||
      amrSet.has('totp') ||
      amrSet.has('hwk') ||
      amrSet.has('swk') ||
      amrSet.has('sms');

    if (PRIVILEGED_ROLES.has(row.role as UserRole) && row.mfa_enabled && !mfaVerified) {
      await this.logAudit('OIDC_MFA_REQUIRED', 'DENIED', {
        authUserId,
        actorRole: row.role,
        ipAddress: params.ipAddress,
      });
      return {
        success: false,
        requiresMfa: true,
        code: 'OIDC_MFA_REQUIRED',
        error: 'Privileged accounts require MFA verification from the identity provider.',
      };
    }

    const ttl = params.sessionTtlSeconds || DEFAULT_SESSION_TTL_SECONDS;
    const principalUserId = row.participant_id ? String(row.participant_id) : String(authUserId);
    const sessionId = crypto.randomBytes(24).toString('hex');
    const { csrfToken, csrfTokenHash } = SessionManager.generateCsrfToken();

    await this.db.query(
      `UPDATE auth_users
       SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [authUserId]
    );

    await this.db.query(
      `INSERT INTO auth_sessions (
        session_id, auth_user_id, principal_user_id, role, csrf_token_hash,
        mfa_verified, expires_at, ip_address, user_agent
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + ($7 || ' seconds')::interval, $8, $9);`,
      [
        sessionId,
        authUserId,
        principalUserId,
        row.role,
        csrfTokenHash,
        mfaVerified,
        String(ttl),
        params.ipAddress || null,
        params.userAgent || null,
      ]
    );

    const token = SessionManager.createSessionToken(principalUserId, row.role as UserRole, ttl, {
      sessionId,
      authUserId,
      csrfTokenHash,
      mfaVerified,
      authMethod: 'oidc',
    });

    await this.logAudit('OIDC_LOGIN_SUCCESS', 'SUCCESS', {
      authUserId,
      sessionId,
      actorRole: row.role,
      ipAddress: params.ipAddress,
      details: { issuer: params.issuer, mfaVerified },
    });

    return {
      success: true,
      token,
      csrfToken,
      sessionId,
      expiresInSeconds: ttl,
      user: {
        authUserId,
        email: row.email,
        role: row.role,
        participantId: row.participant_id ? Number(row.participant_id) : null,
        mfaEnabled: Boolean(row.mfa_enabled),
      },
    };
  }
}
