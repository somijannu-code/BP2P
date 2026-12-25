// =============================================================================
// Phase 21 Workstream D: Single Borrower Inspection & Operational Notes API
// GET  /api/v1/admin/borrowers/[id] -> Masked PII, KYC history, apps, docs, grievances, audit read log
// POST /api/v1/admin/borrowers/[id] -> Append-only internal operational note
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { savedRisk } from '@/lib/compliance/customer-risk';
import { seesSanctionsCases } from '@/lib/compliance/maker-checker';
import { PostgresConnectionManager } from '@/db/client';
import { loadIncomeState } from '@/lib/income/income-state';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { complaintsOf, contactState, documentsOf, notesOf } from '@/lib/admin/customer-overview';
import { DashboardService } from '@/lib/servicing/dashboard-service';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

/** Amounts are bigint paise; JSON carries them as text. */
const plain = (data: unknown) => JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_BORROWERS');
    const db = await PostgresConnectionManager.getClient();
    const borrowerId = params.id;
    if (!/^\d{1,18}$/.test(borrowerId)) return NextResponse.json({ success: false, code: 'BORROWER_NOT_FOUND', error: 'No borrower has this number.' }, { status: 404 });

    const pRes = await db.query<any>(
      `SELECT p.id, p.participant_type, p.email, p.mobile_number, p.status, p.registered_at,
              i.full_legal_name, i.pan_masked, i.aadhaar_masked,
              bp.employment_type, bp.employer_name,
              bp.residential_status, bp.bureau_score, bp.calculated_foir_bps, bp.declared_outside_p2p_debt_paise
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id
       WHERE p.id = $1 AND p.participant_type = 'BORROWER';`,
      [borrowerId]
    );

    if (pRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'BORROWER_NOT_FOUND', error: 'Borrower record not found.' },
        { status: 404 }
      );
    }

    const row = pRes.rows[0];
    const income = await loadIncomeState(db, row.id);
    const canViewDocs = AdminRbacService.hasPermission(auth, 'VIEW_BORROWER_DOCUMENTS');

    const [onboardingRes, kycRes, requestsRes, loansRes, paymentsRes, repayments, documents, complaints, notes, contact] =
      await Promise.all([
        db.query<any>(
          `SELECT id, application_type, current_stage, status, kyc_risk_category, rejection_reason_code, created_at, updated_at
           FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY created_at DESC;`,
          [borrowerId]
        ),
        db.query<any>(
          `SELECT id, verification_type, provider_name, status, input_identifier_masked, is_simulated, created_at
           FROM verification_cases WHERE participant_id = $1 ORDER BY created_at DESC;`,
          [borrowerId]
        ),
        db.query<any>(
          `SELECT lr.id, lr.reference_number, lr.requested_amount_paise, lr.requested_tenure_months, lr.loan_purpose, lr.status, lr.created_at, ml.id AS listing_id, ml.status AS listing_status
           FROM borrower_loan_requests lr LEFT JOIN marketplace_listings ml ON ml.loan_request_id = lr.id
           WHERE lr.borrower_id = $1 ORDER BY lr.created_at DESC;`,
          [borrowerId]
        ),
        db.query<any>(
          `SELECT a.id, a.agreement_number, a.principal_amount_paise, a.interest_rate_bps, a.tenure_months, a.status, a.created_at,
                  sc.current_dpd, COALESCE(sc.dpd_bucket, 'NOT_DUE') AS dpd_bucket
           FROM p2p_loan_agreements a
           LEFT JOIN p2p_servicing_cases sc ON sc.agreement_id = a.id
           WHERE a.borrower_id = $1 ORDER BY a.created_at DESC;`,
          [borrowerId]
        ),
        db.query<any>(
          `SELECT e.id, e.amount_paise, e.payment_date, e.payment_reference, e.status, a.agreement_number, n.installment_number
           FROM p2p_simulated_payment_events e
           JOIN p2p_loan_agreements a ON a.id = e.agreement_id
           JOIN p2p_repayment_installments n ON n.id = e.installment_id
           WHERE e.borrower_id = $1 ORDER BY e.created_at DESC, e.id DESC LIMIT 10;`,
          [borrowerId]
        ),
        DashboardService.getBorrowerDashboard(BigInt(row.id), db),
        documentsOf(db, auth, borrowerId, canViewDocs),
        complaintsOf(db, auth, borrowerId),
        notesOf(db, auth, 'BORROWER', borrowerId),
        contactState(db, borrowerId),
      ]);
    const bySchedule = new Map(repayments.schedules.map((x: any) => [String(x.agreementId), x]));

    // Log access to sensitive borrower record
    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_BORROWER_RECORD_VIEWED',
      targetEntityType: 'BORROWER',
      targetEntityId: String(borrowerId),
      details: { documentMetadataIncluded: canViewDocs },
      client: db,
    });

    return NextResponse.json(plain({
      success: true,
      borrower: {
        participantId: String(row.id),
        fullName: row.full_legal_name || `Borrower #${row.id}`,
        nameChecked: Boolean(row.full_legal_name),
        email: row.email,
        mobileMasked: contact.mobileMasked || 'Not given',
        panMasked: row.pan_masked || 'UNVERIFIED',
        aadhaarMasked: row.aadhaar_masked || 'XXXX-XXXX-****',
        status: row.status,
        registeredAt: row.registered_at,
        profile: {
          employmentType: row.employment_type || null,
          employerName: row.employer_name || null,
          verifiedMonthlyIncomePaise: income?.verifiedPaise?.toString() ?? '0',
          declaredMonthlyIncomePaise: income?.declaredPaise?.toString() ?? null,
          residentialStatus: row.residential_status || null,
          bureauScore: row.bureau_score || null,
          foirBps: row.calculated_foir_bps || null,
          declaredOutsideP2pDebtPaise: row.declared_outside_p2p_debt_paise ? String(row.declared_outside_p2p_debt_paise) : '0',
        },
      },
      contact,
      onboardingHistory: onboardingRes.rows,
      kycRisk: await savedRisk(db, String(borrowerId), seesSanctionsCases(auth.role)),
      kycHistory: kycRes.rows,
      loanRequests: requestsRes.rows,
      // Repayment figures come from the servicing service the borrower's own dashboard uses.
      repayments: {
        outstandingPaise: repayments.totalOutstandingPaise, outstandingPrincipalPaise: repayments.totalOutstandingPrincipalPaise,
        overduePaise: repayments.totalOverduePaise, dpd: repayments.currentDpd,
        next: repayments.nextInstallment
          ? { agreementNumber: repayments.nextInstallment.agreementNumber, dueDate: indiaDate(repayments.nextInstallment.dueDate), amountPaise: repayments.nextInstallment.amountPaise }
          : null,
      },
      agreements: loansRes.rows.map((a: any) => {
        const sched: any = bySchedule.get(String(a.id));
        return { ...a, paid_total_paise: sched?.paidTotalPaise ?? null, outstanding_total_paise: sched?.outstandingTotalPaise ?? null, schedule_status: sched?.status ?? null };
      }),
      recentPayments: paymentsRes.rows.map((p: any) => ({ ...p, payment_date: indiaDate(p.payment_date) })),
      documents: documents.items,
      documentsAccessRestricted: documents.restricted,
      canOpenFiles: documents.canOpenFiles,
      complaints,
      grievances: complaints.items,
      notes,
    }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'ADD_BORROWER_NOTE');
    const db = await PostgresConnectionManager.getClient();
    const borrowerId = params.id;

    const pRes = await db.query<any>(
      `SELECT id FROM participants WHERE id = $1 AND participant_type = 'BORROWER';`,
      [borrowerId]
    );
    if (pRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'BORROWER_NOT_FOUND', error: 'Borrower not found.' },
        { status: 404 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const noteText = String(body.noteText || '').trim();
    if (!noteText || noteText.length > 2000) {
      return NextResponse.json(
        { success: false, code: 'INVALID_NOTE', error: 'noteText must be between 1 and 2000 characters.' },
        { status: 400 }
      );
    }

    const actorId = auth.authUserId || Number(auth.userId);
    const ins = await db.query<any>(
      `INSERT INTO admin_operational_notes (entity_type, entity_id, author_auth_user_id, author_role, note_text)
       VALUES ('BORROWER', $1, $2, $3, $4)
       RETURNING id, author_auth_user_id, author_role, visibility, note_text, created_at;`,
      [borrowerId, actorId, auth.role, noteText]
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_BORROWER_NOTE_ADDED',
      targetEntityType: 'BORROWER',
      targetEntityId: String(borrowerId),
      details: { noteId: ins.rows[0].id },
      client: db,
    });

    return NextResponse.json({ success: true, note: ins.rows[0] }, { status: 201 });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
