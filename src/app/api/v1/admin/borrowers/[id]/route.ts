// =============================================================================
// Phase 21 Workstream D: Single Borrower Inspection & Operational Notes API
// GET  /api/v1/admin/borrowers/[id] -> Masked PII, KYC history, apps, docs, grievances, audit read log
// POST /api/v1/admin/borrowers/[id] -> Append-only internal operational note
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_BORROWERS');
    const db = await PostgresConnectionManager.getClient();
    const borrowerId = params.id;

    const pRes = await db.query<any>(
      `SELECT p.id, p.participant_type, p.email, p.mobile_number, p.status, p.registered_at,
              i.full_legal_name, i.pan_masked, i.aadhaar_masked,
              bp.employment_type, bp.employer_name, bp.verified_monthly_income_paise, bp.declared_monthly_income_paise,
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
    const canViewDocs = AdminRbacService.hasPermission(auth, 'VIEW_BORROWER_DOCUMENTS');

    const [onboardingRes, kycRes, requestsRes, loansRes, docsRes, grievancesRes, notesRes] =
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
          `SELECT id, reference_number, requested_amount_paise, requested_tenure_months, loan_purpose, status, created_at
           FROM borrower_loan_requests WHERE borrower_id = $1 ORDER BY created_at DESC;`,
          [borrowerId]
        ),
        db.query<any>(
          `SELECT a.id, a.agreement_number, a.principal_amount_paise, a.interest_rate_bps, a.tenure_months, a.status,
                  sc.current_dpd, COALESCE(sc.dpd_bucket, 'NOT_DUE') AS dpd_bucket
           FROM p2p_loan_agreements a
           LEFT JOIN p2p_servicing_cases sc ON sc.agreement_id = a.id
           WHERE a.borrower_id = $1 ORDER BY a.created_at DESC;`,
          [borrowerId]
        ),
        canViewDocs
          ? db.query<any>(
              `SELECT id, document_type, file_name, mime_type, file_size_bytes, file_hash_sha256,
                      malware_scan_status, has_stored_file, verification_status, created_at
               FROM kyc_documents WHERE participant_id = $1 ORDER BY created_at DESC;`,
              [borrowerId]
            )
          : Promise.resolve({ rows: [] }),
        db.query<any>(
          `SELECT id, ticket_number, category, subject, status, priority, created_at
           FROM grievance_tickets WHERE participant_id = $1 ORDER BY created_at DESC;`,
          [borrowerId]
        ),
        db.query<any>(
          `SELECT n.id, n.author_auth_user_id, n.author_role, n.visibility, n.note_text, n.created_at,
                  au.display_name AS author_display_name
           FROM admin_operational_notes n
           LEFT JOIN auth_users au ON au.id = n.author_auth_user_id
           WHERE n.entity_type = 'BORROWER' AND n.entity_id = $1
           ORDER BY n.created_at DESC;`,
          [borrowerId]
        ),
      ]);

    // Log access to sensitive borrower record
    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_BORROWER_RECORD_VIEWED',
      targetEntityType: 'BORROWER',
      targetEntityId: String(borrowerId),
      details: { documentMetadataIncluded: canViewDocs },
      client: db,
    });

    const viewerId = auth.authUserId || Number(auth.userId);
    const maskMobile = (m?: string | null) =>
      m && m.length >= 4 ? `XXXXXX${m.slice(-4)}` : 'XXXXXX****';

    return NextResponse.json({
      success: true,
      borrower: {
        participantId: String(row.id),
        fullName: row.full_legal_name || `Borrower #${row.id}`,
        email: row.email,
        mobileMasked: maskMobile(row.mobile_number),
        panMasked: row.pan_masked || 'UNVERIFIED',
        aadhaarMasked: row.aadhaar_masked || 'XXXX-XXXX-****',
        status: row.status,
        registeredAt: row.registered_at,
        profile: {
          employmentType: row.employment_type || null,
          employerName: row.employer_name || null,
          verifiedMonthlyIncomePaise: row.verified_monthly_income_paise ? String(row.verified_monthly_income_paise) : '0',
          declaredMonthlyIncomePaise: row.declared_monthly_income_paise ? String(row.declared_monthly_income_paise) : null,
          residentialStatus: row.residential_status || null,
          bureauScore: row.bureau_score || null,
          foirBps: row.calculated_foir_bps || null,
          declaredOutsideP2pDebtPaise: row.declared_outside_p2p_debt_paise ? String(row.declared_outside_p2p_debt_paise) : '0',
        },
      },
      onboardingHistory: onboardingRes.rows,
      kycHistory: kycRes.rows,
      loanRequests: requestsRes.rows,
      agreements: loansRes.rows,
      documents: docsRes.rows,
      documentsAccessRestricted: !canViewDocs,
      grievances: grievancesRes.rows,
      notes: notesRes.rows.map(({ author_display_name, ...n }: any) => ({
        ...n,
        author_label: staffLabel(n.author_auth_user_id, n.author_role, viewerId, author_display_name),
      })),
    });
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
