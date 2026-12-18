// =============================================================================
// Bankscart Loan Request Item API Route
// GET   /api/v1/loan-requests/[id] -> Fetch loan request details (with IDOR & Redaction)
// PATCH /api/v1/loan-requests/[id] -> Update draft loan request terms
// Phase 20: Borrower Loan Request & Application Lifecycle Foundation
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';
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
      `SELECT status, target_principal_paise, funded_principal_paise, interest_rate_bps FROM marketplace_listings WHERE loan_request_id = $1 LIMIT 1;`,
      [params.id]
    );
    const l = listingRes.rows[0];
    const listing = l
      ? {
          status: String(l.status),
          targetPaise: String(l.target_principal_paise),
          fundedPaise: String(l.funded_principal_paise || 0),
          interestRateBps: l.interest_rate_bps === null || l.interest_rate_bps === undefined ? undefined : Number(l.interest_rate_bps),
        }
      : null;

    return NextResponse.json({
      success: true,
      loanRequest: serializeWithBigInt(loanRequest),
      listing,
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
    const requestedAmountPaise = body.requestedAmountPaise
      ? BigInt(Math.round(Number(body.requestedAmountPaise)))
      : undefined;
    const requestedTenureMonths = body.requestedTenureMonths
      ? parseInt(body.requestedTenureMonths, 10)
      : undefined;

    const updated = await BorrowerLoanRequestService.updateDraft({
      loanRequestId: params.id,
      authUserId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose: body.loanPurpose,
      loanDescription: body.loanDescription,
      supportingDocuments: body.supportingDocuments,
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
      msg.includes('violates');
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
