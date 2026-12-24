'use client';
// Phase 82: sandbox email outbox — read-only view of emails the platform would have sent while no
// email provider is configured. ADMIN and COMPLIANCE only; sandbox only.
// Phase 95: search, dates, kind and paging, so every stored message can be reached.
import React, { useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, adminLabel } from '@/components/admin/AdminComponents';
import { ListPage, ListPager, ListStates, ListToolbar } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { LISTS } from '@/lib/admin/lists/meta';
import { formatIndiaDate } from '@/lib/ui/format';

interface OutboxEmail {
  deliveryUuid: string;
  recipientMasked: string;
  templateCode: string;
  subject: string | null;
  bodyText: string;
  secretsWithheld: boolean;
  createdAt: string;
}

function Outbox() {
  const list = useAdminList<OutboxEmail>(LISTS.outbox, '/api/v1/admin/outbox', 'emails');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Sandbox outbox"
        description="Emails and text messages the platform could not send because no provider is set up. In the sandbox a copy is kept here for 30 days. Password-reset links are withheld. Codes that confirm a new mobile number or email are shown so the change can be tested."
        breadcrumbs={[{ label: 'Outbox' }]}
      />
      <ListToolbar list={list}><AdminCsvExportButton kind="email-outbox" {...list.exportProps} /></ListToolbar>
      <ListStates list={list} empty={{ title: 'No messages', description: 'Nothing has been sent in the last 30 days.' }}>
        <ul className="divide-y divide-[var(--bkc-rule)] rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)]">
          {list.rows.map((m) => (
            <li key={m.deliveryUuid} className="p-4">
              <button type="button" className="flex w-full flex-wrap items-baseline justify-between gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]" onClick={() => setOpen(open === m.deliveryUuid ? null : m.deliveryUuid)} aria-expanded={open === m.deliveryUuid}>
                <span className="font-medium text-[var(--bkc-ink)]">{m.subject || adminLabel(m.templateCode)}</span>
                <span className="text-xs text-[var(--bkc-muted)]">{m.recipientMasked} · {formatIndiaDate(m.createdAt, { withTime: true })}</span>
              </button>
              <p className="mt-1 text-xs text-[var(--bkc-muted)]">{adminLabel(m.templateCode)}{m.secretsWithheld ? ' · links or codes withheld' : ''}</p>
              {open === m.deliveryUuid && (
                <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-[var(--bkc-surface-alt)] p-3 text-sm text-[var(--bkc-ink)]">{m.bodyText}</pre>
              )}
            </li>
          ))}
        </ul>
      </ListStates>
      <ListPager list={list} />
    </div>
  );
}

export default function AdminOutboxPage() {
  return <ListPage><Outbox /></ListPage>;
}
