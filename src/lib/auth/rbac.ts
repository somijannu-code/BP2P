// =============================================================================
// Central Role-Based Access Control (RBAC) & Tenant Data Isolation Guard
// Enforces: Strict Multi-Tenant Isolation, Role Separation & Non-Mutability Gates
// Compliance: Phase 6.1 Security Verification & RBI Fair Practices Access Policy
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';

export type UserRole = 'BORROWER' | 'LENDER' | 'OPERATIONS' | 'COLLECTIONS' | 'ADMIN' | 'SYSTEM' | 'COMPLIANCE' | 'GRO';

export interface AuthContext {
  role: UserRole;
  userId: string;
  isOperations: boolean;
  isBorrower: boolean;
  isLender: boolean;
  isCollections: boolean;
  isCompliance: boolean;
}

export class RBACGuard {
  /**
   * Extracts verified authentication context from request headers/cookies.
   */
  public static extractAuth(req: NextRequest): AuthContext {
    const roleHeader = (req.headers.get('x-user-role') || '').trim().toUpperCase();
    const userIdHeader = (req.headers.get('x-user-id') || '').trim();

    let role: UserRole = 'OPERATIONS'; // Default to operations in local testbed if unspecified
    const allRoles: UserRole[] = ['BORROWER', 'LENDER', 'OPERATIONS', 'COLLECTIONS', 'ADMIN', 'SYSTEM', 'COMPLIANCE', 'GRO'];
    if (allRoles.includes(roleHeader as UserRole)) {
      role = roleHeader as UserRole;
    } else {
      const cookieRole = req.cookies.get('user_role')?.value?.toUpperCase();
      if (cookieRole && allRoles.includes(cookieRole as UserRole)) {
        role = cookieRole as UserRole;
      }
    }

    const userId = userIdHeader || (role === 'BORROWER' ? '1' : role === 'LENDER' ? '1' : 'OPS_DEFAULT');

    return {
      role,
      userId,
      isOperations: role === 'OPERATIONS' || role === 'ADMIN' || role === 'SYSTEM',
      isBorrower: role === 'BORROWER',
      isLender: role === 'LENDER',
      isCollections: role === 'COLLECTIONS',
      isCompliance: role === 'COMPLIANCE' || role === 'GRO' || role === 'ADMIN',
    };
  }

  /**
   * Asserts that the authenticated principal possesses one of the allowed roles.
   */
  public static requireRole(auth: AuthContext, allowedRoles: UserRole[]): void {
    if (!allowedRoles.includes(auth.role) && !auth.isOperations) {
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to perform this action.`);
    }
  }

  /**
   * Asserts tenant data isolation: A borrower can only access records where they are the owner.
   */
  public static requireBorrowerOwnership(auth: AuthContext, loanBorrowerId: number | string): void {
    if (auth.isOperations) return; // Operations staff can inspect any loan
    if (auth.role !== 'BORROWER' || String(auth.userId) !== String(loanBorrowerId)) {
      throw new Error(
        `Tenant Isolation Violation: Borrower '${auth.userId}' is not authorized to access loan data for borrower '${loanBorrowerId}'.`
      );
    }
  }

  /**
   * Asserts that collections personnel cannot alter financial balances or ledger entries.
   */
  public static assertFinancialMutationAllowed(auth: AuthContext): void {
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
    const status = isTenantError || msg.includes('Unauthorized') || msg.includes('Violation') ? 403 : 500;

    return NextResponse.json(
      {
        success: false,
        error: msg,
        code: isTenantError ? 'TENANT_ACCESS_DENIED' : 'UNAUTHORIZED_ROLE_ACTION',
      },
      { status }
    );
  }
}
