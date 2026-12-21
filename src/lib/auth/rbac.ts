// =============================================================================
// Central Role-Based Access Control (RBAC) & Tenant Data Isolation Guard
// Enforces: Strict Multi-Tenant Isolation, Role Separation & Non-Mutability Gates
// Compliance: Phase 6.1 Security Verification & RBI Fair Practices Access Policy
// Phase 9 Security Hardening: Maker-Checker separation, Anonymous fallback & BOLA
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { SessionManager, SessionPayload } from './session';
import { CsrfProtection } from './csrf';
import { RedisService } from '../infra/redis';
import { PostgresConnectionManager } from '@/db/client';
import { redactInternal } from '@/lib/http/safe-error';

export type UserRole =
  | 'ANONYMOUS'
  | 'BORROWER'
  | 'LENDER'
  | 'OPERATIONS'
  | 'OPERATIONS_MAKER'
  | 'OPERATIONS_CHECKER'
  | 'KYC_OFFICER'
  | 'UNDERWRITER'
  | 'FINANCE_OPERATOR'
  | 'COLLECTIONS'
  | 'ADMIN'
  | 'SYSTEM'
  | 'COMPLIANCE'
  | 'GRO'
  | 'AUDITOR';

export interface AuthContext {
  role: UserRole;
  userId: string;
  authUserId?: number;
  sessionId?: string;
  authTransport?: 'bearer' | 'cookie';
  sessionPayload?: SessionPayload;
  isOperations: boolean;
  isMaker?: boolean;
  isChecker?: boolean;
  isBorrower: boolean;
  isLender: boolean;
  isCollections: boolean;
  isCompliance: boolean;
  isAuthenticated?: boolean;
  emailVerified?: boolean;
}

export class RBACGuard {
  /**
   * Extracts verified authentication context from request session token.
   * Hardened: Strictly derives principal from cryptographically signed HMAC-SHA256 session token.
   * Client-supplied headers (x-user-role, x-user-id) are never accepted as proof of identity.
   */
  public static extractAuth(req: NextRequest): AuthContext {
    // 1. Verify cryptographic session token (signature, expiry, revocation cache)
    const sessionResult = SessionManager.parseSessionFromRequest(req);

    if (sessionResult.valid && sessionResult.payload) {
      const { role, userId, sessionId, authUserId } = sessionResult.payload;

      return {
        role,
        userId,
        authUserId,
        sessionId,
        authTransport: sessionResult.authTransport,
        sessionPayload: sessionResult.payload,
        isAuthenticated: true,
        isOperations:
          role === 'OPERATIONS' ||
          role === 'OPERATIONS_MAKER' ||
          role === 'OPERATIONS_CHECKER' ||
          role === 'ADMIN' ||
          role === 'SYSTEM',
        isMaker: role === 'OPERATIONS_MAKER' || role === 'OPERATIONS' || role === 'ADMIN',
        isChecker: role === 'OPERATIONS_CHECKER' || role === 'ADMIN',
        isBorrower: role === 'BORROWER',
        isLender: role === 'LENDER',
        isCollections: role === 'COLLECTIONS',
        isCompliance: role === 'COMPLIANCE' || role === 'GRO' || role === 'ADMIN',
      };
    }

    // 2. No valid session present.
    // Client-supplied headers (x-user-role, x-user-id) must NEVER be trusted as proof of identity.
    // Fail closed: evaluate strictly to ANONYMOUS.
    return {
      role: 'ANONYMOUS',
      userId: '',
      isAuthenticated: false,
      isOperations: false,
      isMaker: false,
      isChecker: false,
      isBorrower: false,
      isLender: false,
      isCollections: false,
      isCompliance: false,
    };
  }

  /**
   * Multi-instance safe authentication extraction:
   * Verifies cryptographic JWT signature, shared Redis revocation registry,
   * AND falls back to PostgreSQL `auth_sessions.revoked_at` if Redis is unavailable
   * or the session was created via StagingAuthService (`authUserId` present).
   */
  /**
   * Phase 64: every authenticated request must map to a live server-side session
   * (auth_sessions row) in EVERY environment, automated tests included. Sessionless signed
   * tokens — which can never be revoked — are always refused. (Phase 63 briefly allowed them
   * under APP_ENV=test while legacy suites were migrated to tests/helpers/tracked-session.ts.)
   */
  public static sessionlessTokensAllowed(_env: NodeJS.ProcessEnv = process.env): boolean {
    return false;
  }

  public static async extractAuthVerified(req: NextRequest): Promise<AuthContext> {
    const base = this.extractAuth(req);
    if (!base.isAuthenticated) {
      return base;
    }
    const strict = !this.sessionlessTokensAllowed();

    const anonymousFallback: AuthContext = {
      role: 'ANONYMOUS',
      userId: '',
      isAuthenticated: false,
      isOperations: false,
      isMaker: false,
      isChecker: false,
      isBorrower: false,
      isLender: false,
      isCollections: false,
      isCompliance: false,
    };

    if (!base.sessionId) {
      return strict ? anonymousFallback : base;
    }

    // 1. Check shared Redis revocation across instances
    const redisCheck = await RedisService.checkSessionRevoked(base.sessionId);
    if (redisCheck.revoked) {
      SessionManager.revokeSessionSync(base.sessionId);
      return anonymousFallback;
    }

    // 2. Always verify against authoritative PostgreSQL auth_sessions when Redis is degraded
    //    OR when session belongs to a persisted auth_user (multi-instance consistency).
    if (strict || base.authUserId || redisCheck.source === 'degraded_unavailable') {
      try {
        const db = await PostgresConnectionManager.getClient();
        const res = await db.query<{ revoked_at: any; expires_at: any; email_verified?: boolean }>(
          `SELECT s.revoked_at, s.expires_at, u.email_verified
           FROM auth_sessions s
           LEFT JOIN auth_users u ON u.id = s.auth_user_id
           WHERE s.session_id = $1 LIMIT 1;`,
          [base.sessionId]
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
            SessionManager.revokeSessionSync(base.sessionId);
            return anonymousFallback;
          }
          if (row.email_verified !== undefined && row.email_verified !== null) {
            base.emailVerified = Boolean(row.email_verified);
          }
        } else if (strict || base.authUserId) {
          // Token whose server-side session does not exist -> fail closed
          return anonymousFallback;
        }
      } catch {
        // If the DB itself is unavailable, fail closed
        if (strict || base.authUserId) {
          return anonymousFallback;
        }
      }
    }

    return base;
  }

  /**
   * Enforces CSRF double-submit & origin verification on cookie-authenticated state-changing requests.
   */
  public static requireCsrfForCookieMutation(req: NextRequest, auth: AuthContext): void {
    if (auth.authTransport !== 'cookie') return;
    const check = CsrfProtection.verifyRequest(req, {
      authTransport: auth.authTransport,
      sessionPayload: auth.sessionPayload,
    });
    if (!check.valid) {
      throw new Error(check.error || 'CSRF_VALIDATION_FAILED: Invalid CSRF token.');
    }
  }

  /**
   * Asserts that the principal is authenticated.
   */
  public static requireAuthenticated(auth: AuthContext): void {
    const isUnauth = auth.role === 'ANONYMOUS' || auth.isAuthenticated === false || !auth.userId;
    if (isUnauth) {
      throw new Error('Authentication Required: Anonymous access to protected resource is rejected.');
    }
  }

  /**
   * Asserts that the authenticated principal possesses one of the allowed roles.
   * If the role is a retail customer (BORROWER or LENDER) whose email is unverified,
   * access to protected endpoints is rejected fail-closed.
   */
  public static requireRole(auth: AuthContext, allowedRoles: UserRole[]): void {
    this.requireAuthenticated(auth);
    if (!allowedRoles.includes(auth.role) && !auth.isOperations) {
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to perform this action.`);
    }
    if ((auth.role === 'BORROWER' || auth.role === 'LENDER') && auth.emailVerified === false) {
      throw new Error(
        'EMAIL_VERIFICATION_REQUIRED: You must verify your email address before accessing protected borrower or lender features.'
      );
    }
  }

  /**
   * Explicitly asserts that an account has verified its email address.
   */
  public static requireVerifiedEmail(auth: AuthContext): void {
    this.requireAuthenticated(auth);
    if (auth.isOperations) return;
    if (auth.emailVerified === false) {
      throw new Error(
        'EMAIL_VERIFICATION_REQUIRED: You must verify your email address before accessing protected borrower or lender features.'
      );
    }
  }

  /**
   * Asserts tenant data isolation: A borrower can only access records where they are the owner.
   */
  public static requireBorrowerOwnership(auth: AuthContext, loanBorrowerId: number | string): void {
    this.requireAuthenticated(auth);
    if (auth.isOperations) return; // Operations staff can inspect any loan for underwriting
    if (auth.role !== 'BORROWER' || String(auth.userId) !== String(loanBorrowerId)) {
      throw new Error(
        `Tenant Isolation Violation: Borrower '${auth.userId}' is not authorized to access loan data for borrower '${loanBorrowerId}'.`
      );
    }
  }

  /**
   * Asserts tenant data isolation: A lender can only access records where they are the owner.
   */
  public static requireLenderOwnership(auth: AuthContext, investmentLenderId: number | string): void {
    this.requireAuthenticated(auth);
    if (auth.isOperations) return; // Operations staff can inspect for servicing
    if (auth.role !== 'LENDER' || String(auth.userId) !== String(investmentLenderId)) {
      throw new Error(
        `Tenant Isolation Violation: Lender '${auth.userId}' is not authorized to access investment data for lender '${investmentLenderId}'.`
      );
    }
  }

  /**
   * Asserts that the authenticated principal is a LENDER and prevents BOLA/IDOR client-side tampering.
   * Model A requirement: Only authenticated lenders can preview or commit investment allocations.
   */
  public static assertLenderInvestmentAuthority(auth: AuthContext, suppliedLenderId?: string | number | bigint | null): bigint {
    this.requireAuthenticated(auth);
    if (auth.role !== 'LENDER') {
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to make investment commitments. Only verified lenders can commit funds.`);
    }
    if (auth.emailVerified === false) {
      throw new Error(
        'EMAIL_VERIFICATION_REQUIRED: You must verify your email address before making investment commitments.'
      );
    }
    if (suppliedLenderId !== undefined && suppliedLenderId !== null && String(suppliedLenderId).trim() !== '') {
      if (String(suppliedLenderId).trim() !== String(auth.userId).trim()) {
        throw new Error(
          `BOLA_IDOR_VIOLATION: Authenticated lender '${auth.userId}' cannot submit commitments for lender '${suppliedLenderId}'.`
        );
      }
    }
    return BigInt(auth.userId);
  }

  /**
   * Asserts participant identity authority for onboarding and profile mutations.
   * Derives participantId authoritatively from the verified session.
   * If a client supplies a participantId:
   *   - Operations/Admin can act on behalf of the participant.
   *   - Regular participants (BORROWER/LENDER) must match their session userId exactly, or fail with BOLA_IDOR_VIOLATION (403).
   *   - Anonymous requests fail with AUTHENTICATION_REQUIRED (401).
   */
  public static assertParticipantAuthority(
    auth: AuthContext,
    expectedRole?: UserRole,
    suppliedParticipantId?: string | number | bigint | null
  ): number {
    this.requireAuthenticated(auth);

    if (expectedRole && auth.role !== expectedRole && !auth.isOperations) {
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to perform actions reserved for '${expectedRole}'.`);
    }

    if (auth.isOperations) {
      if (suppliedParticipantId !== undefined && suppliedParticipantId !== null && String(suppliedParticipantId).trim() !== '') {
        const parsed = Number(suppliedParticipantId);
        if (isNaN(parsed) || parsed <= 0) {
          throw new Error('Invalid participantId provided.');
        }
        return parsed;
      }
      const parsed = Number(auth.userId);
      return isNaN(parsed) ? 0 : parsed;
    }

    // For non-operations (BORROWER, LENDER, etc.), verify against session identity
    const sessionParticipantId = Number(auth.userId);
    if (isNaN(sessionParticipantId) || sessionParticipantId <= 0) {
      throw new Error('Authentication Required: Valid session participant identity could not be resolved.');
    }

    if (suppliedParticipantId !== undefined && suppliedParticipantId !== null && String(suppliedParticipantId).trim() !== '') {
      if (String(suppliedParticipantId).trim() !== String(auth.userId).trim()) {
        throw new Error(
          `BOLA_IDOR_VIOLATION: Authenticated ${auth.role} '${auth.userId}' cannot act on behalf of participant '${suppliedParticipantId}'.`
        );
      }
    }

    return sessionParticipantId;
  }

  /**
   * Asserts Maker-Checker Dual-Control separation:
   * A maker cannot approve or check their own action (MAKER_CHECKER_SELF_APPROVAL_PROHIBITED).
   */
  public static assertMakerCheckerSeparation(makerId: string, checkerId: string): void {
    if (!makerId || !checkerId) {
      throw new Error('Maker-Checker Invariant Violation: Both makerId and checkerId must be provided.');
    }
    if (String(makerId).trim() === String(checkerId).trim()) {
      throw new Error(
        `Maker-Checker Invariant Violation: Maker '${makerId}' cannot approve or check their own action (MAKER_CHECKER_SELF_APPROVAL_PROHIBITED).`
      );
    }
  }

  /**
   * Asserts that collections personnel cannot alter financial balances or ledger entries.
   */
  public static assertFinancialMutationAllowed(auth: AuthContext): void {
    this.requireAuthenticated(auth);
    if (auth.role === 'COLLECTIONS') {
      throw new Error(
        `Fair Practices Separation Violation: Collections recovery personnel are strictly prohibited from mutating financial allocations, altering loan balances, or executing ledger entries.`
      );
    }
    if (auth.role === 'LENDER') {
      throw new Error(
        `Authorization Violation: Lenders cannot directly trigger repayment allocation or mutate loan servicing states.`
      );
    }
  }

  /**
   * Standard error response formatter for authorization rejections.
   */
  /** True when an error message is an authentication/authorisation decision rather than a failure. */
  public static looksLikeAccessDenial(msg: string): boolean {
    return /Unauthori[sz]ed|Unauthenticated|Authentication Required|Authori[sz]ation Violation|Forbidden|Access Denied|not permitted|not authori[sz]ed|Permission|Violation|PROHIBITED|Invalid participantId|ROLE|CSRF_|EMAIL_VERIFICATION|WAIVER|Tenant/i.test(
      msg || ''
    );
  }

  public static handleAuthError(err: any): NextResponse {
    const msg = err?.message || 'Access Denied';
    const isTenantError = msg.includes('Tenant Isolation Violation');
    const isMakerCheckerError = msg.includes('Maker-Checker Invariant Violation') || msg.includes('MAKER_CHECKER_SELF_APPROVAL_PROHIBITED');
    const isBolaError = msg.includes('BOLA_IDOR_VIOLATION');
    const isWaiverExecutionError = msg.includes('UNAUTHORIZED_WAIVER_EXECUTION');
    const isWaiverError = msg.includes('UNAUTHORIZED_WAIVER');
    const isCsrfError = msg.includes('CSRF_');
    const isEmailVerificationError = msg.includes('EMAIL_VERIFICATION_REQUIRED');
    const isUnauth = msg.includes('Authentication Required');
    
    let status = 403;
    let code = 'UNAUTHORIZED_ROLE_ACTION';

    if (isUnauth) {
      status = 401;
      code = 'AUTHENTICATION_REQUIRED';
    } else if (isEmailVerificationError) {
      status = 403;
      code = 'EMAIL_VERIFICATION_REQUIRED';
    } else if (isCsrfError) {
      status = 403;
      code = 'CSRF_VALIDATION_FAILED';
    } else if (isBolaError) {
      status = 403;
      code = 'BOLA_IDOR_VIOLATION';
    } else if (isWaiverExecutionError) {
      status = 403;
      code = 'UNAUTHORIZED_WAIVER_EXECUTION';
    } else if (isWaiverError) {
      status = 403;
      code = 'UNAUTHORIZED_WAIVER';
    } else if (isTenantError) {
      status = 403;
      code = 'TENANT_ACCESS_DENIED';
    } else if (isMakerCheckerError) {
      status = 403;
      code = 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED';
    } else if (!RBACGuard.looksLikeAccessDenial(msg)) {
      // Phase 78: an error that is not an access decision (a database or code failure) is a server
      // error, not "access denied". Nothing about it is shown to the browser.
      return NextResponse.json(
        { success: false, error: 'Something went wrong on our side. Please try again.', code: 'INTERNAL_ERROR' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        // Phase 77: never echo database/driver/runtime text to the browser.
        error: redactInternal(msg),
        code,
      },
      { status }
    );
  }
}
