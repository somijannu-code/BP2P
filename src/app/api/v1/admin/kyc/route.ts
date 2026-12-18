// =============================================================================
// Phase 21 Workstream F: KYC Operations Centre Admin API
// GET  /api/v1/admin/kyc -> Paginated KYC verification cases queue (simulated vs manual clearly marked)
// POST /api/v1/admin/kyc -> Controlled Assign / Maker Recommend / Checker Decide via VerificationService
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { SecurityCrypto } from '@/lib/security/crypto';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { kycPilotState } from '@/lib/infra/provider-status';
import { identityDocChecksForStaff } from '@/lib/kyc/identity/digilocker-selfie-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_KYC_QUEUE');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const status = sp.get('status')?.trim();
    const verificationType = sp.get('verificationType')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (status) {
      params.push(status);
      conditions.push(`vc.status = $${params.length}`);
    }
    if (verificationType) {
      params.push(verificationType);
      conditions.push(`vc.verification_type = $${params.length}`);
    }
    const whereClause = conditions.join(' AND ');

    const [countRes, casesRes] = await Promise.all([
      db.query<any>(`SELECT COUNT(*)::int AS total FROM verification_cases vc WHERE ${whereClause};`, params),
      db.query<any>(
        `SELECT vc.id, vc.participant_id, vc.auth_user_id, vc.verification_type, vc.provider_name,
                vc.status, vc.review_status, vc.input_identifier_masked, vc.is_simulated,
                COALESCE(maker_evt.actor_user_id, vc.reviewer_user_id) AS maker_user_id,
                maker_evt.reason AS maker_notes,
                checker_evt.actor_user_id AS checker_user_id,
                COALESCE(checker_evt.reason, vc.reviewer_notes) AS checker_notes,
                COALESCE(vc.reviewer_decision, vc.error_message) AS decision_reason,
                vc.created_at, vc.updated_at,
                p.participant_type, p.email, coa.status AS onboarding_status, coa.kyc_risk_category
         FROM verification_cases vc
         JOIN participants p ON p.id = vc.participant_id
         LEFT JOIN customer_onboarding_applications coa ON coa.participant_id = vc.participant_id
         LEFT JOIN LATERAL (
           SELECT vre.actor_user_id, vre.reason
           FROM verification_review_events vre
           WHERE vre.case_id = vc.id AND vre.action_type = 'MAKER_RECOMMENDED'
           ORDER BY vre.created_at DESC
           LIMIT 1
         ) maker_evt ON TRUE
         LEFT JOIN LATERAL (
           SELECT vre.actor_user_id, vre.reason
           FROM verification_review_events vre
           WHERE vre.case_id = vc.id AND vre.action_type IN ('CHECKER_APPROVED', 'CHECKER_REJECTED')
           ORDER BY vre.created_at DESC
           LIMIT 1
         ) checker_evt ON TRUE
         WHERE ${whereClause}
         ORDER BY CASE WHEN vc.status IN ('MANUAL_REVIEW', 'FAILED', 'PENDING') THEN 1 ELSE 2 END, vc.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
        [...params, limit, offset]
      ),
    ]);

    return NextResponse.json({
      success: true,
      providerNotice: (() => {
        const k = kycPilotState();
        return k.live
          ? `PAN (PAN Basic) and bank account checks run live through Deepvue${k.testersOnly ? ' for internal testers' : ''}. Aadhaar via DigiLocker and selfie liveness / face match run live when the app has an https address; their results show on each case. CKYC is not connected, so those cases come here for review.`
          : 'Identity checks run on the sandbox simulator (live Deepvue checks are switched off). Simulated cases are marked below.';
      })(),
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      // Phase 72: which DigiLocker / selfie checks ran for each customer (no images, no full Aadhaar).
      cases: await Promise.all(
        casesRes.rows.map(async (r: any) => ({
          ...r,
          verificationMode: r.is_simulated ? 'SIMULATED_SANDBOX_PROVIDER' : 'MANUAL_OPERATIONS_REVIEW',
          identityDocChecks: r.participant_id ? await identityDocChecksForStaff(Number(r.participant_id)) : null,
        }))
      ),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

// Phase 66: a maker recommendation or checker decision must carry the reviewer's own reason
// (no pre-written or server-invented notes in the audit trail).
const MIN_REVIEW_NOTE = 10;
function missingReviewNote(notes: string) {
  return notes.length < MIN_REVIEW_NOTE
    ? NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: `VALIDATION_ERROR: Write the reason for your decision in your own words (at least ${MIN_REVIEW_NOTE} characters).` },
        { status: 400 }
      )
    : null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);

    const action = String(body.action || '').toUpperCase();
    const caseId = String(body.caseId || '').trim();
    const notes = String(body.notes || '').trim();

    if (!caseId) {
      return NextResponse.json({ success: false, error: 'INVALID_INPUT: caseId is required.' }, { status: 400 });
    }

    if (action === 'ASSIGN') {
      const auth = await AdminRbacService.authorize(req, 'ASSIGN_KYC_CASE');
      const db = await PostgresConnectionManager.getClient();
      const actorId = auth.authUserId || Number(auth.userId);
      const upd = await db.query<any>(
        `UPDATE verification_cases
         SET status = CASE WHEN status IN ('PENDING', 'FAILED') THEN 'MANUAL_REVIEW' ELSE status END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *;`,
        [caseId]
      );
      if (upd.rows.length === 0) {
        return NextResponse.json({ success: false, error: 'NOT_FOUND: Verification case not found.' }, { status: 404 });
      }
      await recordAdminAuditEvent({
        auth,
        actionType: 'KYC_CASE_ASSIGNED',
        targetEntityType: 'VERIFICATION_CASE',
        targetEntityId: caseId,
        details: { assignedOfficerId: actorId },
        client: db,
      });
      return NextResponse.json({ success: true, case: upd.rows[0] });
    }

    if (action === 'MAKER_RECOMMEND') {
      const auth = await AdminRbacService.authorize(req, 'RECOMMEND_KYC_CASE');
      const actorId = auth.authUserId || Number(auth.userId);
      const recommendation = String(body.recommendation || '').toUpperCase();
      if (!['APPROVE', 'REJECT', 'ESCALATE'].includes(recommendation)) {
        return NextResponse.json(
          { success: false, error: 'INVALID_INPUT: recommendation must be APPROVE, REJECT, or ESCALATE.' },
          { status: 400 }
        );
      }
      const makerNoteError = missingReviewNote(notes);
      if (makerNoteError) return makerNoteError;
      const res = await VerificationService.submitMakerReview({
        caseId,
        makerUserId: actorId,
        recommendation: recommendation as 'APPROVE' | 'REJECT' | 'ESCALATE',
        notes,
      });
      await recordAdminAuditEvent({
        auth,
        actionType: 'KYC_MAKER_RECOMMENDATION',
        targetEntityType: 'VERIFICATION_CASE',
        targetEntityId: caseId,
        details: { recommendation },
      });
      return NextResponse.json({ success: true, case: res.case });
    }

    if (action === 'CHECKER_DECIDE') {
      const auth = await AdminRbacService.authorize(req, 'DECIDE_KYC_CASE');
      const actorId = auth.authUserId || Number(auth.userId);
      const decision = String(body.decision || '').toUpperCase();
      if (!['APPROVED', 'REJECTED'].includes(decision)) {
        return NextResponse.json(
          { success: false, error: 'INVALID_INPUT: decision must be APPROVED or REJECTED.' },
          { status: 400 }
        );
      }
      const checkerNoteError = missingReviewNote(notes);
      if (checkerNoteError) return checkerNoteError;
      const res = await VerificationService.submitCheckerDecision({
        caseId,
        checkerUserId: actorId,
        decision: decision as 'APPROVED' | 'REJECTED',
        notes,
      });
      await recordAdminAuditEvent({
        auth,
        actionType: 'KYC_CHECKER_DECISION',
        targetEntityType: 'VERIFICATION_CASE',
        targetEntityId: caseId,
        details: { decision },
      });
      return NextResponse.json({ success: true, case: res.case });
    }

    return NextResponse.json(
      { success: false, error: 'INVALID_ACTION: Must be ASSIGN, MAKER_RECOMMEND, or CHECKER_DECIDE.' },
      { status: 400 }
    );
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
