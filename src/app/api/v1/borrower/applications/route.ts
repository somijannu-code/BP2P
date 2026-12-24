import { pausedResponse } from '@/lib/compliance/account-block-http';
import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { BorrowerApplicationService } from '@/lib/borrower/application';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireRole(auth, ['BORROWER']);

    const body = await req.json();

    // Prevent BOLA/IDOR: Borrowers cannot create drafts on behalf of another participant
    const suppliedBorrowerId = body.borrowerId ?? body.borrowerProfileId;
    if (
      !auth.isOperations &&
      suppliedBorrowerId !== undefined &&
      suppliedBorrowerId !== null &&
      String(suppliedBorrowerId) !== String(auth.userId)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `BOLA_IDOR_VIOLATION: Borrower '${auth.userId}' cannot create drafts for borrower '${suppliedBorrowerId}'.`,
          code: 'BOLA_IDOR_VIOLATION',
        },
        { status: 403 }
      );
    }

    const borrowerId =
      auth.isOperations && suppliedBorrowerId ? BigInt(suppliedBorrowerId) : BigInt(auth.userId);
    const requestedAmountPaise = BigInt(body.requestedAmountPaise);
    const requestedTenureMonths = Number(body.requestedTenureMonths);
    const productId = (!body.productId || body.productId === 'PRIME_PERSONAL_V1') ? 'PERSONAL_P2P' : body.productId;
    // Phase 71: the purpose is the borrower's own answer; never a default.
    const loanPurpose = String(body.loanPurpose || body.purpose || '').trim();
    if (!loanPurpose) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'Please tell us what the loan is for.' },
        { status: 400 }
      );
    }

    const draft = await BorrowerApplicationService.createDraftApplication({
      borrowerId,
      productId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose,
    });

    return NextResponse.json({
      success: true,
      application: {
        ...draft,
        id: draft.id.toString(),
        borrowerId: draft.borrowerId.toString(),
        requestedAmountPaise: draft.requestedAmountPaise.toString(),
      },
    }, { status: 201 });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    if (
      err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') ||
      err.message?.includes('Tenant Isolation Violation') ||
      err.message?.includes('Unauthorized')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);

    const url = new URL(req.url);
    const filterBorrowerId = url.searchParams.get('borrowerId');

    // Derive borrowerId strictly from verified session for non-ops callers
    const borrowerId =
      auth.isOperations && filterBorrowerId ? BigInt(filterBorrowerId) : BigInt(auth.userId);

    const apps = await BorrowerApplicationService.getBorrowerApplications(borrowerId);
    const fundingProgress = await MarketplaceService.getBorrowerFundingProgress(borrowerId);

    return NextResponse.json({
      success: true,
      applications: apps.map(a => ({
        ...a,
        id: a.id.toString(),
        borrowerId: a.borrowerId.toString(),
        requestedAmountPaise: a.requestedAmountPaise.toString(),
      })),
      fundingProgress,
    });
  } catch (err: any) {
    if (
      err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') ||
      err.message?.includes('Tenant Isolation Violation') ||
      err.message?.includes('Unauthorized')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 500 });
  }
}
