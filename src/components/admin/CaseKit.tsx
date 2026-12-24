'use client';

// Phase 91: pieces shared by the complaints, payment-help and nominee-claim screens.

import React, { useId, useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { adminLabel, getAdminCsrfHeaders } from './AdminComponents';
import { StaffApiError } from './useStaffRole';
import { CASE_FILE_ACCEPT, MAX_CASE_FILES, MAX_CASE_FILE_MB } from '@/lib/cases/file-limits';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

export function NeedsMigration080() {
  return (
    <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">
      This needs a database update (migration 080). Until then some of this page is not available.
    </p>
  );
}

/** Sends a form with files, with the CSRF header the cookie session needs. */
export async function staffSend(url: string, fields: Record<string, string>, files: File[]): Promise<void> {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  for (const f of files) body.append('files', f);
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: getAdminCsrfHeaders(), body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.success === false) throw new StaffApiError(j?.error || `HTTP ${r.status}`, r.status);
}

export function StaffFilePicker({ files, onChange, label = 'Attach files (optional)' }: { label?: string; files: File[]; onChange: (f: File[]) => void }) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="text-sm">
      <label htmlFor={id} className="block font-medium text-[var(--bkc-body)]">{label}</label>
      <input id={id} ref={ref} type="file" multiple accept={CASE_FILE_ACCEPT} onChange={(e) => onChange(Array.from(e.target.files || []).slice(0, MAX_CASE_FILES))}
        className="mt-1 block w-full max-w-full text-sm text-[var(--bkc-body)] file:mr-3 file:rounded-lg file:border file:border-[var(--bkc-rule-strong)] file:bg-[var(--bkc-surface)] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-[var(--bkc-ink)]" />
      <p className="text-xs text-[var(--bkc-muted)]">PDF, JPEG or PNG. Up to {MAX_CASE_FILES} files, {MAX_CASE_FILE_MB} MB each.{files.length > 0 ? ` ${files.length} chosen.` : ''}</p>
    </div>
  );
}

export interface CaseFileLink { id: string; name: string; blocked: boolean }

/** Files on one entry. `base`: where they are opened from; without permission only the names are shown. */
export function StaffFileList({ files, base, canOpen }: { files?: CaseFileLink[]; base: string; canOpen: boolean }) {
  if (!files || files.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
      {files.map((f) => (
        <li key={f.id} className="inline-flex min-w-0 items-center gap-1">
          <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {f.blocked ? <span className="break-all">{f.name} (blocked after a malware check)</span> : canOpen
            ? <a href={`${base}/${f.id}`} className="break-all font-semibold text-[var(--bkc-primary)] underline">{f.name}</a> : <span className="break-all">{f.name}</span>}
        </li>
      ))}
    </ul>
  );
}

export interface CaseMessage {
  id: string; kind: string; from: string; author: string | null; body: string | null; at: string; internal?: boolean;
  toStatus?: string | null; satisfied?: boolean | null; promisedPaise?: string | null; promisedOn?: string | null; files?: CaseFileLink[];
}

function heading(m: CaseMessage): React.ReactNode {
  const who = m.from === 'CUSTOMER' ? 'Customer' : m.author || 'Staff';
  switch (m.kind) {
    case 'INTERNAL_NOTE': return <>{who} · internal note, not shown to the customer</>;
    case 'ASSIGNED': return <>{who} assigned this to {m.body}</>;
    case 'STATUS_CHANGE': return <>{who} moved this to “{adminLabel(m.toStatus)}”</>;
    case 'REOPENED': return <>{who} reopened the complaint</>;
    case 'FEEDBACK': return <>Customer: {m.satisfied ? 'satisfied with the resolution' : 'not satisfied with the resolution'}</>;
    case 'CONTACT_PLAN': return <>{who} · contact plan</>;
    case 'PROMISE_TO_PAY': return <>{who} noted a promise to pay {formatInrFromPaise(m.promisedPaise, { always: true })} on {formatIndiaDate(m.promisedOn)}</>;
    case 'CLOSED': return <>{who} closed the request</>;
    default: return who;
  }
}

/** Oldest first. Internal entries have a dashed border so nobody mistakes them for a reply. */
export function CaseThread({ messages, canOpenFiles, empty }: { messages: CaseMessage[]; canOpenFiles: boolean; empty: string }) {
  if (messages.length === 0) return <p className="text-sm text-[var(--bkc-muted)]">{empty}</p>;
  return (
    <ol className="space-y-2">
      {messages.map((m) => (
        <li key={m.id} className={`rounded-xl border p-3 text-sm ${m.internal ? 'border-dashed border-[var(--bkc-rule-strong)]' : m.from === 'CUSTOMER' ? 'border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)]' : 'border-[var(--bkc-rule)] bg-[var(--bkc-primary-soft)]'}`}>
          <p className="text-xs text-[var(--bkc-muted)]"><span className="font-semibold text-[var(--bkc-body)]">{heading(m)}</span> · {formatIndiaDate(m.at, { withTime: true })}</p>
          {m.body && m.kind !== 'ASSIGNED' && <p className="mt-1 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{m.body}</p>}
          <StaffFileList files={m.files} base="/api/v1/payment-help/files" canOpen={canOpenFiles} />
        </li>
      ))}
    </ol>
  );
}

/** A labelled text box with its own button and busy state. Clears itself when the action succeeds. */
export function CaseAction({ label, button, min = 2, hint, run, children }: { label: string; button: string; min?: number; hint?: string; run: (text: string) => Promise<boolean>; children?: React.ReactNode }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run(v.trim())) setV('');
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block text-sm font-medium text-[var(--bkc-body)]">
        {label}
        <textarea value={v} onChange={(e) => setV(e.target.value)} rows={3} maxLength={4000}
          className="mt-1 w-full rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] p-2.5 text-sm font-normal text-[var(--bkc-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]" />
        {hint && <span className="block text-xs font-normal text-[var(--bkc-muted)]">{hint}</span>}
      </label>
      {children}
      <button type="submit" disabled={busy || v.trim().length < min}
        className="rounded-lg bg-[var(--bkc-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--bkc-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] focus-visible:ring-offset-2 disabled:opacity-50">{busy ? 'Saving…' : button}</button>
    </form>
  );
}
