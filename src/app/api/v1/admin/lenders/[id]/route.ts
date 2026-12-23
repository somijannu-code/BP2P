// =============================================================================
// Phase 21 Workstream E: Single Lender Inspection & Operational Notes API
// GET  /api/v1/admin/lenders/[id] -> Exposure via LenderExposureService, commitments, CA certs, bank, flags
// POST /api/v1/admin/lenders/[id] -> Append-only operational note
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { LenderExposureService } from '@/lib/lender-commitment/exposure-service';

export const dynamic = 'force-dynamic';

function serializeBigInt(obj: any): any {
  return JSON.parse(
    JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_LENDERS');
    const db = await PostgresConnectionManager.getClient();
    const lenderId = params.id;

    const lRes = await db.query<any>(
      `SELECT p.id, p.participant_type, p.email, p.mobile_number, p.status, p.registered_at,
              i.full_legal_name, i.pan_masked, i.aadhaar_masked,
              lp.declared_outside_p2p_exposure_paise, lp.has_valid_ca_net_worth_cert,
              lp.ca_cert_verification_status, lp.ca_udin, lp.ca_certified_net_worth_paise,
              lp.ca_cert_expiry_date, lp.nominee_name, lp.risk_tolerance_profile,
              u.id AS auth_user_id
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
       LEFT JOIN auth_users u ON u.participant_id = p.id AND u.role = 'LENDER'
       WHERE p.id = $1 AND p.participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER');`,
      [lenderId]
    );

    if (lRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'LENDER_NOT_FOUND', error: 'Lender record not found.' },
        { status: 404 }
      );
    }

    const row = lRes.rows[0];
    const authUserIdBigInt = row.auth_user_id ? BigInt(row.auth_user_id) : BigInt(lenderId);
    const exposure = await LenderExposureService.calculateLenderExposure(
      BigInt(lenderId),
      authUserIdBigInt,
      0n,
      undefined,
      db
    );

    const canViewDocs = AdminRbacService.hasPermission(auth, 'VIEW_BORROWER_DOCUMENTS');
    const [kycRes, bankRes, commitmentsRes, investmentsRes, repaymentsRes, caCasesRes, flagsRes, notesRes, docsRes] =
      await Promise.all([
        db.query<any>(
          `SELECT id, verification_type, provider_name, status, input_identifier_masked, is_simulated, created_at
           FROM verification_cases WHERE participant_id = $1 ORDER BY created_at DESC;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT id, account_number_masked, ifsc_code, bank_name, is_penny_drop_verified, created_at
           FROM bank_accounts WHERE participant_id = $1 ORDER BY created_at DESC;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT c.id, c.commitment_uuid, c.marketplace_listing_id, c.commitment_amount_paise, c.status, c.created_at, c.committed_at,
                  m.anonymized_borrower_code, m.risk_grade
           FROM lender_commitments c
           LEFT JOIN marketplace_listings m ON c.marketplace_listing_id = m.id
           WHERE c.lender_id = $1 ORDER BY c.created_at DESC LIMIT 50;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT lp.id, lp.agreement_id, lp.committed_amount_paise, lp.share_bps, lp.monthly_emi_share_paise,
                  a.agreement_number, a.status AS agreement_status
           FROM p2p_loan_agreement_lender_participations lp
           JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
           WHERE lp.lender_id = $1 ORDER BY lp.created_at DESC LIMIT 50;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT ra.id, ra.agreement_id, ra.principal_share_paise, ra.interest_share_paise, ra.total_attributed_paise, ra.attribution_status, ra.created_at
           FROM p2p_lender_repayment_attributions ra
           WHERE ra.lender_id = $1 ORDER BY ra.created_at DESC LIMIT 50;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT c.id, c.case_uuid, c.ca_membership_number, c.ca_udin, c.ca_certified_net_worth_paise, c.ca_cert_issue_date, c.ca_cert_expiry_date,
                  c.maker_user_id, c.checker_user_id, c.submitted_by_user_id, c.status, c.decision_reason, c.created_at,
                  mu.role AS maker_role, mu.display_name AS maker_display_name,
                  cu.role AS checker_role, cu.display_name AS checker_display_name,
                  su.role AS submitter_role, su.display_name AS submitter_display_name
           FROM ca_certification_verification_cases c
           LEFT JOIN auth_users mu ON mu.id = c.maker_user_id
           LEFT JOIN auth_users cu ON cu.id = c.checker_user_id
           LEFT JOIN auth_users su ON su.id = c.submitted_by_user_id
           WHERE c.lender_id = $1 ORDER BY c.created_at DESC;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT id, case_type, priority, status, summary, created_at
           FROM compliance_cases WHERE participant_id = $1 ORDER BY created_at DESC;`,
          [lenderId]
        ),
        db.query<any>(
          `SELECT n.id, n.author_auth_user_id, n.author_role, n.visibility, n.note_text, n.created_at,
                  au.display_name AS author_display_name
           FROM admin_operational_notes n
           LEFT JOIN auth_users au ON au.id = n.author_auth_user_id
           WHERE n.entity_type = 'LENDER' AND n.entity_id = $1 ORDER BY n.created_at DESC;`,
          [lenderId]
        ),
        canViewDocs
          ? db.query<any>(
              `SELECT id, document_type, file_name, mime_type, file_size_bytes, file_hash_sha256,
                      malware_scan_status, has_stored_file, verification_status, created_at
               FROM kyc_documents WHERE participant_id = $1 ORDER BY created_at DESC;`,
              [lenderId]
            )
          : Promise.resolve({ rows: [] }),
      ]);

    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_LENDER_RECORD_VIEWED',
      targetEntityType: 'LENDER',
      targetEntityId: String(lenderId),
      client: db,
    });

    const viewerId = auth.authUserId || Number(auth.userId);
    return NextResponse.json(
      serializeBigInt({
        success: true,
        lender: {
          participantId: String(row.id),
          participantType: row.participant_type,
          fullName: row.full_legal_name || `Lender #${row.id}`,
          email: row.email,
          panMasked: row.pan_masked || 'UNVERIFIED',
          aadhaarMasked: row.aadhaar_masked || 'XXXX-XXXX-****',
          status: row.status,
          riskToleranceProfile: row.risk_tolerance_profile || 'MODERATE',
          nomineeName: row.nominee_name || null,
          caCertVerificationStatus: row.ca_cert_verification_status || 'UNVERIFIED',
          registeredAt: row.registered_at,
        },
        exposure,
        kycHistory: kycRes.rows,
        bankAccounts: bankRes.rows,
        commitments: commitmentsRes.rows,
        activeInvestments: investmentsRes.rows,
        repaymentHistory: repaymentsRes.rows,
        caCertificationCases: caCasesRes.rows.map(
          ({ maker_role, maker_display_name, checker_role, checker_display_name, submitter_role, submitter_display_name, ...c }: any) => ({
            ...c,
            maker_label: staffLabel(c.maker_user_id, maker_role, viewerId, maker_display_name),
            checker_label: staffLabel(c.checker_user_id, checker_role, viewerId, checker_display_name),
            submitter_label: staffLabel(c.submitted_by_user_id, submitter_role, viewerId, submitter_display_name),
          })
        ),
        complianceFlags: flagsRes.rows,
        documents: docsRes.rows,
        documentsAccessRestricted: !canViewDocs,
        notes: notesRes.rows.map(({ author_display_name, ...n }: any) => ({
          ...n,
          author_label: staffLabel(n.author_auth_user_id, n.author_role, viewerId, author_display_name),
        })),
      })
    );
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await AdminRbacService.authorize(req, 'ADD_LENDER_NOTE');
    const db = await PostgresConnectionManager.getClient();
    const lenderId = params.id;

    const lRes = await db.query<any>(
      `SELECT id FROM participants WHERE id = $1 AND participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER');`,
      [lenderId]
    );
    if (lRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'LENDER_NOT_FOUND', error: 'Lender not found.' },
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
       VALUES ('LENDER', $1, $2, $3, $4)
       RETURNING id, author_auth_user_id, author_role, visibility, note_text, created_at;`,
      [lenderId, actorId, auth.role, noteText]
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_LENDER_NOTE_ADDED',
      targetEntityType: 'LENDER',
      targetEntityId: String(lenderId),
      details: { noteId: ins.rows[0].id },
      client: db,
    });

    return NextResponse.json({ success: true, note: ins.rows[0] }, { status: 201 });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
