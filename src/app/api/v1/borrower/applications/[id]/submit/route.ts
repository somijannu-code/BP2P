import { NextRequest, NextResponse } from 'next/server';
import { BorrowerApplicationService } from '@/lib/borrower/application';
import { UnderwritingEngine } from '@/lib/underwriting/engine';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const applicationId = BigInt(params.id);
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    const borrowerId = BigInt(req.headers.get('x-participant-id') || body.borrowerId || '101');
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
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
