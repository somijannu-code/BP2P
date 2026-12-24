// =============================================================================
// Bankscart Borrower Loan Requests Collection API Route
// GET  /api/v1/loan-requests -> List loan requests (borrower isolated; operations filtered)
// POST /api/v1/loan-requests -> Create new draft loan request
// Phase 20: Borrower Loan Request & Application Lifecycle Foundation
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { parsePositivePaise } from '@/lib/financial/parse-paise';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';
import { parseEmiDay } from '@/lib/pricing/servicing-policy';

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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to list loan requests.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const filterStatus = searchParams.get('status') as any;
    const filterUserId = searchParams.get('userId');
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 50;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : 0;

    let targetUserId: number | undefined = authUserId;
    if (auth.isOperations || auth.role === 'ADMIN') {
      targetUserId = filterUserId ? parseInt(filterUserId, 10) : undefined;
    }

    const requests = await BorrowerLoanRequestService.listLoanRequests(
      {
        authUserId: targetUserId,
        status: filterStatus || undefined,
        limit,
        offset,
      },
      authUserId,
      auth.isOperations || auth.role === 'ADMIN'
    );

    return NextResponse.json({
      success: true,
      loanRequests: serializeWithBigInt(requests),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to list loan requests.') },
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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to create loan request.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));

    if (!body.requestedAmountPaise) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'requestedAmountPaise is required.' },
        { status: 400 }
      );
    }

    if (!body.requestedTenureMonths) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'requestedTenureMonths is required.' },
        { status: 400 }
      );
    }

    if (!body.loanPurpose || typeof body.loanPurpose !== 'string' || body.loanPurpose.trim().length === 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'loanPurpose is required.' },
        { status: 400 }
      );
    }

    const requestedAmountPaise = parsePositivePaise(body.requestedAmountPaise);
    if (requestedAmountPaise === null) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'requestedAmountPaise must be a positive whole integer.' },
        { status: 400 }
      );
    }
    const requestedTenureMonths = parseInt(body.requestedTenureMonths, 10);
    const preferredEmiDay = parseEmiDay(body.preferredEmiDay);

    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose: body.loanPurpose.trim(),
      loanDescription: body.loanDescription,
      supportingDocuments: body.supportingDocuments,
      preferredEmiDay: preferredEmiDay ?? null,
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Draft loan request created successfully.',
        loanRequest: serializeWithBigInt(draft),
      },
      { status: 201 }
    );
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const msg = err.message || 'Failed to create loan request';
    const isClientError =
      msg.includes('Statutory Limit Breach') ||
      msg.includes('greater than zero') ||
      msg.includes('loan purpose') ||
      msg.includes('INVALID_EMI_DAY') ||
      msg.includes('Preferred EMI day');
    return NextResponse.json(
      { success: false, code: isClientError ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: isClientError ? 400 : 500 }
    );
  }
}
