// =============================================================================
// POST /api/v1/internal/cron/run — machine trigger for the scheduled jobs (Phase 72).
// Auth: header `x-cron-secret` must equal CRON_SECRET (constant-time compare). No cookies, so the
// cookie CSRF check does not apply. CRON_SECRET unset → 503 (scheduling not set up).
// Body: { job: 'DAILY' }                → listing expiry, T+1 pay-in sweep, daily overdue check, customer reminders, KYC refresh reminders, complaint deadlines, monthly lender statements (1st to 3rd only), then month-end portfolio snapshot
//       { job: 'UN_SANCTIONS_REFRESH' } → weekly UN list reload, then customers are checked again (or any job by name)
// Jobs are idempotent per business date; repeated calls are safe. Audited as SYSTEM.
// See docs/operations/SCHEDULED_JOBS.md.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual, createHash } from 'crypto';
import { PostgresConnectionManager } from '@/db/client';
import { runJob, isKnownJob, JobName, UN_SANCTIONS_REFRESH_JOB } from '@/lib/jobs/job-runner';
import { LENDER_PAYIN_SWEEP_JOB } from '@/lib/jobs/lender-payin-sweep-job';
import { DAILY_DELINQUENCY_JOB } from '@/lib/jobs/daily-delinquency-job';
import { CUSTOMER_REMINDERS_JOB } from '@/lib/jobs/customer-reminders-job';
import { PORTFOLIO_SNAPSHOT_JOB } from '@/lib/jobs/portfolio-snapshot-job';
import { CUSTOMER_RESCREENING_JOB } from '@/lib/compliance/rescreening';
import { KYC_REFRESH_REMINDERS_JOB } from '@/lib/compliance/kyc-refresh';
import { COMPLAINT_DEADLINES_JOB } from '@/lib/jobs/complaint-deadlines-job';
import { LENDER_STATEMENTS_JOB } from '@/lib/jobs/lender-statements-job';
import { LISTING_EXPIRY_JOB } from '@/lib/jobs/listing-expiry-job';

export const dynamic = 'force-dynamic';

function secretMatches(given: string, expected: string): boolean {
  // Hash both so lengths match and the comparison is constant-time.
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b) && given.length > 0;
}

export async function POST(req: NextRequest) {
  const expected = (process.env.CRON_SECRET || '').trim();
  if (expected.length < 24) {
    return NextResponse.json({ success: false, code: 'CRON_NOT_CONFIGURED', error: 'Scheduled jobs are not set up (CRON_SECRET missing or too short).' }, { status: 503 });
  }
  if (!secretMatches((req.headers.get('x-cron-secret') || '').trim(), expected)) {
    return NextResponse.json({ success: false, code: 'UNAUTHORIZED', error: 'Not authorised.' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const requested = String(body.job || '').toUpperCase();
  const jobs: JobName[] =
    requested === 'DAILY' ? [LISTING_EXPIRY_JOB, LENDER_PAYIN_SWEEP_JOB, DAILY_DELINQUENCY_JOB, CUSTOMER_REMINDERS_JOB, KYC_REFRESH_REMINDERS_JOB, COMPLAINT_DEADLINES_JOB, LENDER_STATEMENTS_JOB, PORTFOLIO_SNAPSHOT_JOB] as JobName[]
    // Customers are checked again straight after the weekly reload, while the lists are fresh enough to use.
    : requested === UN_SANCTIONS_REFRESH_JOB ? [UN_SANCTIONS_REFRESH_JOB, CUSTOMER_RESCREENING_JOB]
    : isKnownJob(requested) ? [requested] : [];
  if (!jobs.length) {
    return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'job must be DAILY or a known job name.' }, { status: 400 });
  }
  const results: Record<string, unknown> = {};
  const db = await PostgresConnectionManager.getClient();
  for (const job of jobs) {
    const r = await runJob(job, 'cron');
    results[job] = { outcome: r.outcome, businessDate: (r as any).businessDate || null, error: r.error || null };
    await db.query(
      `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, user_agent, details)
       VALUES (NULL, 'SYSTEM', 'SCHEDULED_JOB_RUN', 'SCHEDULED_JOB', $1, $2, 'cron', $3::jsonb);`,
      [job, (req.headers.get('x-forwarded-for') || 'cron').split(',')[0].trim().slice(0, 45), JSON.stringify({ outcome: r.outcome })]
    ).catch(() => undefined);
  }
  const failed = Object.values(results).some((r: any) => r.outcome === 'FAILED');
  return NextResponse.json({ success: !failed, results }, { status: failed ? 500 : 200 });
}
