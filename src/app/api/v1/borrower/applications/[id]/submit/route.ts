import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { BorrowerApplicationService } from '@/lib/borrower/application';
import { UnderwritingEngine } from '@/lib/underwriting/engine';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function POST(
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

    RBACGuard.requireBorrowerOwnership(auth, existing.borrowerId.toString());

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    const borrowerId = auth.isOperations ? existing.borrowerId : BigInt(auth.userId);
    const consentAccepted = Boolean(body.consentAccepted ?? true);

    // 1. Submit application
    const submitted = await BorrowerApplicationService.submitApplication(
      applicationId,
      borrowerId,
      consentAccepted
    );

    // 2. Trigger automatic underwriting evaluation
    const underwritingResult = await UnderwritingEngine.evaluateApplication(applicationId);

    return NextResponse.json({
      success: true,
      application: {
        ...submitted,
        id: submitted.id.toString(),
        borrowerId: submitted.borrowerId.toString(),
        requestedAmountPaise: submitted.requestedAmountPaise.toString(),
      },
      underwriting: {
        decision: underwritingResult.decision,
        riskGrade: underwritingResult.scorecard.assignedRiskGrade,
        score: underwritingResult.scorecard.totalCreditScore,
        recommendedRateBps: underwritingResult.scorecard.recommendedInterestRateBps,
        adverseReasons: underwritingResult.adverseReasons,
        loanId: underwritingResult.loanId ? underwritingResult.loanId.toString() : null,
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
