// =============================================================================
// P2P Loan Agreements API Route: List & Create Draft
// GET /api/v1/agreements
// POST /api/v1/agreements
// Phase 25: Model A Manual Marketplace & Explicit Agreement Lifecycle
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LoanAgreementService } from '@/lib/agreements/agreement-service';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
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

    const db = await PostgresConnectionManager.getClient();

    // Determine participant ID
    const userRes = await db.query(
      `SELECT participant_id, role FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    const participantId = userRes.rows[0]?.participant_id;

    let agreements: any[] = [];

    if (auth.isOperations || auth.isCompliance || auth.role === 'ADMIN') {
      const res = await db.query(
        `SELECT a.*, r.requested_amount_paise, r.requested_tenure_months, r.loan_purpose
         FROM p2p_loan_agreements a
         JOIN borrower_loan_requests r ON a.loan_request_id = r.id
         ORDER BY a.created_at DESC LIMIT 50;`
      );
      agreements = res.rows;
    } else if (auth.isBorrower && participantId) {
      const res = await db.query(
        `SELECT a.*, r.requested_amount_paise, r.requested_tenure_months, r.loan_purpose
         FROM p2p_loan_agreements a
         JOIN borrower_loan_requests r ON a.loan_request_id = r.id
         WHERE a.borrower_id = $1
         ORDER BY a.created_at DESC;`,
        [participantId.toString()]
      );
      agreements = res.rows;
    } else if (auth.isLender && participantId) {
      const res = await db.query(
        `SELECT DISTINCT a.*, r.requested_amount_paise, r.requested_tenure_months, r.loan_purpose,
                EXISTS (SELECT 1 FROM p2p_loan_agreement_acceptances acc
                         WHERE acc.agreement_id = a.id AND acc.participant_id = $1
                           AND acc.acceptance_status = 'ACCEPTED'
                           AND acc.agreement_version_id IN (SELECT v.id FROM p2p_loan_agreement_versions v
                                                             WHERE v.agreement_id = a.id AND v.version_number = a.current_version_number)) AS my_accepted,
                EXISTS (SELECT 1 FROM p2p_loan_closures c
                         WHERE c.agreement_id = a.id AND c.status = 'CLOSED') AS is_closed
         FROM p2p_loan_agreements a
         JOIN borrower_loan_requests r ON a.loan_request_id = r.id
         JOIN p2p_loan_agreement_lender_participations p ON a.id = p.agreement_id
         WHERE p.lender_id = $1
         ORDER BY a.created_at DESC;`,
        [participantId.toString()]
      );
      agreements = res.rows;
    }

    return NextResponse.json({
      success: true,
      count: agreements.length,
      agreements: serializeWithBigInt(agreements),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'LIST_AGREEMENTS_FAILED', error: redactInternal(err.message) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && !auth.role.includes('OPERATIONS') && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_MAKER_REQUIRED', error: 'Only Operations Maker or Admin can draft loan agreements.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { readinessEvaluationId } = body;

    if (!readinessEvaluationId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_PAYLOAD', error: 'readinessEvaluationId is required.' },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const result = await LoanAgreementService.createAgreementDraft(
      BigInt(readinessEvaluationId),
      BigInt(authUserId),
      auth.role,
      db
    );

    return NextResponse.json({
      success: true,
      agreement: serializeWithBigInt(result.agreement),
      version: serializeWithBigInt(result.version),
    });
  } catch (err: any) {
    const status = err.message.includes('NOT_FOUND') ? 404 : err.message.includes('CAP_EXCEEDED') || err.message.includes('EXISTS') ? 409 : 400;
    return NextResponse.json(
      { success: false, code: 'CREATE_DRAFT_FAILED', error: redactInternal(err.message) },
      { status }
    );
  }
}
