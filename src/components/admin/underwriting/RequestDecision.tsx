'use client';

// Phase 90: the next step for a loan request, moved here from the queue rows. Start the review, recommend (maker),
// decide (a different checker). Approving on an unchecked income needs a separate, recorded reason.

import React, { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffPost } from '@/components/admin/useStaffRole';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const FINAL = ['APPROVE_RECOMMENDATION', 'DECLINE_RECOMMENDATION'];
const area = 'mt-1 w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2 text-sm font-normal text-[var(--bkc-ink)]';

export function RequestDecision({ data, onDone }: { data: any; onDone: (message: string) => void }) {
  const { request, income, viewer } = data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exception, setException] = useState('');
  const [ask, setAsk] = useState('');
  const send = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await staffPost('/api/v1/admin/underwriting', { loanRequestId: request.id, ...body });
      onDone(done);
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const status = request.status as string;
  const maker = request.maker && FINAL.includes(request.maker.recommendation) ? request.maker : null;
  const incomeWaiting = income.checks.some((c: any) => c.status === 'PENDING_CHECK');
  const waiting = (text: string) => <p className="text-sm text-[var(--bkc-muted)]">{text}</p>;
  let body: React.ReactNode;
  if (request.isOwn) body = waiting('This is your own loan request, so someone else must review it.');
  else if (status === 'SUBMITTED' || status === 'RESUBMITTED') {
    body = viewer.canReview
      ? <><p className="text-sm text-[var(--bkc-muted)]">Nobody is reviewing this request yet.</p><Button size="sm" isLoading={busy} onClick={() => send({ action: 'START_REVIEW' }, 'Review started. Open the documents and check the income next.')}>Start review</Button></>
      : waiting('Waiting for an underwriter to start the review.');
  } else if (status === 'ADDITIONAL_INFORMATION_REQUIRED' || status === 'RETURNED_TO_BORROWER') body = waiting('Waiting for the borrower to reply.');
  else if (status === 'DRAFT' || status === 'READY_FOR_SUBMISSION') body = waiting('The borrower has not sent this request yet.');
  else if (status !== 'UNDER_OPERATIONS_REVIEW') body = waiting('No action needed: this request has been decided.');
  else if (!maker) {
    body = !viewer.canReview ? waiting('Waiting for an underwriter to recommend a decision.') : (
      <>
        {!income.verified && <p className="text-sm text-amber-800 dark:text-amber-300">{incomeWaiting ? 'The income is waiting for a second person to confirm it.' : 'The income has not been checked yet. Finish the income check first if you can.'} Without it the request can only be approved as a recorded exception.</p>}
        <label className="block text-xs font-medium text-[var(--bkc-muted)]">
          Needed from the borrower (they will see this; one item per line, only if you ask for more information)
          <textarea value={ask} onChange={(e) => setAsk(e.target.value)} rows={2} className={area} />
        </label>
        <StaffNoteAction
          label="Your reason (staff only). A different person decides next." busy={busy}
          choices={[{ value: 'APPROVE_RECOMMENDATION', label: 'Recommend approval' }, { value: 'REQUEST_MORE_INFORMATION', label: 'Ask for more information', variant: 'outline' }, { value: 'DECLINE_RECOMMENDATION', label: 'Recommend decline', variant: 'destructive' }]}
          onRun={(recommendation, notes) => {
            const items = ask.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 10);
            if (recommendation === 'REQUEST_MORE_INFORMATION' && items.length === 0) { setError('Write what the borrower needs to send first.'); return; }
            return send({ action: 'MAKER_RECOMMENDATION', recommendation, notes, ...(recommendation === 'REQUEST_MORE_INFORMATION' ? { requestedItems: items } : {}) },
              recommendation === 'REQUEST_MORE_INFORMATION' ? 'The borrower has been asked for more information.' : 'Recommendation saved. A different person decides next.');
          }}
        />
      </>
    );
  } else {
    const who = maker.name || `Staff member ${maker.userId}`;
    body = (
      <>
        <p className="text-sm text-[var(--bkc-ink)]">{who} recommended <strong>{maker.recommendation === 'APPROVE_RECOMMENDATION' ? 'approval' : 'decline'}</strong>: {maker.note}</p>
        {maker.userId === viewer.userId ? waiting('A different person must decide.')
          : !viewer.canDecide ? waiting('Waiting for a checker to decide.')
          : (
            <>
              {!income.verified && incomeWaiting && <p className="text-sm text-amber-800 dark:text-amber-300">An income check is waiting for a second person. Confirm or return it under Income first, then decide here.</p>}
              {!income.verified && (
                <label className="block text-xs font-medium text-amber-800 dark:text-amber-300">
                  {income.outOfDate ? 'The income check is out of date.' : 'The income has not been checked.'} To approve anyway, write why (at least 10 characters). This is kept on record and in the audit log.
                  <textarea value={exception} onChange={(e) => setException(e.target.value)} rows={2} className={area} />
                </label>
              )}
              <StaffNoteAction
                label="Your reason for the decision" busy={busy}
                choices={[{ value: 'APPROVE_FOR_NEXT_STAGE', label: income.verified ? 'Approve' : 'Approve as an exception' }, { value: 'REJECT', label: 'Decline', variant: 'destructive' }]}
                onRun={(decision, notes) => {
                  if (decision !== 'REJECT' && !income.verified && exception.trim().length < 10) { setError('Write why you are approving without an income check (at least 10 characters).'); return; }
                  return send({ action: 'CHECKER_DECISION', decision, notes, incomeExceptionReason: decision === 'REJECT' ? undefined : exception.trim() || undefined }, decision === 'REJECT' ? 'Request declined. The borrower has been told.' : 'Request approved. The borrower has been told.');
                }}
              />
            </>
          )}
      </>
    );
  }
  return (
    <Card className="space-y-3 p-5" id="decision">
      <h2 className="text-base font-semibold text-[var(--bkc-ink)]">Next step</h2>
      {body}
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    </Card>
  );
}
