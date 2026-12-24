'use client';

// Phase 92: one change that needs two people — what would change, who asked and why, and (for someone allowed to
// decide) approve or reject with their own reason.

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { staffPost } from './useStaffRole';
import { ActionNotice, ApproverNote, ReasonField, reasonOk } from './ReasonField';

export interface AccessRequestView {
  id: string; kind: string; kindLabel: string; title: string; status: string; reason: string;
  change: Array<{ label: string; from?: string; to: string }>;
  askedBy: string | null; askedAt: string; expiresAt: string;
  decidedBy: string | null; decidedAt: string | null; decisionReason: string | null;
  canDecide: boolean; canWithdraw: boolean; whyNot: string | null; approvers: string[];
}

export const REQUEST_STATUS: Record<string, string> = {
  PENDING: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Withdrawn', EXPIRED: 'Lapsed',
};

const AFTER: Record<string, string> = {
  EMAILED: ' The set-up link has been emailed.',
  EMAIL_FAILED: ' The email could not be sent: send the link again from Staff and access.',
  WAITING_FOR_REQUESTER: ' Email is not set up, so the person who asked can now collect the set-up link from Staff and access.',
};

export function AccessRequestCard({ r, onDone }: { r: AccessRequestView; onDone: (text: string) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (decision: 'APPROVE' | 'REJECT' | 'WITHDRAW') => {
    setBusy(decision);
    setError(null);
    try {
      const j = await staffPost(`/api/v1/admin/access-requests/${r.id}/decision`, { decision, reason: reason.trim() });
      setReason('');
      onDone(decision === 'APPROVE' ? `Approved.${AFTER[j.linkState] || ' The change is in place.'}` : decision === 'REJECT' ? 'Rejected. Nothing was changed.' : 'Withdrawn. Nothing was changed.');
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const open = r.status === 'PENDING';
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-semibold text-[var(--bkc-ink)]">{r.title}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${open ? 'bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]' : 'bg-[var(--bkc-surface-alt)] text-[var(--bkc-body)]'}`}>{REQUEST_STATUS[r.status] || r.status}</span>
      </div>
      <dl className="space-y-1.5 text-sm">
        {r.change.map((c) => (
          <div key={c.label} className="grid gap-x-3 sm:grid-cols-[9rem_1fr]">
            <dt className="text-[var(--bkc-muted)]">{c.label}</dt>
            <dd className="min-w-0 break-words text-[var(--bkc-ink)]">{c.from !== undefined && <><span className="text-[var(--bkc-muted)] line-through">{c.from}</span> <span aria-hidden="true">→</span><span className="sr-only"> becomes </span> </>}{c.to}</dd>
          </div>
        ))}
        <div className="grid gap-x-3 sm:grid-cols-[9rem_1fr]">
          <dt className="text-[var(--bkc-muted)]">Reason</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{r.reason}</dd>
        </div>
      </dl>
      <p className="text-xs text-[var(--bkc-muted)]">
        Asked by {r.askedBy} on {formatIndiaDate(r.askedAt, { withTime: true })}.{open && ` Lapses on ${formatIndiaDate(r.expiresAt)}.`}
        {r.decidedBy && ` Decided by ${r.decidedBy} on ${formatIndiaDate(r.decidedAt, { withTime: true })}.`}
      </p>
      {r.decisionReason && <p className="break-words text-sm text-[var(--bkc-body)]">“{r.decisionReason}”</p>}
      {open && r.whyNot && <p className="text-sm text-[var(--bkc-body)]">{r.whyNot}</p>}
      {open && !r.canDecide && <ApproverNote approvers={r.approvers} />}
      {(r.canDecide || r.canWithdraw) && (
        <div className="space-y-3 border-t border-[var(--bkc-rule)] pt-3">
          <ReasonField label={r.canDecide ? 'Your reason' : 'Why you are withdrawing it'} value={reason} onChange={setReason} />
          {error && <ActionNotice notice={{ ok: false, text: error }} />}
          <div className="flex flex-wrap gap-2">
            {r.canDecide && <Button variant="brand" size="sm" disabled={!reasonOk(reason) || busy !== null} isLoading={busy === 'APPROVE'} onClick={() => act('APPROVE')}>Approve</Button>}
            {r.canDecide && <Button variant="outline" size="sm" disabled={!reasonOk(reason) || busy !== null} isLoading={busy === 'REJECT'} onClick={() => act('REJECT')}>Reject</Button>}
            {r.canWithdraw && <Button variant="outline" size="sm" disabled={!reasonOk(reason) || busy !== null} isLoading={busy === 'WITHDRAW'} onClick={() => act('WITHDRAW')}>Withdraw my request</Button>}
          </div>
        </div>
      )}
    </Card>
  );
}
