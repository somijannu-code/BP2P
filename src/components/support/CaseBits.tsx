'use client';

// Phase 91: small pieces shared by the customer's complaint and payment-help conversations.

import React, { useId } from 'react';
import { Paperclip } from 'lucide-react';
import { apiError } from '@/lib/client/api-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { CASE_FILE_ACCEPT, MAX_CASE_FILES, MAX_CASE_FILE_MB } from '@/lib/cases/file-limits';
import { useI18n } from '@/lib/i18n/client';

export const fieldCls = 'mt-1 block w-full min-h-[42px] rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-3 py-2 text-sm font-normal text-[var(--bkc-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]';
export const buttonCls = 'inline-flex min-h-[42px] items-center justify-center rounded-lg bg-[var(--bkc-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--bkc-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] focus-visible:ring-offset-2 disabled:opacity-60';
export const quietButtonCls = 'inline-flex min-h-[42px] items-center justify-center rounded-lg border border-[var(--bkc-rule-strong)] px-4 py-2 text-sm font-semibold text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] disabled:opacity-60';

/** Sends JSON, or a form when there are files. Throws an error the page can show. */
export async function caseSend(url: string, fields: Record<string, unknown>, files: File[] = []): Promise<any> {
  let body: FormData | string = JSON.stringify(fields);
  if (files.length > 0) {
    body = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== '') body.append(k, String(v));
    for (const f of files) body.append('files', f);
  }
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { ...(files.length > 0 ? {} : { 'Content-Type': 'application/json' }), ...csrfHeaders() }, body });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) throw apiError(j, 'Something went wrong. Please try again.');
  return j;
}

export function FilePicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const { tp, tpv } = useI18n();
  const id = useId();
  return (
    <div className="text-sm">
      <label htmlFor={id} className="block font-medium text-[var(--bkc-ink)]">{tp('Attach files (optional)')}</label>
      <input key={files.length === 0 ? 'empty' : 'chosen'} id={id} type="file" multiple accept={CASE_FILE_ACCEPT} onChange={(e) => onChange(Array.from(e.target.files || []).slice(0, MAX_CASE_FILES))}
        className={`mt-1 block w-full max-w-full text-sm text-[var(--bkc-body)] file:mr-3 file:rounded-lg file:border file:border-[var(--bkc-rule-strong)] file:bg-[var(--bkc-surface)] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-[var(--bkc-ink)] ${files.length > 0 ? 'hidden' : ''}`} />
      {files.length > 0 && (
        <p className="mt-1 flex flex-wrap items-center gap-2 text-[var(--bkc-body)]"><span className="break-all">{files.map((f) => f.name).join(', ')}</span>
          <button type="button" onClick={() => onChange([])} className="font-semibold text-[var(--bkc-primary)] underline">{tp('Remove')}</button></p>
      )}
      <p className="text-xs text-[var(--bkc-muted)]">{tpv('PDF, JPEG or PNG. Up to {n} files, {mb} MB each. Do not send a full Aadhaar number or a PIN.', { n: MAX_CASE_FILES, mb: MAX_CASE_FILE_MB })}</p>
    </div>
  );
}

export function FileList({ files }: { files?: Array<{ id: string; name: string; blocked: boolean }> }) {
  const { tp } = useI18n();
  if (!files || files.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
      {files.map((f) => (
        <li key={f.id} className="inline-flex min-w-0 items-center gap-1 text-sm">
          <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {f.blocked ? <span className="break-all">{f.name} ({tp('blocked after a malware check')})</span> : <a href={`/api/v1/payment-help/files/${f.id}`} className="break-all font-semibold text-[var(--bkc-primary)] underline">{f.name}</a>}
        </li>
      ))}
    </ul>
  );
}

export function Bubble({ mine, who, at, dashed, children }: { mine: boolean; who: string; at: string; dashed?: boolean; children: React.ReactNode }) {
  return (
    <li className={`rounded-xl border p-3 text-sm ${dashed ? 'border-dashed border-[var(--bkc-rule-strong)]' : mine ? 'border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)]' : 'border-[var(--bkc-rule)] bg-[var(--bkc-primary-soft)]'}`}>
      <p className="text-xs text-[var(--bkc-muted)]"><span className="font-semibold text-[var(--bkc-body)]">{who}</span> · {at}</p>
      {children}
    </li>
  );
}

export function CaseNotice({ notice }: { notice: { ok: boolean; text: string } | null }) {
  if (!notice) return null;
  return <p role={notice.ok ? 'status' : 'alert'} className={`rounded-xl border border-[var(--bkc-rule)] p-3 text-sm ${notice.ok ? 'bg-[var(--bkc-primary-soft)] text-[var(--bkc-ink)]' : 'bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]'}`}>{notice.text}</p>;
}
