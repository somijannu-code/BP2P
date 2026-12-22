'use client';
// Phase 82: sandbox email outbox — read-only view of emails the platform would have sent while no
// email provider is configured. ADMIN and COMPLIANCE only; sandbox only.
import React, { useCallback, useEffect, useState } from 'react';
import { AdminPageHeader, AdminErrorState, AdminEmptyState, AdminLoadingSkeleton, adminLabel } from '@/components/admin/AdminComponents';
import { formatIndiaDate } from '@/lib/ui/format';

interface OutboxEmail {
  deliveryUuid: string;
  recipientMasked: string;
  templateCode: string;
  subject: string | null;
  bodyText: string;
  secretsWithheld: boolean;
  createdAt: string;
  expiresAt: string;
}

export default function AdminOutboxPage() {
  const [emails, setEmails] = useState<OutboxEmail[] | null>(null);
  const [error, setError] = useState<{ message: string; forbidden: boolean } | null>(null);
  const [recipient, setRecipient] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  // Promise chain (not async/await) so state is only set in callbacks after the request settles.
  const fetchEmails = useCallback((filter: string) => {
    const q = new URLSearchParams({ limit: '100' });
    if (filter.trim()) q.set('recipient', filter.trim());
    return fetch(`/api/v1/admin/outbox?${q.toString()}`, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw { message: json.error || `Could not load the outbox (HTTP ${res.status}).`, forbidden: res.status === 403 };
        }
        setEmails(json.emails || []);
      })
      .catch((e) => setError({ message: e?.message || 'Could not load the outbox.', forbidden: Boolean(e?.forbidden) }));
  }, []);

  const load = useCallback((filter = '') => {
    setError(null);
    setEmails(null);
    return fetchEmails(filter);
  }, [fetchEmails]);

  useEffect(() => { void fetchEmails(''); }, [fetchEmails]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Sandbox email outbox"
        description="Emails the platform would have sent. No email provider is set up, so in the sandbox a copy is kept here for 30 days. Password-reset links and one-time codes are withheld."
        breadcrumbs={[{ label: 'Email outbox' }]}
      />
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => { e.preventDefault(); void load(recipient); }}
      >
        <label htmlFor="outbox-recipient" className="sr-only">Recipient email</label>
        <input
          id="outbox-recipient"
          type="email"
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          placeholder="Exact recipient email (optional)"
          className="min-w-[260px] rounded-lg border border-[var(--bkc-rule)] bg-white px-3 py-2 text-sm dark:bg-slate-900"
        />
        <button type="submit" className="rounded-lg bg-[var(--bkc-primary,#1d4ed8)] px-4 py-2 text-sm font-semibold text-white">Search</button>
        {recipient && (
          <button type="button" onClick={() => { setRecipient(''); void load(''); }} className="rounded-lg border border-[var(--bkc-rule)] px-4 py-2 text-sm">Clear</button>
        )}
      </form>

      {error ? (
        <AdminErrorState title="Outbox unavailable" message={error.message} forbidden={error.forbidden} onRetry={() => void load(recipient)} />
      ) : emails === null ? (
        <AdminLoadingSkeleton />
      ) : emails.length === 0 ? (
        <AdminEmptyState title="No emails" description="Nothing has been sent in the last 30 days." />
      ) : (
        <ul className="divide-y divide-[var(--bkc-rule)] rounded-xl border border-[var(--bkc-rule)] bg-white dark:bg-slate-900">
          {emails.map((m) => (
            <li key={m.deliveryUuid} className="p-4">
              <button type="button" className="flex w-full flex-wrap items-baseline justify-between gap-2 text-left" onClick={() => setOpen(open === m.deliveryUuid ? null : m.deliveryUuid)} aria-expanded={open === m.deliveryUuid}>
                <span className="font-medium text-[var(--bkc-ink,#0f172a)] dark:text-white">{m.subject || adminLabel(m.templateCode)}</span>
                <span className="text-xs text-[var(--bkc-muted,#64748b)]">{m.recipientMasked} · {formatIndiaDate(m.createdAt, { withTime: true })}</span>
              </button>
              <p className="mt-1 text-xs text-[var(--bkc-muted,#64748b)]">
                {adminLabel(m.templateCode)}{m.secretsWithheld ? ' · links or codes withheld' : ''}
              </p>
              {open === m.deliveryUuid && (
                <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm text-slate-800 dark:bg-slate-800 dark:text-slate-100">{m.bodyText}</pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
