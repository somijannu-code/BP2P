import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { BorrowerApplicationService } from '@/lib/borrower/application';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);

    const applicationId = BigInt(params.id);
    const app = await BorrowerApplicationService.getApplicationById(applicationId);
    if (!app) {
      return NextResponse.json({ success: false, error: 'Application not found' }, { status: 404 });
    }

    // Strict tenant ownership: Borrowers can only load their own drafts/applications
    RBACGuard.requireBorrowerOwnership(auth, app.borrowerId.toString());

    return NextResponse.json({
      success: true,
      application: {
        ...app,
        id: app.id.toString(),
        borrowerId: app.borrowerId.toString(),
        requestedAmountPaise: app.requestedAmountPaise.toString(),
      },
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
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);

    const applicationId = BigInt(params.id);
    const existing = await BorrowerApplicationService.getApplicationById(applicationId);
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Application not found' }, { status: 404 });
    }

    // Strict tenant ownership before allowing mutation
    RBACGuard.requireBorrowerOwnership(auth, existing.borrowerId.toString());

    const body = await req.json();
    // Derive borrowerId strictly from verified session (never trust x-participant-id or body.borrowerId)
    const borrowerId = auth.isOperations ? existing.borrowerId : BigInt(auth.userId);

    const updates: any = {};
    if (body.requestedAmountPaise) updates.requestedAmountPaise = BigInt(body.requestedAmountPaise);
    if (body.requestedTenureMonths) updates.requestedTenureMonths = Number(body.requestedTenureMonths);
    if (body.loanPurpose) updates.loanPurpose = body.loanPurpose;

    const updated = await BorrowerApplicationService.updateApplicationDraft(
      applicationId,
      borrowerId,
      updates
    );

    return NextResponse.json({
      success: true,
      application: {
        ...updated,
        id: updated.id.toString(),
        borrowerId: updated.borrowerId.toString(),
        requestedAmountPaise: updated.requestedAmountPaise.toString(),
      },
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
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
