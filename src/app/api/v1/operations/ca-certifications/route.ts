// =============================================================================
// Operations CA Net-Worth Certifications Collection API Route
// GET  /api/v1/operations/ca-certifications -> List cases
// POST /api/v1/operations/ca-certifications -> Submit new certificate for review
// Phase 22.1: Independent Commitment Integrity & CA Certification Audit
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { CaCertificationService } from '@/lib/compliance/ca-certification-service';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const isOps = auth.isOperations || auth.role === 'ADMIN' || auth.role === 'OPERATIONS_MAKER';
    const db = await PostgresConnectionManager.getClient();

    let query = `SELECT * FROM ca_certification_verification_cases ORDER BY created_at DESC;`;
    let params: any[] = [];

    if (!isOps) {
      // Ordinary lender can only view their own cases
      const userRes = await db.query(
        `SELECT participant_id FROM auth_users WHERE id = $1;`,
        [authUserId]
      );
      // Only a lender sees their own cases; a login with no linked lender participant sees none
      // (never fall back to the login id, which could match someone else's participant id).
      const lenderId = auth.role === 'LENDER' ? userRes.rows[0]?.participant_id : null;
      if (!lenderId) {
        return NextResponse.json({ success: true, cases: [] });
      }
      query = `SELECT * FROM ca_certification_verification_cases WHERE lender_id = $1 ORDER BY created_at DESC;`;
      params = [lenderId.toString()];
    }

    const res = await db.query(query, params);
    const cases = res.rows.map((r: any) => ({
      id: r.id.toString(),
      caseUuid: r.case_uuid,
      lenderId: r.lender_id.toString(),
      caUdin: r.ca_udin,
      caMembershipNumber: r.ca_membership_number,
      caCertifiedNetWorthPaise: r.ca_certified_net_worth_paise.toString(),
      status: r.status,
      caCertIssueDate: r.ca_cert_issue_date,
      caCertExpiryDate: r.ca_cert_expiry_date,
      createdAt: r.created_at,
    }));

    return NextResponse.json({
      success: true,
      cases,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'FETCH_FAILED', error: redactInternal(err.message) || 'Failed to list CA certification cases.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const {
      caMembershipNumber,
      caFirmRegistrationNumber,
      caUdin,
      caCertifiedNetWorthPaise,
      issueDate,
      documentId,
    } = body;

    if (!caMembershipNumber || !caUdin || !caCertifiedNetWorthPaise || !issueDate) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Missing required certificate fields.' },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const userRes = await db.query(
      `SELECT participant_id FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    // A CA net-worth certificate is filed by a lender for their own participant record only.
    if (auth.role !== 'LENDER' || !userRes.rows[0]?.participant_id) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only a signed-in lender account can submit a CA certificate.' },
        { status: 403 }
      );
    }
    const lenderId = BigInt(userRes.rows[0].participant_id);

    const createdCase = await CaCertificationService.submitCertificateForVerification({
      lenderId,
      authUserId: BigInt(authUserId),
      caMembershipNumber,
      caFirmRegistrationNumber,
      caUdin,
      caCertifiedNetWorthPaise: BigInt(caCertifiedNetWorthPaise),
      issueDate,
      documentId,
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'Bankscart-Client',
    });

    return NextResponse.json(
      {
        success: true,
        message: 'CA Certificate submitted for Operations Maker-Checker review. Uncertified ₹10 Lakh cap remains in effect until independent approval.',
        case: serializeWithBigInt(createdCase),
      },
      { status: 201 }
    );
  } catch (err: any) {
    const isValidationError =
      err.message?.includes('INVALID_') ||
      err.message?.includes('INSUFFICIENT_') ||
      err.message?.includes('EXPIRED_') ||
      err.message?.includes('FUTURE_');

    return NextResponse.json(
      {
        success: false,
        code: isValidationError ? 'VALIDATION_ERROR' : 'SUBMISSION_FAILED',
        error: redactInternal(err.message) || 'Failed to submit CA certificate.',
      },
      { status: isValidationError ? 400 : 500 }
    );
  }
}
