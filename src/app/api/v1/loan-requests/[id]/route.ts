// =============================================================================
// Bankscart Loan Request Item API Route
// GET   /api/v1/loan-requests/[id] -> Fetch loan request details (with IDOR & Redaction)
// PATCH /api/v1/loan-requests/[id] -> Update draft loan request terms
// Phase 20: Borrower Loan Request & Application Lifecycle Foundation
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { parsePositivePaise } from '@/lib/financial/parse-paise';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';
import { parseEmiDay } from '@/lib/pricing/servicing-policy';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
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

    const isOps = auth.isOperations || auth.role === 'ADMIN';
    const loanRequest = await BorrowerLoanRequestService.getLoanRequestById(
      params.id,
      authUserId,
      isOps
    );

    if (!loanRequest) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'Loan request not found.' },
        { status: 404 }
      );
    }

    // The request's own status stays APPROVED_FOR_NEXT_STAGE once listed; the listing tells the
    // borrower whether lenders can actually see it and how far funding has got.
    const db = await PostgresConnectionManager.getClient();
    const listingRes = await db.query(
      `SELECT id, status, target_principal_paise, funded_principal_paise, interest_rate_bps, published_at, fully_funded_at, expires_at FROM marketplace_listings WHERE loan_request_id = $1 LIMIT 1;`,
      [params.id]
    );
    const l = listingRes.rows[0];
    const listing = l
      ? {
          id: String(l.id),
          status: String(l.status),
          targetPaise: String(l.target_principal_paise),
          fundedPaise: String(l.funded_principal_paise || 0),
          interestRateBps: l.interest_rate_bps === null || l.interest_rate_bps === undefined ? undefined : Number(l.interest_rate_bps),
        }
      : null;

    // Where the loan is after funding: the latest live agreement, when everyone signed it and when the money was paid out.
    // Read from the agreement, acceptance and disbursement records, so the borrower's timeline shows real dates only.
    const agreementRow = (await db.query(
      `SELECT a.id, a.status,
              (SELECT MAX(x.accepted_at) FROM p2p_loan_agreement_acceptances x WHERE x.agreement_id = a.id) AS last_accepted_at,
              (SELECT d.settled_at FROM p2p_disbursements d WHERE d.agreement_id = a.id AND d.status = 'SETTLED' ORDER BY d.id DESC LIMIT 1) AS paid_out_at
         FROM p2p_loan_agreements a
        WHERE a.loan_request_id = $1 AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
        ORDER BY a.id DESC LIMIT 1;`,
      [params.id]
    ).catch(() => ({ rows: [] as any[] }))).rows[0];
    const signedStatuses = ['ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY', 'DISBURSED'];
    const iso = (v: any) => (v ? new Date(v).toISOString() : null);
    const lr: any = loanRequest;
    const journey = {
      submittedAt: iso(lr.submittedAt ?? lr.submitted_at),
      // The checker's decision ends the review step.
      reviewedAt: iso(lr.checkerDecidedAt ?? lr.checker_decided_at),
      listedAt: iso(l?.published_at),
      // While lenders can still commit, the date the listing closes if it isn't fully funded.
      fundingClosesAt: l && ['ACTIVE', 'FUNDING_IN_PROGRESS', 'PAUSED'].includes(String(l.status)) ? iso(l.expires_at) : null,
      fullyFundedAt: iso(l?.fully_funded_at),
      fundedPercent: l && BigInt(l.target_principal_paise || 0) > 0n
        ? Number((BigInt(l.funded_principal_paise || 0) * 100n) / BigInt(l.target_principal_paise))
        : null,
      agreementId: agreementRow ? String(agreementRow.id) : null,
      agreementStatus: agreementRow ? String(agreementRow.status) : null,
      agreementSignedAt: agreementRow && signedStatuses.includes(String(agreementRow.status)) ? iso(agreementRow.last_accepted_at) : null,
      paidOutAt: iso(agreementRow?.paid_out_at),
    };

    return NextResponse.json({
      success: true,
      loanRequest: serializeWithBigInt(loanRequest),
      listing,
      journey,
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to fetch loan request';
    const isIdor = msg.includes('FORBIDDEN_IDOR');
    return NextResponse.json(
      { success: false, code: isIdor ? 'FORBIDDEN_IDOR' : 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: isIdor ? 403 : 500 }
    );
  }
}

export async function PATCH(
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

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    let requestedAmountPaise: bigint | undefined;
    if (body.requestedAmountPaise !== undefined && body.requestedAmountPaise !== null && body.requestedAmountPaise !== '') {
      const parsed = parsePositivePaise(body.requestedAmountPaise);
      if (parsed === null) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: 'requestedAmountPaise must be a positive whole integer.' },
          { status: 400 }
        );
      }
      requestedAmountPaise = parsed;
    }
    const requestedTenureMonths = body.requestedTenureMonths
      ? parseInt(body.requestedTenureMonths, 10)
      : undefined;
    const preferredEmiDay = parseEmiDay(body.preferredEmiDay);

    const updated = await BorrowerLoanRequestService.updateDraft({
      loanRequestId: params.id,
      authUserId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose: body.loanPurpose,
      loanDescription: body.loanDescription,
      supportingDocuments: body.supportingDocuments,
      preferredEmiDay,
    });

    return NextResponse.json({
      success: true,
      message: 'Loan request draft updated successfully.',
      loanRequest: serializeWithBigInt(updated),
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to update draft';
    const isClient =
      msg.includes('Statutory') ||
      msg.includes('Cannot modify') ||
      msg.includes('violates') ||
      msg.includes('INVALID_EMI_DAY') ||
      msg.includes('Preferred EMI day');
    const isIdor = msg.includes('FORBIDDEN_IDOR') || msg.includes('Unauthorized');
    return NextResponse.json(
      {
        success: false,
        code: isIdor ? 'FORBIDDEN_IDOR' : isClient ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      { status: isIdor ? 403 : isClient ? 400 : 500 }
    );
  }
}
