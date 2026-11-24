// =============================================================================
// Delinquency Evaluation API Route
// POST /api/v1/servicing/delinquency/evaluate
// Phase 26: DPD Calculation & Operational Ageing Classification
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DelinquencyService } from '@/lib/servicing/delinquency-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    RBACGuard.requireRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SYSTEM']);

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
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'EVALUATION_FAILED',
        error: error.message,
      },
      { status: 400 }
    );
  }
}
