// =============================================================================
// Delinquency Evaluation API Route
// POST /api/v1/servicing/delinquency/evaluate
// Phase 26: DPD Calculation & Operational Ageing Classification
// Phase 85: optional { agreementId } limits the run to one loan; future dates only in the sandbox and only scoped.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DelinquencyService } from '@/lib/servicing/delinquency-service';
import { requireExactRole, authErrorResponse } from '@/lib/auth/route-auth';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SYSTEM']);

    const body = await req.json().catch(() => ({}));
    const { asOfDate } = body;
    const agreementId = body?.agreementId === undefined || body?.agreementId === null || body?.agreementId === '' ? null : String(body.agreementId);
    if (agreementId !== null && !/^\d+$/.test(agreementId)) {
      return NextResponse.json({ success: false, code: 'INVALID_AGREEMENT', error: 'agreementId must be a number.' }, { status: 400 });
    }
    if (asOfDate !== undefined && asOfDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(asOfDate))) {
      return NextResponse.json({ success: false, code: 'INVALID_DATE', error: 'asOfDate must be YYYY-MM-DD.' }, { status: 400 });
    }
    // Phase 85: a date after today would mark loans overdue early. Allowed only in the sandbox and only for one
    // agreement (what-if checks); a run over every loan always uses today or an earlier date.
    if (asOfDate && String(asOfDate) > istBusinessDate()) {
      const sandbox = FinancialExecutionGate.getEnvironment() === 'sandbox';
      if (!sandbox || agreementId === null) {
        return NextResponse.json(
          { success: false, code: 'FUTURE_DATE_NOT_ALLOWED', error: 'A future evaluation date is allowed only in the sandbox and only for one agreement.' },
          { status: 400 }
        );
      }
    }

    const result = await DelinquencyService.evaluateDelinquency(asOfDate, undefined, agreementId !== null ? { agreementId } : undefined);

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
