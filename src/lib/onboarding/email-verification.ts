// =============================================================================
// Bankscart Email Verification Foundation Service
// Phase 17: Cryptographically Secure CSPRNG Token Generation, SHA-256 Storage,
// Expiration, Single-Use Invalidation, Rate Limiting & Audit Trail
// =============================================================================

import crypto from 'crypto';
import { getDb, DatabaseClient } from '@/db/client';
import { isProduction, isDevelopment, isTest, isDevVerificationSimulationAllowed } from '@/config/environment';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { sendVerificationEmail, verificationLinkPath, type EmailDelivery } from '@/lib/notifications/auth-emails';

/**
 * Phase 71: when the email could not be sent and this is a sandbox (non-production) deployment,
 * the verification link may be shown to the person who just registered so testing can continue.
 * Never in production, never outside FINANCIAL_ENVIRONMENT=sandbox.
 */
export function isSandboxVerificationLinkAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const appEnv = (env.APP_ENV || '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();
  const financial = (env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
  return financial === 'sandbox' && appEnv !== 'production' && appEnv !== 'prod' && !(appEnv === '' && nodeEnv === 'production') && !isProduction(env);
}

export interface VerificationTokenResult {
  tokenHash: string;
  expiresAt: Date;
  rawToken?: string;
  devVerificationLink?: string;
  /** Phase 71: what actually happened to the verification email. */
  emailDelivery?: EmailDelivery;
  /** Phase 71: sandbox-only link for the registering user when the email wasn't sent. */
  sandboxVerificationLink?: string;
}

export interface VerifyEmailResult {
  success: boolean;
  code?: 'SUCCESS' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_ALREADY_USED' | 'RATE_LIMITED' | 'INTERNAL_ERROR';
  error?: string;
  authUserId?: number;
  email?: string;
}

// In-memory rate limiting bucket for resends (key -> timestamps)
const resendRateLimitBucket = new Map<string, number[]>();
const RESEND_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_RESENDS_PER_WINDOW = 3;

export class EmailVerificationService {
  /**
   * Helper to check and record rate limits by key (authUserId, email, or IP).
   * Returns true if within limits, false if rate limited.
   */
  public static checkAndRecordRateLimit(key: string | number): boolean {
    const stringKey = String(key).trim().toLowerCase();
    const now = Date.now();
    const history = resendRateLimitBucket.get(stringKey) || [];
    const recent = history.filter((ts) => now - ts < RESEND_WINDOW_MS);
    if (recent.length >= MAX_RESENDS_PER_WINDOW) {
      return false;
    }
    recent.push(now);
    resendRateLimitBucket.set(stringKey, recent);
    return true;
  }

  /**
   * Alias for generateVerificationToken with explicit plaintextToken returned.
   */
  public static async createVerificationToken(
    authUserId: number,
    email: string,
    reqMeta?: { ipAddress?: string; userAgent?: string },
    clientDb?: DatabaseClient
  ): Promise<VerificationTokenResult & { plaintextToken: string }> {
    const res = await this.generateVerificationToken(authUserId, email, reqMeta, clientDb);
    return {
      ...res,
      plaintextToken: res.rawToken || '',
    };
  }

  /**
   * Generates a cryptographically secure 256-bit email verification token,
   * stores its SHA-256 hash in PostgreSQL, and invalidates any previous pending tokens.
   */
  public static async generateVerificationToken(
    authUserId: number,
    email: string,
    reqMeta?: { ipAddress?: string; userAgent?: string },
    clientDb?: DatabaseClient
  ): Promise<VerificationTokenResult> {
    const db = clientDb || (await getDb());
    const normalizedEmail = email.trim().toLowerCase();

    // Invalidate prior unconsumed tokens for this user
    await db.query(
      `UPDATE auth_email_verification_tokens
       SET used_at = CURRENT_TIMESTAMP
       WHERE auth_user_id = $1 AND used_at IS NULL;`,
      [authUserId]
    );

    // Generate 32 bytes (256 bits) of CSPRNG entropy
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24-hour validity

    await db.query(
      `INSERT INTO auth_email_verification_tokens
        (auth_user_id, email, token_hash, expires_at, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6);`,
      [
        authUserId,
        normalizedEmail,
        tokenHash,
        expiresAt,
        reqMeta?.ipAddress || null,
        reqMeta?.userAgent || null,
      ]
    );

    // Log structured audit event
    await this.logAuditEvent(
      db,
      'EMAIL_VERIFICATION_INITIATED',
      authUserId,
      'SUCCESS',
      { email: normalizedEmail, expiresAt: expiresAt.toISOString() },
      reqMeta?.ipAddress
    );

    // Phase 71: actually send the email when a provider is configured; report the real outcome.
    const emailDelivery = await sendVerificationEmail(db, { email: normalizedEmail, rawToken });
    const devLink = verificationLinkPath(rawToken);
    const sandboxVerificationLink =
      emailDelivery !== 'SENT' && isSandboxVerificationLinkAllowed() ? devLink : undefined;

    // Strictly prohibit raw verification token leakage in production, staging, or ambiguous environments
    // (the sandbox link above is the only exception, for the registering user, and only when unsent).
    if (!isDevVerificationSimulationAllowed()) {
      return { tokenHash, expiresAt, emailDelivery, ...(sandboxVerificationLink ? { sandboxVerificationLink } : {}) };
    }

    return {
      tokenHash,
      expiresAt,
      rawToken,
      devVerificationLink: devLink,
      emailDelivery,
      ...(sandboxVerificationLink ? { sandboxVerificationLink } : {}),
    };
  }

  /**
   * Verifies an email verification token against database records.
   * Enforces token presence, hash comparison, single-use, and expiration.
   */
  public static async verifyToken(
    rawToken: string,
    clientDb?: DatabaseClient
  ): Promise<VerifyEmailResult> {
    if (!rawToken || typeof rawToken !== 'string' || rawToken.trim().length === 0) {
      return {
        success: false,
        code: 'TOKEN_INVALID',
        error: 'Verification token is required and cannot be empty.',
      };
    }

    const db = clientDb || (await getDb());
    const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');

    const res = await db.query<{
      id: string;
      auth_user_id: string;
      email: string;
      expires_at: Date;
      used_at: Date | null;
    }>(
      `SELECT id, auth_user_id, email, expires_at, used_at
       FROM auth_email_verification_tokens
       WHERE token_hash = $1
       LIMIT 1;`,
      [tokenHash]
    );

    if (res.rows.length === 0) {
      await this.logAuditEvent(db, 'EMAIL_VERIFICATION_FAILED', null, 'DENIED', {
        reason: 'TOKEN_NOT_FOUND',
      });
      return {
        success: false,
        code: 'TOKEN_INVALID',
        error: 'Verification token is invalid or unrecognized.',
      };
    }

    const row = res.rows[0];
    const authUserId = Number(row.auth_user_id);
    const now = new Date();

    if (row.used_at !== null) {
      await this.logAuditEvent(db, 'EMAIL_VERIFICATION_FAILED', authUserId, 'DENIED', {
        reason: 'TOKEN_ALREADY_USED',
      });
      return {
        success: false,
        code: 'TOKEN_ALREADY_USED',
        error: 'This verification link has already been used.',
      };
    }

    if (new Date(row.expires_at) < now) {
      await this.logAuditEvent(db, 'EMAIL_VERIFICATION_FAILED', authUserId, 'DENIED', {
        reason: 'TOKEN_EXPIRED',
      });
      return {
        success: false,
        code: 'TOKEN_EXPIRED',
        error: 'Verification token has expired. Please request a new verification email.',
      };
    }

    // Atomic consumption & user verification (optimistic concurrency guard against race conditions)
    const updateRes = await db.query<{ id: string }>(
      `UPDATE auth_email_verification_tokens
       SET used_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND used_at IS NULL
       RETURNING id;`,
      [row.id]
    );

    if (updateRes.rows.length === 0) {
      await this.logAuditEvent(db, 'EMAIL_VERIFICATION_FAILED', authUserId, 'DENIED', {
        reason: 'TOKEN_ALREADY_USED_CONCURRENT',
      });
      return {
        success: false,
        code: 'TOKEN_ALREADY_USED',
        error: 'This verification link has already been used.',
      };
    }

    await db.query(
      `UPDATE auth_users
       SET email_verified = TRUE, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [authUserId]
    );

    await db.query(
      `UPDATE onboarding_progress
       SET state = 'EMAIL_VERIFIED', updated_at = CURRENT_TIMESTAMP
       WHERE auth_user_id = $1 AND state = 'EMAIL_VERIFICATION_PENDING';`,
      [authUserId]
    );

    await this.logAuditEvent(db, 'EMAIL_VERIFIED_SUCCESS', authUserId, 'SUCCESS', {
      email: row.email,
    });

    return {
      success: true,
      code: 'SUCCESS',
      authUserId,
      email: row.email,
    };
  }

  /**
   * Resends an email verification token with strict rate limiting.
   */
  public static async resendVerificationToken(
    authUserId: number,
    email: string,
    reqMeta?: { ipAddress?: string; userAgent?: string },
    clientDb?: DatabaseClient
  ): Promise<VerificationTokenResult & { isRateLimited?: boolean }> {
    if (!this.checkAndRecordRateLimit(authUserId)) {
      const err = new Error('RATE_LIMITED: Maximum 3 verification resends allowed per 15 minutes.');
      (err as any).code = 'RATE_LIMITED';
      throw err;
    }

    return this.generateVerificationToken(authUserId, email, reqMeta, clientDb);
  }

  /**
   * Internal audit logger writing to auth_audit_events table.
   */
  private static async logAuditEvent(
    db: DatabaseClient,
    eventType: string,
    authUserId: number | null,
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED',
    details: Record<string, any>,
    ipAddress?: string
  ): Promise<void> {
    try {
      await db.query(
        `INSERT INTO auth_audit_events
          (event_type, auth_user_id, outcome, details_json, ip_address)
         VALUES ($1, $2, $3, $4, $5);`,
        [eventType, authUserId, outcome, JSON.stringify(details), ipAddress || null]
      );
    } catch {
      // Fail-closed resilience: never allow logging errors to interrupt core auth response
    }
  }

  /**
   * Test-only helper to clear in-memory rate limiting counters.
   */
  public static clearRateLimitBucketForTests(): void {
    resendRateLimitBucket.clear();
  }
}
