import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { MakerCheckerEngine } from '@/lib/compliance/maker-checker';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = RBACGuard.extractAuth(req);
    if (!auth.isOperations && !auth.isCompliance) {
      throw new Error("Access Denied: Compliance decision restricted to compliance checkers.");
    }

    const caseId = params.id;
    const body = await req.json();

    const checkerUserId = Number(body.checkerUserId) || Number(auth.userId) || 202;
    const decision = body.decision; // 'APPROVED' | 'OVERRULED_REJECT' | 'RETURNED_TO_MAKER'
    const notes = body.notes || 'Checker final evaluation.';

    const result = await MakerCheckerEngine.executeCheckerDecision(
      caseId,
      checkerUserId,
      decision,
      notes
    );

    return NextResponse.json({
      success: true,
      message: `Checker decision '${decision}' executed successfully.`,
      result,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err.message,
        code: err.message.includes('Segregation of Duties') ? 'MAKER_CHECKER_SELF_APPROVAL_BLOCKED' : 'COMPLIANCE_ERROR',
      },
      { status: 400 }
    );
  }
}
