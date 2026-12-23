// =============================================================================
// Phase 90 (A5): Maker-checker borrower income verification API
// GET   /api/v1/admin/borrowers/[id]/income-verification -> status & review history
// POST  /api/v1/admin/borrowers/[id]/income-verification -> Maker submits income verification
// PATCH /api/v1/admin/borrowers/[id]/income-verification -> Checker approves/rejects (maker != checker)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';

export const dynamic = 'force-dynamic';

const VALID_METHODS = new Set(['DOCUMENT_VERIFIED', 'BANK_STATEMENT_VERIFIED']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_UNDERWRITING_QUEUE');
    const db = await PostgresConnectionManager.getClient();
    const borrowerId = String(params.id || '').trim();
    if (!/^\d+$/.test(borrowerId)) {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid borrower ID.' }, { status: 400 });
    }

    const viewerId = auth.authUserId || Number(auth.userId);
    const [bpRes, fpRes, reviewsRes] = await Promise.all([
      db.query<any>(
        `SELECT bp.declared_monthly_income_paise, bp.verified_monthly_income_paise
         FROM borrower_profiles bp WHERE bp.participant_id = $1;`,
        [borrowerId]
      ),
      db.query<any>(
        `SELECT id, net_monthly_income_paise, gross_monthly_income_paise, income_verification_status, version, updated_at
         FROM borrower_financial_profiles WHERE participant_id = $1 ORDER BY updated_at DESC LIMIT 1;`,
        [borrowerId]
      ),
      db.query<any>(
        `SELECT r.*,
                m.display_name AS maker_display_name,
                c.display_name AS checker_display_name
         FROM income_verification_reviews r
         LEFT JOIN auth_users m ON m.id = r.maker_auth_user_id
         LEFT JOIN auth_users c ON c.id = r.checker_auth_user_id
         WHERE r.participant_id = $1
         ORDER BY r.created_at DESC, r.id DESC;`,
        [borrowerId]
      ),
    ]);

    return NextResponse.json({
      success: true,
      income: {
        declaredMonthlyIncomePaise: bpRes.rows[0]?.declared_monthly_income_paise ? String(bpRes.rows[0].declared_monthly_income_paise) : null,
        verifiedMonthlyIncomePaise: bpRes.rows[0]?.verified_monthly_income_paise ? String(bpRes.rows[0].verified_monthly_income_paise) : null,
        financialProfileId: fpRes.rows[0]?.id || null,
        financialProfileNetMonthlyIncomePaise: fpRes.rows[0]?.net_monthly_income_paise ? String(fpRes.rows[0].net_monthly_income_paise) : null,
        incomeVerificationStatus: fpRes.rows[0]?.income_verification_status || 'UNVERIFIED',
      },
      reviews: reviewsRes.rows.map(({ maker_display_name, checker_display_name, ...r }: any) => ({
        ...r,
        verified_monthly_income_paise: String(r.verified_monthly_income_paise),
        maker_label: staffLabel(r.maker_auth_user_id, r.maker_role, viewerId, maker_display_name),
        maker_is_self: Number(r.maker_auth_user_id) === Number(viewerId),
        checker_label: r.checker_auth_user_id ? staffLabel(r.checker_auth_user_id, r.checker_role, viewerId, checker_display_name) : null,
      })),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'PERFORM_UNDERWRITING_REVIEW');
    const db = await PostgresConnectionManager.getClient();
    const borrowerId = String(params.id || '').trim();
    if (!/^\d+$/.test(borrowerId)) {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid borrower ID.' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const method = String(body.verificationMethod || '').trim().toUpperCase();
    const rawIncome = String(body.verifiedMonthlyIncomePaise ?? '').trim();
    const note = String(body.note || '').trim();
    const documentId = body.documentId ? String(body.documentId).trim() : null;

    if (!VALID_METHODS.has(method)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Choose DOCUMENT_VERIFIED or BANK_STATEMENT_VERIFIED.' },
        { status: 400 }
      );
    }
    if (!/^\d+$/.test(rawIncome) || BigInt(rawIncome) <= 0n) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Enter a positive verified monthly income in paise.' },
        { status: 400 }
      );
    }
    if (note.length < MIN_REVIEW_NOTE_LENGTH) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: `Add a review note (at least ${MIN_REVIEW_NOTE_LENGTH} characters).` },
        { status: 400 }
      );
    }

    const pCheck = await db.query<any>(
      `SELECT id FROM participants WHERE id = $1 AND participant_type = 'BORROWER';`,
      [borrowerId]
    );
    if (pCheck.rows.length === 0) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Borrower not found.' }, { status: 404 });
    }

    if (documentId) {
      if (!UUID_RE.test(documentId)) {
        return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid supporting document ID.' }, { status: 400 });
      }
      const dRes = await db.query<any>(
        `SELECT id, malware_scan_status FROM kyc_documents WHERE id = $1 AND participant_id = $2;`,
        [documentId, borrowerId]
      );
      if (dRes.rows.length === 0) {
        return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Supporting document not found for this borrower.' }, { status: 404 });
      }
      if (dRes.rows[0].malware_scan_status === 'INFECTED') {
        return NextResponse.json({ success: false, code: 'DOCUMENT_INFECTED', error: 'An infected document cannot be used to verify income.' }, { status: 400 });
      }
    }

    const pendingRes = await db.query<any>(
      `SELECT id FROM income_verification_reviews WHERE participant_id = $1 AND status = 'PENDING_CHECKER' LIMIT 1;`,
      [borrowerId]
    );
    if (pendingRes.rows.length > 0) {
      return NextResponse.json(
        { success: false, code: 'REVIEW_ALREADY_PENDING', error: 'An income verification review is already awaiting checker decision.' },
        { status: 409 }
      );
    }

    const fpRes = await db.query<any>(
      `SELECT id FROM borrower_financial_profiles WHERE participant_id = $1 ORDER BY updated_at DESC LIMIT 1;`,
      [borrowerId]
    );
    const financialProfileId = fpRes.rows[0]?.id || null;
    const makerId = auth.authUserId || Number(auth.userId);

    const ins = await db.query<any>(
      `INSERT INTO income_verification_reviews (
         participant_id, financial_profile_id, document_id,
         verification_method, verified_monthly_income_paise,
         maker_auth_user_id, maker_role, maker_note, status
       ) VALUES ($1, $2, $3, $4, $5::bigint, $6, $7, $8, 'PENDING_CHECKER')
       RETURNING *;`,
      [borrowerId, financialProfileId, documentId, method, rawIncome, makerId, auth.role, note]
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'INCOME_VERIFICATION_SUBMITTED',
      targetEntityType: 'BORROWER',
      targetEntityId: borrowerId,
      details: { reviewId: String(ins.rows[0].id), method, verifiedMonthlyIncomePaise: rawIncome, hasDocument: Boolean(documentId) },
      client: db,
    });

    return NextResponse.json({ success: true, review: { ...ins.rows[0], verified_monthly_income_paise: String(ins.rows[0].verified_monthly_income_paise) } }, { status: 201 });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'DECIDE_UNDERWRITING_CHECKER');
    const db = await PostgresConnectionManager.getClient();
    const borrowerId = String(params.id || '').trim();
    if (!/^\d+$/.test(borrowerId)) {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid borrower ID.' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const reviewId = String(body.reviewId || '').trim();
    const decision = String(body.decision || '').trim().toUpperCase();
    const note = String(body.note || '').trim();

    if (!/^\d+$/.test(reviewId)) {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'reviewId is required.' }, { status: 400 });
    }
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'decision must be APPROVE or REJECT.' }, { status: 400 });
    }
    if (note.length < MIN_REVIEW_NOTE_LENGTH) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: `Add a checker decision note (at least ${MIN_REVIEW_NOTE_LENGTH} characters).` },
        { status: 400 }
      );
    }

    const checkerId = auth.authUserId || Number(auth.userId);
    const revRes = await db.query<any>(
      `SELECT * FROM income_verification_reviews WHERE id = $1 AND participant_id = $2;`,
      [reviewId, borrowerId]
    );
    if (revRes.rows.length === 0) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Income verification review not found.' }, { status: 404 });
    }
    const review = revRes.rows[0];
    if (review.status !== 'PENDING_CHECKER') {
      return NextResponse.json({ success: false, code: 'INVALID_STATUS_TRANSITION', error: `Review is already ${review.status}.` }, { status: 409 });
    }
    if (Number(review.maker_auth_user_id) === Number(checkerId)) {
      return NextResponse.json(
        { success: false, code: 'SEGREGATION_OF_DUTIES', error: 'SEGREGATION_OF_DUTIES: The checker must be a different staff member than the maker.' },
        { status: 403 }
      );
    }

    const nextStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const updatedRes = await db.query<any>(
      `UPDATE income_verification_reviews
       SET status = $1,
           checker_auth_user_id = $2,
           checker_role = $3,
           checker_note = $4,
           decided_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5 AND status = 'PENDING_CHECKER'
       RETURNING *;`,
      [nextStatus, checkerId, auth.role, note, reviewId]
    );
    if (updatedRes.rows.length === 0) {
      return NextResponse.json({ success: false, code: 'CONFLICT', error: 'Review was already decided.' }, { status: 409 });
    }

    if (nextStatus === 'APPROVED') {
      const amount = String(review.verified_monthly_income_paise);
      await db.query(
        `UPDATE borrower_profiles SET verified_monthly_income_paise = $2::bigint WHERE participant_id = $1;`,
        [borrowerId, amount]
      );
      if (review.financial_profile_id) {
        await db.query(
          `UPDATE borrower_financial_profiles
           SET income_verification_status = $2,
               net_monthly_income_paise = $3::bigint,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [review.financial_profile_id, review.verification_method, amount]
        );
      } else {
        await db.query(
          `UPDATE borrower_financial_profiles
           SET income_verification_status = $2,
               net_monthly_income_paise = $3::bigint,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE participant_id = $1;`,
          [borrowerId, review.verification_method, amount]
        );
      }
      if (review.document_id) {
        await db.query(
          `UPDATE kyc_documents
           SET verification_status = 'VERIFIED',
               verified_by_user_id = $2,
               verified_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND participant_id = $3;`,
          [review.document_id, checkerId, borrowerId]
        );
      }
    }

    await recordAdminAuditEvent({
      auth,
      actionType: nextStatus === 'APPROVED' ? 'INCOME_VERIFICATION_APPROVED' : 'INCOME_VERIFICATION_REJECTED',
      targetEntityType: 'BORROWER',
      targetEntityId: borrowerId,
      details: { reviewId, method: review.verification_method, verifiedMonthlyIncomePaise: String(review.verified_monthly_income_paise) },
      client: db,
    });

    return NextResponse.json({
      success: true,
      review: { ...updatedRes.rows[0], verified_monthly_income_paise: String(updatedRes.rows[0].verified_monthly_income_paise) },
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
