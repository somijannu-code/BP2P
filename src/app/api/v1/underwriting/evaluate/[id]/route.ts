import { NextRequest, NextResponse } from 'next/server';
import { UnderwritingEngine } from '@/lib/underwriting/engine';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const applicationId = BigInt(params.id);
    const result = await UnderwritingEngine.evaluateApplication(applicationId);

    return NextResponse.json({
      success: true,
      evaluationUuid: result.evaluationUuid,
      decision: result.decision,
      scorecard: result.scorecard,
      knockouts: result.knockouts,
      adverseReasons: result.adverseReasons,
      loanId: result.loanId ? result.loanId.toString() : null,
      manualTaskId: result.manualTaskId ? result.manualTaskId.toString() : null,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
