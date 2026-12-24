'use client';

// Phase 95: the sections both customer pages share: contact, identity checks, documents, complaints, notes and the
// activity timeline. Each shows only what the API returned for this role.

import React, { useId, useState } from 'react';
import { AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { ListPager, ListStates } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Fingerprint, RecordLink, Sub, When } from '@/components/admin/list/cells';
import { useStaff } from '@/components/admin/StaffContext';
import { staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatIndiaDate, humanizeCode } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0">
      <Card className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={id} className="text-base font-semibold text-[var(--bkc-ink)]">{title}</h2>
          {action && <div className="text-sm">{action}</div>}
        </div>
        {children}
      </Card>
    </section>
  );
}

export function Facts({ items }: { items: Array<[label: string, value: React.ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0"><dt className="text-xs text-[var(--bkc-muted)]">{label}</dt><dd className="break-words text-[var(--bkc-ink)]">{value}</dd></div>
      ))}
    </dl>
  );
}

export const Nothing = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-[var(--bkc-muted)]">{children}</p>;

/** A short table inside a section. The first column stays in view on a phone. */
export function MiniTable({ label, head, rows }: { label: string; head: Array<string | [string, 'right']>; rows: Array<{ key: string; cells: React.ReactNode[] }> }) {
  const right = (i: number) => (Array.isArray(head[i]) ? 'text-right' : '');
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-[var(--bkc-rule)] text-xs text-[var(--bkc-muted)]">
          <tr>{head.map((h, i) => <th key={i} scope="col" className={`whitespace-nowrap px-3 py-2 font-medium first:pl-4 last:pr-4 sm:first:pl-5 ${right(i)} ${i === 0 ? 'sticky left-0 z-10 bg-[var(--bkc-surface)]' : ''}`}>{Array.isArray(h) ? h[0] : h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[var(--bkc-rule)]">
          {rows.map((r) => (
            <tr key={r.key} className="align-top">
              {r.cells.map((c, i) => <td key={i} className={`px-3 py-2.5 first:pl-4 last:pr-4 sm:first:pl-5 ${right(i)} ${i === 0 ? 'sticky left-0 z-10 bg-[var(--bkc-surface)]' : ''}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Confirmed = ({ yes, text }: { yes: boolean; text: string }) => (
  <span className={`text-xs font-medium ${yes ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'}`}>{text}</span>
);

export function contactFacts(c: any): Array<[string, React.ReactNode]> {
  return [
    ['Email', <span key="e"><span className="break-all">{c.email}</span><br /><Confirmed yes={c.emailConfirmed} text={c.emailConfirmed ? 'Confirmed' : 'Not confirmed yet'} /></span>],
    ['Mobile (masked)', c.mobileMasked
      ? <span key="m">{c.mobileMasked}<br /><Confirmed yes={Boolean(c.mobileConfirmedAt)} text={c.mobileConfirmedAt ? `Confirmed with a code on ${formatIndiaDate(c.mobileConfirmedAt)}` : c.mobileConfirmationTracked ? 'Not confirmed yet' : 'Not known: needs a database update (migration 072)'} /></span>
      : 'Not given'],
    ['Preferred language', c.preferredLanguage === 'hi' ? 'Hindi' : 'English'],
  ];
}

export function IdentityChecks({ participantId, checks }: { participantId: string; checks: any[] }) {
  return (
    <Section title="Identity checks" action={<RecordLink href={`/admin/kyc?customer=${participantId}`}>Open in identity checks</RecordLink>}>
      {checks.length === 0 ? <Nothing>No identity check has started.</Nothing> : (
        <MiniTable label="Identity checks" head={['Check', 'Number (masked)', 'Result', 'Started']} rows={checks.map((k) => ({ key: String(k.id), cells: [
          <><div className="whitespace-nowrap">{adminLabel(k.verification_type)}</div>{k.is_simulated && <Sub>Simulated</Sub>}</>, <span key="n" className="whitespace-nowrap">{k.input_identifier_masked}</span>, <AdminStatusBadge key="s" status={k.status} />, <When key="w" at={k.created_at} />,
        ] }))} />
      )}
    </Section>
  );
}

/** `openFile` draws the button that opens one file; it is offered only to roles the API lets open files. */
export function Documents({ participantId, data, openFile }: { participantId: string; data: any; openFile: (d: any) => React.ReactNode }) {
  const docs: any[] = data.documents || [];
  return (
    <Section title="Documents" action={!data.documentsAccessRestricted && docs.length > 0 ? <RecordLink href={`/admin/documents?customer=${participantId}`}>Open in documents</RecordLink> : undefined}>
      {data.documentsAccessRestricted ? <Nothing>Your role cannot see this customer&apos;s documents.</Nothing>
        : docs.length === 0 ? <Nothing>No documents uploaded.</Nothing> : (
          <MiniTable label="Documents" head={['Document', 'Uploaded', 'Fingerprint', 'Status', ...(data.canOpenFiles ? [['File', 'right'] as [string, 'right']] : [])]} rows={docs.map((d) => ({ key: String(d.id), cells: [
            <><div className="font-medium">{humanizeCode(d.document_type)}</div><Sub className="break-all">{d.file_name}</Sub></>, <When key="w" at={d.created_at} />, <Fingerprint key="h" value={d.file_hash_sha256} />, <AdminStatusBadge key="s" status={d.verification_status} />,
            ...(data.canOpenFiles ? [openFile(d)] : []),
          ] }))} />
        )}
    </Section>
  );
}

export function Complaints({ data }: { data: any }) {
  const c = data.complaints;
  return (
    <Section title="Complaints" action={<span className="text-[var(--bkc-muted)]">{c.open} open of {c.total}</span>}>
      {c.total === 0 ? <Nothing>No complaints.</Nothing>
        : c.restricted ? <Nothing>Your role can see how many complaints there are, but not read them.</Nothing> : (
          <MiniTable label="Complaints" head={['Complaint', 'Subject', 'Status', 'Raised']} rows={c.items.map((g: any) => ({ key: String(g.id), cells: [
            <RecordLink key="l" href={recordLinks.complaint(String(g.id))} className="whitespace-nowrap">{g.ticket_number}</RecordLink>, <><div>{g.subject}</div><Sub>{humanizeCode(g.category)}</Sub></>, <AdminStatusBadge key="s" status={g.status} />, <When key="w" at={g.created_at} />,
          ] }))} />
        )}
    </Section>
  );
}

export function Notes({ api, notes, canAdd, onAdded }: { api: string; notes: any[]; canAdd: boolean; onAdded: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await staffPost(api, { noteText: text.trim() });
      setText('');
      setNotice({ ok: true, text: 'Note saved.' });
      onAdded();
    } catch (err) {
      setNotice({ ok: false, text: friendlyErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Staff notes">
      {canAdd && (
        <form onSubmit={save} className="space-y-2">
          <label htmlFor={id} className="block text-xs font-medium text-[var(--bkc-muted)]">New note. Only staff see it, and it cannot be changed once saved.</label>
          <textarea id={id} value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000} className="w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2.5 text-sm text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]" />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={!text.trim()} isLoading={busy}>Save note</Button>
            {notice && <p role={notice.ok ? 'status' : 'alert'} className={`text-sm ${notice.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-300'}`}>{notice.text}</p>}
          </div>
        </form>
      )}
      {notes.length === 0 ? <Nothing>No notes yet.</Nothing> : (
        <ul className="divide-y divide-[var(--bkc-rule)]">
          {notes.map((n) => <li key={n.id} className="py-2.5 text-sm"><Sub>{n.author_label || adminLabel(n.author_role)} · {formatIndiaDate(n.created_at, { withTime: true })}</Sub><p className="mt-0.5 whitespace-pre-wrap break-words">{n.note_text}</p></li>)}
        </ul>
      )}
    </Section>
  );
}

export function Activity({ participantId }: { participantId: string }) {
  const staff = useStaff();
  if (!staff?.permissions.includes('VIEW_AUDIT_LOGS')) {
    return <Section title="Activity"><Nothing>The activity timeline is open to roles that can read the audit log.</Nothing></Section>;
  }
  return <Timeline participantId={participantId} />;
}

function Timeline({ participantId }: { participantId: string }) {
  const list = useAdminList(LISTS.activity, `/api/v1/admin/customers/${encodeURIComponent(participantId)}/activity`, 'events');
  return (
    <Section title="Activity" action={<span className="text-[var(--bkc-muted)]">{list.total} {list.total === 1 ? 'entry' : 'entries'}</span>}>
      <ListStates list={list} empty={{ title: 'Nothing recorded yet', description: 'What the customer and staff do on this account appears here.' }}>
        <ol className="divide-y divide-[var(--bkc-rule)]">
          {list.rows.map((e: any) => (
            <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
              <span className="min-w-0 break-words text-[var(--bkc-ink)]" title={e.action}>{adminLabel(e.action)}{e.outcome && e.outcome !== 'SUCCESS' ? ` (${adminLabel(e.outcome).toLowerCase()})` : ''}</span>
              <span className="text-xs text-[var(--bkc-muted)]">{e.by} · {formatIndiaDate(e.at, { withTime: true })}</span>
            </li>
          ))}
        </ol>
      </ListStates>
      <ListPager list={list} />
    </Section>
  );
}
