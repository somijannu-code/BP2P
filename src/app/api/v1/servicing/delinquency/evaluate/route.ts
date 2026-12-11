// =============================================================================
// Delinquency Evaluation API Route
// POST /api/v1/servicing/delinquency/evaluate
// Phase 26: DPD Calculation & Operational Ageing Classification
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DelinquencyService } from '@/lib/servicing/delinquency-service';
import { requireExactRole, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SYSTEM']);

    const body = await req.json().catch(() => ({}));
    const { asOfDate } = body;

    const result = await DelinquencyService.evaluateDelinquency(asOfDate);

    return NextResponse.json(
      {
        success: true,
        message: `Delinquency evaluation completed for date ${result.evaluatedDate}.`,
        data: result,
      },
      { status: 200 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'EVALUATION_FAILED',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
