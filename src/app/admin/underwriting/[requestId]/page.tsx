'use client';

// Phase 90: one loan request on one page: the borrower, their income (declared and checked), documents, EMIs,
// the policy check in plain words, the next step and the history. Read-only for roles that only oversee.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Check, X } from 'lucide-react';
import { AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatusBadge } from '@/components/admin/AdminComponents';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { DocumentsList, IncomeCheckPanel } from '@/components/admin/underwriting/IncomeCheckPanel';
import { RequestDecision } from '@/components/admin/underwriting/RequestDecision';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate, formatInrFromPaise, formatPersonName, humanizeCode } from '@/lib/ui/format';

const EVENT: Record<string, string> = {
  CREATED: 'Request started', UPDATED: 'Request changed', SUBMITTED: 'Sent for review', RESUBMITTED: 'Sent again', WITHDRAWN: 'Withdrawn by the borrower',
  INFORMATION_SUBMITTED: 'Borrower replied', REVIEW_STARTED: 'Review started', MAKER_APPROVE_RECOMMENDATION: 'Recommended approval',
  MAKER_DECLINE_RECOMMENDATION: 'Recommended decline', MAKER_REQUEST_MORE_INFORMATION: 'Asked for more information', MAKER_RETURN_TO_BORROWER: 'Returned to the borrower',
  CHECKER_APPROVE_FOR_NEXT_STAGE: 'Approved', CHECKER_REJECT: 'Declined', INCOME_EXCEPTION_RECORDED: 'Approved without an income check',
};
/** These events carry a fixed system sentence, not something a person wrote. */
const SYSTEM_TEXT = ['CREATED', 'UPDATED', 'SUBMITTED', 'REVIEW_STARTED'];
const pct = (bps: number | null) => (bps === null ? 'Not worked out' : `${(bps / 100).toFixed(1)}%`);

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--bkc-muted)]">{label}</dt>
      <dd className="break-words text-sm font-medium text-[var(--bkc-ink)]">{children}</dd>
    </div>
  );
}

export default function UnderwritingRequestPage() {
  const { requestId } = useParams<{ requestId: string }>();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const noticeRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(() => {
    staffGet(`/api/v1/admin/underwriting/${encodeURIComponent(requestId)}`)
      .then((j) => { setData(j); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, [requestId]);
  useEffect(load, [load]);

  const done = (message: string) => { setNotice(message); load(); noticeRef.current?.scrollIntoView({ block: 'center' }); };
  // The file is logged as opened when its download starts, a moment after the click.
  const opened = () => { window.setTimeout(load, 1500); };

  if (error && !data) return <AdminErrorState title="Couldn't load this loan request" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  const { request: r, borrower: b, income, documents, emis, policyCheck: p, history } = data;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={`${formatPersonName(b.name) || 'Borrower'}: ${formatInrFromPaise(r.amountPaise)}`}
        description={`Loan request ${r.reference}${r.submittedAt ? `, sent ${formatIndiaDate(r.submittedAt)}` : ''}.`}
        badge={<AdminStatusBadge status={r.status} />}
        breadcrumbs={[{ label: 'Underwriting', href: '/admin/underwriting' }, { label: r.reference }]}
      />
      <p ref={noticeRef} role="status" aria-live="polite" className={notice ? 'rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'sr-only'}>{notice}</p>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
        <div className="min-w-0 space-y-5">
          <Card className="space-y-4 p-5">
            <h2 className="text-base font-semibold text-[var(--bkc-ink)]">Request and borrower</h2>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Fact label="Amount">{formatInrFromPaise(r.amountPaise)}</Fact>
              <Fact label="Time to repay">{r.tenureMonths} months</Fact>
              <Fact label="Purpose">{r.purpose || 'Not given'}</Fact>
              <Fact label="Identity">{b.kycStatus === 'KYC_VERIFIED' ? 'Checked' : 'Not checked yet'}{b.panMasked ? ` (PAN ${b.panMasked})` : ''}</Fact>
              <Fact label="Work">{b.work ? humanizeCode(b.work) : 'Not given'}{b.employer ? `, ${b.employer}` : ''}</Fact>
              <Fact label="In this work for">{b.monthsAtWork ? `${b.monthsAtWork} months` : 'Not given'}</Fact>
              <Fact label="Household costs a month">{b.householdCostsPaise ? formatInrFromPaise(b.householdCostsPaise, { always: true }) : 'Not given'}</Fact>
              <Fact label="People who depend on them">{b.dependents ?? 'Not given'}</Fact>
            </dl>
            {r.description && <p className="text-sm text-[var(--bkc-body)]"><span className="text-[var(--bkc-muted)]">In their words: </span>{r.description}</p>}
            {r.borrowerReply && <p className="text-sm text-[var(--bkc-body)]"><span className="text-[var(--bkc-muted)]">Their reply to our question: </span>{r.borrowerReply}</p>}
          </Card>

          {r.incomeException && (
            <Card className="border-amber-300 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-semibold">Approved on {formatIndiaDate(r.incomeException.on)} without an income check</p>
              <p>Reason: {r.incomeException.reason}</p>
            </Card>
          )}

          <Card className="space-y-2 p-5">
            <h2 className="text-base font-semibold text-[var(--bkc-ink)]">Documents</h2>
            <p className="text-xs text-[var(--bkc-muted)]">Every file you open is logged with your name.</p>
            <DocumentsList documents={documents} hidden={data.documentsHidden} onOpened={opened} />
          </Card>

          <IncomeCheckPanel requestId={r.id} income={income} documents={documents} viewer={data.viewer} onDone={done} onOpened={opened} />

          <Card className="space-y-4 p-5">
            <h2 className="text-base font-semibold text-[var(--bkc-ink)]">EMIs</h2>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Fact label="Existing EMIs a month">{emis.existingMonthlyPaise ? formatInrFromPaise(emis.existingMonthlyPaise, { always: true }) : 'Not worked out'}</Fact>
              <Fact label="This loan, about">{emis.thisLoanMonthlyPaise ? `${formatInrFromPaise(emis.thisLoanMonthlyPaise)} a month` : 'Not worked out'}</Fact>
              <Fact label="Left after costs and EMIs">{emis.leftAfterPaise ? formatInrFromPaise(emis.leftAfterPaise, { always: true }) : 'Not worked out'}</Fact>
              <Fact label="EMIs as a share of income now">{pct(emis.burdenNowBps)}</Fact>
              <Fact label="With this loan">{pct(emis.burdenAfterBps)}</Fact>
            </dl>
            {p && <p className="text-xs text-[var(--bkc-muted)]">Shares use the income {p.usedCheckedIncome ? 'checked by staff' : 'declared by the borrower'}. Existing EMIs are what the borrower told us; there is no credit bureau report.</p>}
            {emis.loans.length > 0 && (
              <ul className="divide-y divide-[var(--bkc-rule)] text-sm">
                {emis.loans.map((l: any, i: number) => (
                  <li key={l.id || i} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>{l.lender} <span className="text-[var(--bkc-muted)]">({humanizeCode(l.type)})</span></span>
                    <span>{formatInrFromPaise(l.monthlyEmiPaise, { always: true })} a month{l.monthsLeft ? `, ${l.monthsLeft} months left` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="text-base font-semibold text-[var(--bkc-ink)]">Policy check</h2>
            {!p ? <p className="text-sm text-[var(--bkc-muted)]">The policy check has not run for this request.</p> : (
              <>
                <p className="text-sm text-[var(--bkc-ink)]"><strong>{p.result}</strong>{p.score !== null ? ` · internal score ${p.score}, not a credit bureau score` : ''}</p>
                <p className="text-xs text-[var(--bkc-muted)]">Run {formatIndiaDate(p.ranAt, { withTime: true })} with the income {p.usedCheckedIncome ? 'checked by staff' : 'declared by the borrower'}. It informs your decision; it does not make it.</p>
                <ul className="divide-y divide-[var(--bkc-rule)]">
                  {p.rules.map((x: any) => (
                    <li key={x.id} className="flex gap-3 py-2.5">
                      {x.passed ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />}
                      <div className="min-w-0 text-sm">
                        <p className="text-[var(--bkc-ink)]"><span className="sr-only">{x.passed ? 'Met: ' : 'Not met: '}</span>{x.title}</p>
                        <p className="text-xs text-[var(--bkc-muted)]">{x.found}{x.needed ? `. ${x.needed}.` : '.'}{!x.passed && x.required ? ' This is a hard limit.' : ''}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-5 lg:sticky lg:top-4">
          <RequestDecision data={data} onDone={done} />
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-semibold text-[var(--bkc-ink)]">History</h2>
            {history.length === 0 ? <p className="text-sm text-[var(--bkc-muted)]">Nothing recorded yet.</p> : (
              <ol className="space-y-3">
                {history.map((h: any) => (
                  <li key={h.id} className="border-l-2 border-[var(--bkc-rule)] pl-3 text-sm">
                    <p className="font-medium text-[var(--bkc-ink)]">{EVENT[h.type] || humanizeCode(h.type)}</p>
                    <p className="text-xs text-[var(--bkc-muted)]">{formatIndiaDate(h.at, { withTime: true })} · {h.role === 'BORROWER' ? 'Borrower' : h.name || humanizeCode(h.role)}</p>
                    {h.note && !SYSTEM_TEXT.includes(h.type) && <p className="break-words text-[var(--bkc-body)]">{h.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
