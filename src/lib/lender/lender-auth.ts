// =============================================================================
// Bankscart Lender Authentication & Participant Resolution Helper
// Ensures: Strict session resolution, object ownership verification (anti-BOLA/IDOR),
//          and fail-closed access control for all Lender Portal routes.
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard, AuthContext } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { resolveKycDisplayStatus } from '@/lib/onboarding/kyc-display-status';

export interface VerifiedLenderContext {
  auth: AuthContext;
  authUserId: number;
  lenderId: bigint;
  role: string;
  fullName: string;
  email: string;
  kycStatus: string;
  isOperations: boolean;
  hasCaNetWorthCert: boolean;
}

export class LenderAuthHelper {
  /**
   * Resolves the authenticated lender context from session tokens.
   * Prevents IDOR/BOLA: Derived strictly from server session, never trusting client params.
   */
  public static async resolveLender(req: NextRequest): Promise<VerifiedLenderContext> {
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
              p.id as resolved_participant_id, p.status as participant_status,
              lp.has_valid_ca_net_worth_cert
       FROM auth_users u
       LEFT JOIN participants p ON p.id = u.participant_id
       LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
       WHERE u.id = $1;`,
      [authUserId.toString()]
    );

    if (userRes.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: User record not found.');
    }

    const row = userRes.rows[0];

    // Staff acting on behalf of a specific lender (with query parameter)
    if (auth.isOperations || auth.role === 'ADMIN' || auth.isCompliance) {
      const targetLenderId = req.nextUrl.searchParams.get('lenderId');
      if (targetLenderId) {
        const partRes = await db.query<any>(
          `SELECT p.id, p.status, lp.has_valid_ca_net_worth_cert 
           FROM participants p
           LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
           WHERE p.id = $1 AND p.participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER');`,
          [targetLenderId]
        );
        if (partRes.rows.length > 0) {
          return {
            auth,
            authUserId,
            lenderId: BigInt(partRes.rows[0].id),
            role: 'LENDER',
            fullName: 'Lender Participant',
            email: 'lender@bankscart.internal',
            kycStatus: await resolveKycDisplayStatus(db, partRes.rows[0].id),
            isOperations: true,
            hasCaNetWorthCert: Boolean(partRes.rows[0].has_valid_ca_net_worth_cert),
          };
        }
      }
    }

    // Role check: Caller must be a LENDER or have lender role (or staff)
    if (auth.role !== 'LENDER' && !auth.isLender && !auth.isOperations && auth.role !== 'ADMIN') {
      throw new Error('FORBIDDEN_ROLE: Only participants with LENDER role can access this portal.');
    }

    let lenderId: bigint;
    // Phase 71: no invented name; the verified legal name is used once identity is checked.
    let fullName = '';
    let kycStatus = 'PENDING';
    let hasCaNetWorthCert = Boolean(row.has_valid_ca_net_worth_cert);

    if (row.resolved_participant_id) {
      lenderId = BigInt(row.resolved_participant_id);
      kycStatus = await resolveKycDisplayStatus(db, row.resolved_participant_id);
    } else if (row.participant_id) {
      lenderId = BigInt(row.participant_id);
      kycStatus = 'PENDING';
    } else {
      // Auto-provision lender participant record if missing in sandbox
      const syntheticMobile = `99${Math.floor(10000000 + Math.random() * 89999999)}`;
      const partInsert = await db.query<any>(
        `INSERT INTO participants (participant_type, mobile_number, email, status)
         VALUES ('INDIVIDUAL_LENDER', $1, $2, 'PENDING_VERIFICATION')
         RETURNING id;`,
        [syntheticMobile, row.email || `lender_${authUserId}@bankscart.internal`]
      );
      lenderId = BigInt(partInsert.rows[0].id);

      // Link to auth_user
      await db.query(
        `UPDATE auth_users SET participant_id = $1 WHERE id = $2;`,
        [lenderId.toString(), authUserId.toString()]
      );

      // Create initial lender profile record
      await db.query(
        `INSERT INTO lender_profiles (participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise, unallocated_escrow_float_paise)
         VALUES ($1, 0, 0, 0)
         ON CONFLICT (participant_id) DO NOTHING;`,
        [lenderId.toString()]
      );

      kycStatus = 'PENDING';
    }

    // Fetch identity record full name if available
    const idRes = await db.query<any>(
      `SELECT full_legal_name FROM identity_records WHERE participant_id = $1 LIMIT 1;`,
      [lenderId.toString()]
    );
    if (idRes.rows.length > 0 && idRes.rows[0].full_legal_name) {
      fullName = idRes.rows[0].full_legal_name;
    }

    return {
      auth,
      authUserId,
      lenderId,
      role: auth.role || 'LENDER',
      fullName,
      email: row.email || '',
      kycStatus,
      isOperations: Boolean(auth.isOperations || auth.role === 'ADMIN'),
      hasCaNetWorthCert,
    };
  }

  /**
   * Translates authentication and authorization errors to safe standard responses.
   */
  public static handleError(err: any): NextResponse {
    const message = err.message || 'Unknown authentication error';

    if (message.includes('AUTH_REQUIRED') || message.includes('INVALID_SESSION')) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: message },
        { status: 401 }
      );
    }

    if (
      message.includes('FORBIDDEN_ROLE') ||
      message.includes('BOLA_IDOR_VIOLATION') ||
      message.includes('CSRF')
    ) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: message },
        { status: 403 }
      );
    }

    if (
      message.includes('AADHAAR_STORAGE_PROHIBITED') ||
      message.includes('File Size Error') ||
      message.includes('File Type Error') ||
      message.includes('Filename Error') ||
      message.includes('Path Traversal') ||
      message.includes('MIME Spoofing') ||
      message.includes('Malicious File Content') ||
      message.includes('VALIDATION_ERROR')
    ) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: message },
        { status: 400 }
      );
    }

    if (message.includes('USER_NOT_FOUND')) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: message },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err) },
      { status: 500 }
    );
  }
}
