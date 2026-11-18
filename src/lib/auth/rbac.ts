// =============================================================================
// Central Role-Based Access Control (RBAC) & Tenant Data Isolation Guard
// Enforces: Strict Multi-Tenant Isolation, Role Separation & Non-Mutability Gates
// Compliance: Phase 6.1 Security Verification & RBI Fair Practices Access Policy
// Phase 9 Security Hardening: Maker-Checker separation, Anonymous fallback & BOLA
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { SessionManager, SessionPayload } from './session';
import { CsrfProtection } from './csrf';

export type UserRole =
  | 'ANONYMOUS'
  | 'BORROWER'
  | 'LENDER'
  | 'OPERATIONS'
  | 'OPERATIONS_MAKER'
  | 'OPERATIONS_CHECKER'
  | 'COLLECTIONS'
  | 'ADMIN'
  | 'SYSTEM'
  | 'COMPLIANCE'
  | 'GRO';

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
   */
  public static requireRole(auth: AuthContext, allowedRoles: UserRole[]): void {
    this.requireAuthenticated(auth);
    if (!allowedRoles.includes(auth.role) && !auth.isOperations) {
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to perform this action.`);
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
  public static handleAuthError(err: any): NextResponse {
    const msg = err.message || 'Access Denied';
    const isTenantError = msg.includes('Tenant Isolation Violation');
    const isMakerCheckerError = msg.includes('Maker-Checker Invariant Violation');
    const isBolaError = msg.includes('BOLA_IDOR_VIOLATION');
    const isCsrfError = msg.includes('CSRF_');
    const isUnauth = msg.includes('Authentication Required');
    
    let status = 403;
    let code = 'UNAUTHORIZED_ROLE_ACTION';

    if (isUnauth) {
      status = 401;
      code = 'AUTHENTICATION_REQUIRED';
    } else if (isCsrfError) {
      status = 403;
      code = 'CSRF_VALIDATION_FAILED';
    } else if (isBolaError) {
      status = 403;
      code = 'BOLA_IDOR_VIOLATION';
    } else if (isTenantError) {
      status = 403;
      code = 'TENANT_ACCESS_DENIED';
    } else if (isMakerCheckerError) {
      status = 403;
      code = 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED';
    }

    return NextResponse.json(
      {
        success: false,
        error: msg,
        code,
      },
      { status }
    );
  }
}
