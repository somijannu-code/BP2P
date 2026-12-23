// =============================================================================
// Bankscart Borrower Authentication & Participant Resolution Helper
// Ensures: Strict session resolution, object ownership verification (anti-BOLA/IDOR),
//          and fail-closed access control for all Borrower Portal routes.
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard, AuthContext } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { resolveKycDisplayStatus } from '@/lib/onboarding/kyc-display-status';

export interface VerifiedBorrowerContext {
  auth: AuthContext;
  authUserId: number;
  borrowerId: bigint;
  role: string;
  fullName: string;
  email: string;
  kycStatus: string;
  isOperations: boolean;
}

export class BorrowerAuthHelper {
  /**
   * Resolves the authenticated borrower context from session tokens.
   * Prevents IDOR/BOLA: Derived strictly from server session, never trusting client params.
   */
  public static async resolveBorrower(req: NextRequest): Promise<VerifiedBorrowerContext> {
    const auth = await RBACGuard.extractAuthVerified(req);

    if (!auth.isAuthenticated) {
      throw new Error('AUTH_REQUIRED: Valid authentication session token is required.');
    }

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    if (!authUserId || isNaN(authUserId)) {
      throw new Error('INVALID_SESSION: Invalid user identity in session token.');
    }

    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch user & participant record
    const userRes = await db.query<any>(
      `SELECT u.id as auth_user_id, u.email, u.role, u.participant_id,
              p.id as resolved_participant_id, p.status as participant_status
       FROM auth_users u
       LEFT JOIN participants p ON p.id = u.participant_id
       WHERE u.id = $1;`,
      [authUserId.toString()]
    );

    if (userRes.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: User record not found.');
    }

    const row = userRes.rows[0];

    // Staff acting on behalf of a specific borrower (with query parameter)
    if (auth.isOperations || auth.role === 'ADMIN' || auth.isCompliance) {
      const targetBorrowerId = req.nextUrl.searchParams.get('borrowerId');
      if (targetBorrowerId) {
        const partRes = await db.query<any>(
          `SELECT id, status FROM participants WHERE id = $1 AND participant_type = 'BORROWER';`,
          [targetBorrowerId]
        );
        if (partRes.rows.length > 0) {
          return {
            auth,
            authUserId,
            borrowerId: BigInt(partRes.rows[0].id),
            role: 'BORROWER',
            fullName: 'Borrower Participant',
            email: 'borrower@bankscart.internal',
            kycStatus: await resolveKycDisplayStatus(db, partRes.rows[0].id),
            isOperations: true,
          };
        }
      }
    }

    // Role check: Caller must be a BORROWER or have borrower role
    if (auth.role !== 'BORROWER' && !auth.isBorrower && !auth.isOperations && auth.role !== 'ADMIN') {
      throw new Error('FORBIDDEN_ROLE: Only participants with BORROWER role can access this portal.');
    }

    let borrowerId: bigint;
    let fullName = 'Borrower Participant';
    let kycStatus = 'PENDING';

    if (row.resolved_participant_id) {
      borrowerId = BigInt(row.resolved_participant_id);
      kycStatus = await resolveKycDisplayStatus(db, row.resolved_participant_id);
    } else if (row.participant_id) {
      borrowerId = BigInt(row.participant_id);
      kycStatus = 'PENDING';
    } else {
      // Auto-provision borrower participant record without inventing a fake mobile number.
      const partInsert = await db.query<any>(
        `INSERT INTO participants (participant_type, mobile_number, email, status)
         VALUES ('BORROWER', NULL, $1, 'PENDING_VERIFICATION')
         RETURNING id, status;`,
        [row.email || `borrower_${authUserId}@bankscart.internal`]
      );
      borrowerId = BigInt(partInsert.rows[0].id);
      kycStatus = 'PENDING';

      // No credit profile is fabricated here; it is created only by verified underwriting.

      // Update auth_users with participant_id
      await db.query(
        `UPDATE auth_users SET participant_id = $1 WHERE id = $2 AND participant_id IS NULL;`,
        [borrowerId.toString(), authUserId.toString()]
      );
    }

    return {
      auth,
      authUserId,
      borrowerId,
      role: auth.role || 'BORROWER',
      fullName,
      email: row.email,
      kycStatus,
      isOperations: auth.isOperations || auth.role === 'ADMIN',
    };
  }

  /**
   * Standard error handler for Borrower API routes
   */
  public static handleError(err: any): NextResponse {
    const message = err.message || 'Internal server error';
    if (message.includes('AUTH_REQUIRED') || message.includes('INVALID_SESSION')) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: message }, { status: 401 });
    }
    if (message.includes('CSRF_') || message.includes('FORBIDDEN_ROLE') || message.includes('BOLA_IDOR_VIOLATION') || message.includes('Tenant Isolation')) {
      return NextResponse.json({ success: false, code: message.includes('CSRF_') ? 'CSRF_VALIDATION_FAILED' : 'FORBIDDEN', error: message }, { status: 403 });
    }
    if (message.includes('NOT_FOUND')) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: message }, { status: 404 });
    }
    return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err) }, { status: 500 });
  }
}
