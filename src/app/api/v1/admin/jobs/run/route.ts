// =============================================================================
// /api/v1/admin/jobs/run — staff view and "Run now" for the scheduled jobs (Phase 70/72).
//   GET                               last run of each job (time, outcome, who triggered it)
//   POST { job: 'LENDER_PAYIN_T1_SWEEP' }  T+1 escrow sweep (ADMIN/OPERATIONS; sandbox only)
//   POST { job: 'DAILY_DELINQUENCY' }      days-past-due / SMA / NPA evaluation (ADMIN/OPERATIONS)
//   POST { job: 'UN_SANCTIONS_REFRESH' }   reload the UN Security Council list (ADMIN/COMPLIANCE)
//   POST { job: 'CUSTOMER_RESCREENING' }   check customers against the lists again, if due (ADMIN/COMPLIANCE)
//   POST { job: 'KYC_REFRESH_REMINDERS' }  tell customers whose KYC review is due (ADMIN/COMPLIANCE)
// Daily jobs claim one run per business date and are idempotent. Every run is audited.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { redactInternal } from '@/lib/http/safe-error';
import { runJob, lastJobRuns, isKnownJob, UN_SANCTIONS_REFRESH_JOB, KNOWN_JOBS } from '@/lib/jobs/job-runner';

export const dynamic = 'force-dynamic';

const ROLES_FOR: Record<string, string[]> = {
  LENDER_PAYIN_T1_SWEEP: ['ADMIN', 'OPERATIONS'],
  DAILY_DELINQUENCY: ['ADMIN', 'OPERATIONS'],
  CUSTOMER_REMINDERS: ['ADMIN', 'OPERATIONS'],
  PORTFOLIO_SNAPSHOT: ['ADMIN', 'OPERATIONS', 'COMPLIANCE'],
  LISTING_EXPIRY: ['ADMIN', 'OPERATIONS'],
  COMPLAINT_DEADLINES: ['ADMIN', 'OPERATIONS'],
  LENDER_MONTHLY_STATEMENTS: ['ADMIN', 'OPERATIONS'],
  UN_SANCTIONS_REFRESH: ['ADMIN', 'COMPLIANCE'],
  CUSTOMER_RESCREENING: ['ADMIN', 'COMPLIANCE'],
  KYC_REFRESH_REMINDERS: ['ADMIN', 'COMPLIANCE'],
};

function handle(err: any) {
  const msg = String(err?.message || '');
  if (msg.includes('ADMIN_RBAC_DENIED') || msg.includes('Authentication') || msg.includes('CSRF')) {
    return AdminRbacService.handleError(err);
  }
  return NextResponse.json({ success: false, code: 'JOB_RUN_FAILED', error: redactInternal(msg) || 'The job could not run.' }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_EXECUTIVE_OVERVIEW');
    const runs = await lastJobRuns();
    const canRun = Object.entries(ROLES_FOR).filter(([, roles]) => roles.includes(auth.role)).map(([job]) => job);
    return NextResponse.json({ success: true, runs, canRun });
  } catch (err) {
    return handle(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const job = String(body.job || '').toUpperCase();
    if (!isKnownJob(job)) {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: `job must be one of ${KNOWN_JOBS.join(', ')}.` }, { status: 400 });
    }
    const auth = await AdminRbacService.authorize(req, job === UN_SANCTIONS_REFRESH_JOB ? 'VIEW_COMPLIANCE_CENTRE' : 'VIEW_LOAN_OPERATIONS');
    if (!ROLES_FOR[job].includes(auth.role)) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: `Your role can't run this job (${ROLES_FOR[job].join(' or ')} only).` },
        { status: 403 }
      );
    }
    if (job !== UN_SANCTIONS_REFRESH_JOB && (process.env.FINANCIAL_ENVIRONMENT || 'sandbox') !== 'sandbox') {
      return NextResponse.json({ success: false, code: 'SANDBOX_ONLY', error: 'Running money jobs by hand is only allowed in the sandbox.' }, { status: 403 });
    }
    const result = await runJob(job, 'staff-run-now');
    await recordAdminAuditEvent({
      auth,
      actionType: 'SCHEDULED_JOB_RUN_NOW',
      targetEntityType: 'SCHEDULED_JOB',
      targetEntityId: job,
      details: { outcome: result.outcome, businessDate: (result as any).businessDate || null },
    });
    return NextResponse.json(
      JSON.parse(JSON.stringify({ success: true, job, result }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)))
    );
  } catch (err) {
    return handle(err);
  }
}
