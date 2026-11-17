// =============================================================================
// Central Role-Based Access Control (RBAC) & Tenant Data Isolation Guard
// Enforces: Strict Multi-Tenant Isolation, Role Separation & Non-Mutability Gates
// Compliance: Phase 6.1 Security Verification & RBI Fair Practices Access Policy
// Phase 9 Security Hardening: Maker-Checker separation, Anonymous fallback & BOLA
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';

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
   * Extracts verified authentication context from request headers/cookies.
   * Hardened: Defaults to ANONYMOUS when credentials are not supplied.
   */
  public static extractAuth(req: NextRequest): AuthContext {
    const roleHeader = (req.headers.get('x-user-role') || '').trim().toUpperCase();
    const userIdHeader = (req.headers.get('x-user-id') || '').trim();

    const allRoles: UserRole[] = [
      'ANONYMOUS',
      'BORROWER',
      'LENDER',
      'OPERATIONS',
      'OPERATIONS_MAKER',
      'OPERATIONS_CHECKER',
      'COLLECTIONS',
      'ADMIN',
      'SYSTEM',
      'COMPLIANCE',
      'GRO',
    ];

    let role: UserRole = 'ANONYMOUS';
    let userId: string = '';

    if (allRoles.includes(roleHeader as UserRole) && roleHeader !== 'ANONYMOUS') {
      role = roleHeader as UserRole;
      userId = userIdHeader;
    } else {
      const cookieRole = req.cookies.get('user_role')?.value?.toUpperCase();
      const cookieUserId = req.cookies.get('user_id')?.value;
      if (cookieRole && allRoles.includes(cookieRole as UserRole) && cookieRole !== 'ANONYMOUS') {
        role = cookieRole as UserRole;
        userId = cookieUserId || '';
      } else if (process.env.ALLOW_INSECURE_DEV_AUTH === 'true') {
        // Only if explicitly permitted in local dev sandbox
        role = 'OPERATIONS';
        userId = 'OPS_DEV_FALLBACK';
      }
    }

    const isAuthenticated = role !== 'ANONYMOUS' && !!userId;

    return {
      role,
      userId,
      isAuthenticated,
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
    const isUnauth = msg.includes('Authentication Required');
    
    let status = 403;
    let code = 'UNAUTHORIZED_ROLE_ACTION';

    if (isUnauth) {
      status = 401;
      code = 'AUTHENTICATION_REQUIRED';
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
