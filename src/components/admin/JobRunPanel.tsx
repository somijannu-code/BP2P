'use client';
// Phase 70: run the daily jobs now (sandbox). Each job runs once per business date; running it again
// the same day reports that it already ran.
import React, { useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const JOBS = [
  {
    job: 'LENDER_PAYIN_T1_SWEEP',
    label: 'Escrow next-day sweep',
    help: 'Returns lender money that was not paid out to a borrower, and pays borrower repayments to lenders.',
  },
  {
    job: 'DAILY_DELINQUENCY',
    label: 'Overdue check',
    help: 'Updates days past due and the overdue category of every unpaid EMI.',
  },
  {
    job: 'CUSTOMER_REMINDERS',
    label: 'Customer reminders',
    help: 'Reminds borrowers of EMIs due in 3 days or today, and lenders of pay-ins due today. Sends each reminder once.',
  },
  {
    job: 'LISTING_EXPIRY',
    label: 'Close unfunded listings',
    help: 'Closes listings whose funding window has ended without full funding. Open commitments lapse; no lender money is held, so nothing needs refunding.',
  },
  {
    job: 'COMPLAINT_DEADLINES',
    label: 'Complaint deadlines',
    help: 'Warns staff when a complaint is waiting too long for acknowledgement, reaches 20, 25 or 28 days, or passes one month. One warning a day.',
  },
  {
    job: 'LENDER_MONTHLY_STATEMENTS',
    label: 'Monthly lender statements',
    help: 'On the 1st, 2nd and 3rd, makes last month\u2019s statement for each lender and tells them it is ready. Each statement is made once and not changed afterwards.',
  },
  {
    job: 'PORTFOLIO_SNAPSHOT',
    label: 'Month-end performance figures',
    help: 'Saves the public portfolio-performance figures for each month that has ended. Each month is saved once and not changed afterwards.',
  },
  {
    job: 'UN_SANCTIONS_REFRESH',
    label: 'Sanctions list refresh',
    help: 'Reloads the UN Security Council sanctions list used to screen customers. Normally weekly.',
  },
  {
    job: 'CUSTOMER_RESCREENING',
    label: 'Check customers against the lists again',
    help: 'Runs when the lists have changed or 30 days are nearly up. Refresh the list first: it must be less than a day old.',
  },
  {
    job: 'KYC_REFRESH_REMINDERS',
    label: 'KYC refresh reminders',
    help: 'Tells customers 30 days before their KYC refresh, on the day, and monthly after. Sends each reminder once.',
  },
];

type LastRun = { job: string; status: string; trigger: string; startedAt: string | null; finishedAt: string | null; error: string | null };
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

const OUTCOME_TEXT: Record<string, string> = {
  SUCCEEDED: 'Finished.',
  ALREADY_SUCCEEDED: 'Already ran today. Nothing more to do.',
  NOT_DUE: 'Nothing is due today.',
  INCOMPLETE: 'Not finished: some customers could not be checked.',
  LISTS_NOT_LOADED: 'Not done: a sanctions list has never been loaded.',
  PARTIAL: 'Part done. Run it again to carry on.',
  IN_PROGRESS_ELSEWHERE: 'Already running. Try again in a few minutes.',
  NEEDS_DATABASE_UPDATE: 'Not run: this needs a database update first (migration 081).',
  FAILED: 'Finished with problems that need action today.',
};

export function JobRunPanel() {
  const [canRun, setCanRun] = useState<string[]>([]);
  const [runs, setRuns] = useState<LastRun[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = () =>
    fetch('/api/v1/admin/jobs/run', { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((j) => {
        setCanRun(Array.isArray(j?.canRun) ? j.canRun : []);
        setRuns(Array.isArray(j?.runs) ? j.runs : []);
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));

  useEffect(() => {
    refresh();
  }, []);

  if (!loaded || canRun.length === 0) return null;

  const run = async (job: string, label: string) => {
    setBusy(job);
    setMsg(null);
    try {
      const res = await fetch('/api/v1/admin/jobs/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ job }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.success === false) throw new Error(j.error || `HTTP ${res.status}`);
      const outcome = String(j.result?.outcome || '');
      const detail = j.result?.error ? ` ${j.result.error}` : '';
      setMsg({ ok: outcome !== 'FAILED', text: `${label}: ${OUTCOME_TEXT[outcome] || outcome}${detail}` });
    } catch (e) {
      setMsg({ ok: false, text: friendlyErrorMessage(e as Error) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  return (
    <section className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900" aria-labelledby="jobs-heading">
      <div className="px-4 py-3 border-b border-rule dark:border-slate-800">
        <h2 id="jobs-heading" className="text-sm font-semibold text-ink dark:text-white">Scheduled jobs</h2>
        <p className="text-xs text-ink-muted">These run on a schedule once it is set up. You can also run them now.</p>
      </div>
      {msg && (
        <div className={`mx-4 mt-3 p-2.5 rounded-lg border text-xs ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {msg.text}
        </div>
      )}
      <ul className="divide-y divide-rule dark:divide-slate-800">
        {JOBS.filter((j) => canRun.includes(j.job)).map((j) => {
          const last = runs.find((r) => r.job === j.job);
          return (
          <li key={j.job} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <div className="font-semibold">{j.label}</div>
              <div className="text-xs text-ink-muted">{j.help}</div>
              <div className="text-xs text-ink-muted mt-0.5">
                {last
                  ? `Last run ${when(last.finishedAt || last.startedAt)} (${last.trigger.toLowerCase()}): ${last.status === 'SUCCEEDED' ? 'finished' : last.status === 'RUNNING' ? 'running' : 'failed'}${last.error ? ` — ${last.error}` : ''}`
                  : 'Not run yet.'}
              </div>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => run(j.job, j.label)}
              className="px-3 py-1.5 rounded-lg border border-rule text-xs font-semibold disabled:opacity-50"
            >
              {busy === j.job ? 'Running…' : 'Run now'}
            </button>
          </li>
          );
        })}
      </ul>
    </section>
  );
}
