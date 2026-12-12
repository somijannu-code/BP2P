// =============================================================================
// Operations Loan Formation Readiness Evaluations Collection API Route
// GET  /api/v1/operations/loan-formation/evaluations -> List evaluations
// POST /api/v1/operations/loan-formation/evaluations -> Trigger readiness evaluation
// Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { LoanFormationReadinessService } from '@/lib/loan-formation/readiness-service';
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

    if (!auth.isOperations && auth.role !== 'ADMIN' && !AdminRbacService.hasPermission(auth, 'VIEW_LOAN_OPERATIONS')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Operations role required.' },
        { status: 403 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const aggregationState = searchParams.get('aggregationState');
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '50', 10)));
    const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10));

    let query = `
      SELECT e.*, blr.reference_number, ml.anonymized_borrower_code,
             agr.id AS agreement_id, agr.agreement_number, agr.status AS agreement_status
      FROM loan_formation_readiness_evaluations e
      LEFT JOIN borrower_loan_requests blr ON blr.id = e.loan_request_id
      LEFT JOIN marketplace_listings ml ON ml.id = e.marketplace_listing_id
      LEFT JOIN LATERAL (
        SELECT a.id, a.agreement_number, a.status FROM p2p_loan_agreements a
        WHERE a.loan_request_id = e.loan_request_id ORDER BY a.created_at DESC LIMIT 1
      ) agr ON TRUE
      WHERE 1=1
    `;
    const params: any[] = [];
    let paramIdx = 1;

    if (status) {
      query += ` AND e.readiness_status = $${paramIdx++}`;
      params.push(status);
    }
    if (aggregationState) {
      query += ` AND e.aggregation_state = $${paramIdx++}`;
      params.push(aggregationState);
    }

    query += ` ORDER BY e.created_at DESC LIMIT $${paramIdx++} OFFSET $${paramIdx++};`;
    params.push(limit, offset);

    const res = await db.query(query, params);
    const evaluations = res.rows.map((row: any) => ({
      id: row.id.toString(),
      evaluationUuid: row.evaluation_uuid,
      loanRequestId: row.loan_request_id,
      referenceNumber: row.reference_number,
      marketplaceListingId: row.marketplace_listing_id ? row.marketplace_listing_id.toString() : null,
      borrowerId: row.borrower_id.toString(),
      requestedPrincipalPaise: row.requested_principal_paise.toString(),
      eligibleCommittedPaise: row.eligible_committed_paise.toString(),
      remainingPrincipalPaise: row.remaining_principal_paise.toString(),
      commitmentProgressBps: Number(row.commitment_progress_bps),
      eligibleLenderCount: Number(row.eligible_lender_count),
      eligibleCommitmentCount: Number(row.eligible_commitment_count),
      ineligibleCommitmentCount: Number(row.ineligible_commitment_count),
      aggregationState: row.aggregation_state,
      readinessStatus: row.readiness_status,
      isFormationReady: Boolean(row.is_formation_ready),
      snapshotHash: row.snapshot_hash,
      makerUserId: row.maker_user_id ? row.maker_user_id.toString() : null,
      makerRecommendation: row.maker_recommendation,
      checkerUserId: row.checker_user_id ? row.checker_user_id.toString() : null,
      checkerDecision: row.checker_decision,
      anonymizedBorrowerCode: row.anonymized_borrower_code || null,
      blockers: Array.isArray(row.blockers) ? row.blockers : typeof row.blockers === 'string' ? (() => { try { return JSON.parse(row.blockers); } catch { return []; } })() : [],
      agreementId: row.agreement_id ? row.agreement_id.toString() : null,
      agreementNumber: row.agreement_number || null,
      agreementStatus: row.agreement_status || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    return NextResponse.json({
      success: true,
      evaluations,
      count: evaluations.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'FETCH_ERROR', error: redactInternal(err.message) || 'Failed to list evaluations.' },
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

    if (!auth.isOperations && auth.role !== 'ADMIN' && !AdminRbacService.hasPermission(auth, 'MANAGE_LOAN_FORMATION_MAKER')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Operations role required.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { loanRequestId, marketplaceListingId } = body;

    if (!loanRequestId && !marketplaceListingId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Either loanRequestId or marketplaceListingId is required.' },
        { status: 400 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const evaluation = await LoanFormationReadinessService.evaluateLoanFormationReadiness(
      {
        loanRequestId,
        marketplaceListingId,
        actorUserId: BigInt(authUserId),
        actorRole: auth.role || 'OPERATIONS',
      },
      db
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Loan formation readiness evaluated successfully.',
        evaluation: serializeWithBigInt(evaluation),
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'EVALUATION_ERROR', error: redactInternal(err.message) || 'Evaluation failed.' },
      { status: 500 }
    );
  }
}
