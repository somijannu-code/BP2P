// =============================================================================
// P2P Loan Agreement Detail API Route
// GET /api/v1/agreements/[id]
// Phase 25: Strict BOLA/IDOR Protected Loan Agreement Retrieval
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { loanAgreementPdf } from '@/lib/documents/pdf/customer-documents';
import { pdfResponseHeaders } from '@/lib/documents/pdf/render';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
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

    // Query agreement
    const agreementRes = await db.query(
      `SELECT a.*, r.requested_amount_paise, r.requested_tenure_months, r.loan_purpose
       FROM p2p_loan_agreements a
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE a.id = $1;`,
      [params.id]
    );

    if (agreementRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: `Agreement ${params.id} not found.` },
        { status: 404 }
      );
    }
    const agreement = agreementRes.rows[0];

    // Query user participant
    const userRes = await db.query(
      `SELECT participant_id, role FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    const callerParticipantId = userRes.rows[0]?.participant_id?.toString();

    const isOps = auth.isOperations || auth.isCompliance || auth.role === 'ADMIN';

    // Query participations
    const partsRes = await db.query(
      `SELECT p.*
       FROM p2p_loan_agreement_lender_participations p
       JOIN p2p_loan_agreement_versions v ON p.agreement_version_id = v.id
       WHERE p.agreement_id = $1 AND v.version_number = $2
       ORDER BY p.id ASC;`,
      [params.id, agreement.current_version_number]
    );
    const participations = partsRes.rows;

    // IDOR / BOLA authorization check
    if (!isOps) {
      const isBorrowerOwner = callerParticipantId && agreement.borrower_id.toString() === callerParticipantId;
      const isLenderParticipant =
        callerParticipantId &&
        participations.some((p) => p.lender_id.toString() === callerParticipantId);

      if (!isBorrowerOwner && !isLenderParticipant) {
        return NextResponse.json(
          {
            success: false,
            code: 'FORBIDDEN_IDOR',
            error: 'You do not have authorization to view this agreement.',
          },
          { status: 403 }
        );
      }
    }

    // Query active version
    const versionRes = await db.query(
      `SELECT * FROM p2p_loan_agreement_versions
       WHERE agreement_id = $1 AND version_number = $2;`,
      [params.id, agreement.current_version_number]
    );
    const activeVersion = versionRes.rows[0] || null;

    // Query all versions for history
    const allVersionsRes = await db.query(
      `SELECT id, version_number, content_hash, status, invalidation_reason, created_at
       FROM p2p_loan_agreement_versions
       WHERE agreement_id = $1
       ORDER BY version_number DESC;`,
      [params.id]
    );

    // Query acceptances
    const acceptancesRes = await db.query(
      `SELECT id, version_number, participant_id, participant_role, acceptance_status,
              content_hash, acceptance_method, accepted_at
       FROM p2p_loan_agreement_acceptances
       WHERE agreement_id = $1
       ORDER BY accepted_at DESC;`,
      [params.id]
    );

    // Redact other lenders' private info if lender viewing
    let sanitizedParticipations = participations;
    let sanitizedActiveVersion = activeVersion;
    let sanitizedAcceptances = acceptancesRes.rows;

    if (!isOps && !auth.isBorrower) {
      // Lender viewing: only see own commitment details fully, others masked
      sanitizedParticipations = participations.map((p) => {
        if (p.lender_id.toString() === callerParticipantId) {
          return p;
        }
        return {
          id: p.id,
          agreement_id: p.agreement_id,
          share_bps: p.share_bps,
          committed_amount_paise: p.committed_amount_paise,
          lender_id: 'MASKED_COUNTERPARTY',
        };
      });

      if (activeVersion && activeVersion.agreement_terms) {
        const terms = JSON.parse(JSON.stringify(activeVersion.agreement_terms));
        if (Array.isArray(terms.lenderParticipations)) {
          terms.lenderParticipations = terms.lenderParticipations.map((lp: any) => {
            if (lp.lenderId?.toString() === callerParticipantId) {
              return lp;
            }
            return {
              ...lp,
              lenderId: 'MASKED_COUNTERPARTY',
              commitmentId: 'MASKED_COMMITMENT',
            };
          });
        }
        sanitizedActiveVersion = {
          ...activeVersion,
          agreement_terms: terms,
        };
      }

      sanitizedAcceptances = acceptancesRes.rows.map((a: any) => {
        if (a.participant_role === 'LENDER' && a.participant_id?.toString() !== callerParticipantId) {
          return {
            ...a,
            participant_id: 'MASKED_COUNTERPARTY',
          };
        }
        return a;
      });
    }

    if (req.nextUrl.searchParams.get('format') === 'pdf') {
      // Same access checks as above; same (sanitised) published text as the JSON view.
      if (!sanitizedActiveVersion?.rendered_agreement_text) {
        return NextResponse.json({ success: false, code: 'AGREEMENT_NOT_PUBLISHED', error: 'This agreement has no published text yet.' }, { status: 409 });
      }
      const pdf = await loanAgreementPdf(agreement, sanitizedActiveVersion);
      return new NextResponse(new Uint8Array(pdf), { status: 200, headers: pdfResponseHeaders(`agreement-${String(agreement.agreement_number)}-v${sanitizedActiveVersion.version_number}.pdf`) });
    }
    return NextResponse.json({
      success: true,
      agreement: serializeWithBigInt(agreement),
      activeVersion: serializeWithBigInt(sanitizedActiveVersion),
      versionHistory: serializeWithBigInt(allVersionsRes.rows),
      participations: serializeWithBigInt(sanitizedParticipations),
      acceptances: serializeWithBigInt(sanitizedAcceptances),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'GET_AGREEMENT_FAILED', error: redactInternal(err.message) },
      { status: 500 }
    );
  }
}
