// =============================================================================
// POST /api/v1/admin/jobs/run — staff "Run now" for the daily jobs (Phase 70).
//   { job: 'LENDER_PAYIN_T1_SWEEP' }  T+1 escrow sweep: refunds undisbursed lender money and pays
//                                     borrower repayments out to lenders (sandbox escrow).
//   { job: 'DAILY_DELINQUENCY' }      Days-past-due / SMA / NPA evaluation.
// Both jobs claim one run per business date and are idempotent; re-running a finished day is a no-op.
// Sandbox only: refused unless FINANCIAL_ENVIRONMENT=sandbox. Every run is audited.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { runLenderPayinSweepJob, LENDER_PAYIN_SWEEP_JOB } from '@/lib/jobs/lender-payin-sweep-job';
import { runDailyDelinquencyJob, DAILY_DELINQUENCY_JOB } from '@/lib/jobs/daily-delinquency-job';
import { redactInternal } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = ['ADMIN', 'OPERATIONS'];

export async function POST(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_LOAN_OPERATIONS');
    if (!ALLOWED_ROLES.includes(auth.role)) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: 'Only Admin or Operations can run the daily jobs.' },
        { status: 403 }
      );
    }
    if ((process.env.FINANCIAL_ENVIRONMENT || 'sandbox') !== 'sandbox') {
      return NextResponse.json(
        { success: false, code: 'SANDBOX_ONLY', error: 'Running jobs by hand is only allowed in the sandbox.' },
        { status: 403 }
      );
    }
    const body = await req.json().catch(() => ({}));
    const job = String(body.job || '').toUpperCase();
    let result: unknown;
    if (job === LENDER_PAYIN_SWEEP_JOB) {
      result = await runLenderPayinSweepJob({ host: 'staff-run-now' });
    } else if (job === DAILY_DELINQUENCY_JOB) {
      result = await runDailyDelinquencyJob({ host: 'staff-run-now' });
    } else {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: `job must be ${LENDER_PAYIN_SWEEP_JOB} or ${DAILY_DELINQUENCY_JOB}.` },
        { status: 400 }
      );
    }
    const outcome = (result as any)?.outcome || 'UNKNOWN';
    await recordAdminAuditEvent({
      auth,
      actionType: 'SCHEDULED_JOB_RUN_NOW',
      targetEntityType: 'SCHEDULED_JOB',
      targetEntityId: job,
      details: { outcome, businessDate: (result as any)?.businessDate || null },
    });
    return NextResponse.json(
      JSON.parse(JSON.stringify({ success: true, job, result }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)))
    );
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('ADMIN_RBAC_DENIED') || msg.includes('Authentication') || msg.includes('CSRF')) {
      return AdminRbacService.handleError(err);
    }
    return NextResponse.json({ success: false, code: 'JOB_RUN_FAILED', error: redactInternal(msg) || 'The job could not run.' }, { status: 500 });
  }
}
