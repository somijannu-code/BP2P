'use client';

// Phase 92: the typed reason every sensitive staff action needs, with the same rule the server applies.

import React from 'react';
import { MIN_ACCESS_REASON } from '@/lib/staff/access-policy';

export const reasonOk = (v: string) => v.trim().length >= MIN_ACCESS_REASON;

export function ReasonField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm font-medium text-[var(--bkc-body)]">
      {label}
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3} maxLength={1000} required
        className="mt-1 w-full rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] p-2.5 text-sm font-normal text-[var(--bkc-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]" />
      <span className="block text-xs font-normal text-[var(--bkc-muted)]">{hint || 'In your own words. It is kept in the audit log.'} At least {MIN_ACCESS_REASON} characters.</span>
    </label>
  );
}

export const inputCls = 'mt-1 block w-full min-h-[42px] rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-3 py-2 text-sm text-[var(--bkc-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]';

/** Success or failure of the last action, announced to screen readers. */
export function ActionNotice({ notice }: { notice: { ok: boolean; text: string } | null }) {
  if (!notice) return null;
  return (
    <p role={notice.ok ? 'status' : 'alert'} className={`rounded-xl border p-3 text-sm ${notice.ok ? 'border-[var(--bkc-rule)] bg-[var(--bkc-primary-soft)] text-[var(--bkc-ink)]' : 'border-[var(--bkc-rule)] bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]'}`}>
      {notice.text}
    </p>
  );
}

/** Says who can approve, or plainly that nobody can: the two-person rule is never relaxed. */
export function ApproverNote({ approvers }: { approvers: string[] }) {
  if (approvers.length === 0) {
    return (
      <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">
        Nobody else can approve this right now. It needs a second administrator or compliance officer who can sign in. If there is none, the system owner can add one with the set-up script.
      </p>
    );
  }
  return (
    <p className="text-xs text-[var(--bkc-muted)]">
      {approvers.length === 1 ? `Only ${approvers[0]} can approve this.` : `A different person must approve this: ${approvers.slice(0, 4).join(', ')}${approvers.length > 4 ? ` or ${approvers.length - 4} more` : ''}.`}
    </p>
  );
}

export function NeedsUpdate() {
  return (
    <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">
      This needs a database update (migration 078). Until then it is not available.
    </p>
  );
}
