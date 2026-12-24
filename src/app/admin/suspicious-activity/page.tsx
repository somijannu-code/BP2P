'use client';

// Phase 93: suspicious-activity register. ADMIN and COMPLIANCE only; opening it is recorded. Nothing is filed from here.

import React, { useState } from 'react';
import { AdminEmptyState, AdminPageHeader } from '@/components/admin/AdminComponents';
import { ActionNotice, inputCls } from '@/components/admin/ReasonField';
import { Chip, NeedsUpdate083, ReasonActions, useAction, useRegister } from '@/components/admin/RegisterParts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';

const API = '/api/v1/admin/suspicious-activity';
const STATUS: Record<string, { text: string; tone: 'ok' | 'warn' | 'bad' | 'plain' }> = {
  OPEN: { text: 'New', tone: 'warn' }, UNDER_REVIEW: { text: 'Under review', tone: 'warn' }, WAITING_DECISION: { text: 'Waiting for a second person', tone: 'warn' },
  REPORT_TO_FILE: { text: 'Report to be filed', tone: 'bad' }, REPORT_FILED: { text: 'Report filed', tone: 'ok' }, CLOSED_NO_REPORT: { text: 'Closed, no report', tone: 'plain' },
};
const STEP: Record<string, string> = {
  OPENED: 'Opened', REVIEW_STARTED: 'Review started', NOTE_ADDED: 'Note', CUSTOMERS_LINKED: 'Customers linked', PROPOSED_REPORT: 'Recommended filing a report', PROPOSED_NO_REPORT: 'Recommended closing without a report',
  AGREED: 'Agreed', SENT_BACK: 'Sent back', FILING_RECORDED: 'Filing recorded',
};

function Filing({ busy, onSave }: { busy: boolean; onSave: (reference: string, date: string) => void }) {
  const [v, setV] = useState({ reference: '', date: '' });
  return (
    <form className="grid items-end gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); onSave(v.reference, v.date); }}>
      <p className="text-sm sm:col-span-3">File the report outside this platform, then record it here.</p>
      <label className="text-sm font-medium">Filing reference<input value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} maxLength={100} className={inputCls} /></label>
      <label className="text-sm font-medium">Date filed<input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} className={inputCls} /></label>
      <Button type="submit" disabled={busy || v.reference.trim().length < 3 || !v.date}>Record filing</Button>
    </form>
  );
}

function CaseView({ id, onChange }: { id: string; onChange: () => void }) {
  const { data, load, gate } = useRegister<any>(`${API}/${id}`);
  const { notice, busy, run } = useAction(() => { load(); onChange(); });
  const [link, setLink] = useState('');
  if (gate) return gate;
  const c = data.case;
  const act = (body: object, done: string) => run(`${API}/${id}`, body, done);
  return (
    <div className="space-y-4 border-t border-[var(--bkc-rule)] pt-4 text-sm">
      <p className="whitespace-pre-wrap break-words">{c.concern}</p>
      <p>Customers: {c.customers.length ? c.customers.map((x: any) => `${x.name} (${x.kind} ${x.id})`).join(', ') : 'none linked'}{c.loanReference ? ` · Loan ${c.loanReference}` : ''}</p>
      {c.filingReference && <p>Filed {formatIndiaDate(c.filingDate)}, reference {c.filingReference}</p>}
      {c.status === 'OPEN' && <Button size="sm" disabled={busy} onClick={() => act({ action: 'START_REVIEW' }, 'Review started.')}>Start review</Button>}
      {(c.status === 'OPEN' || c.status === 'UNDER_REVIEW') && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: 'LINK_CUSTOMERS', customers: link }, 'Customers linked.')) setLink(''); }}>
          <label className="w-full max-w-xs font-medium">Link customer numbers<input value={link} onChange={(e) => setLink(e.target.value)} maxLength={400} className={inputCls} /></label>
          <Button type="submit" size="sm" variant="outline" disabled={busy || !link.trim()}>Link</Button>
        </form>
      )}
      {c.status === 'UNDER_REVIEW' && (
        <ReasonActions label="Grounds or note" hint="Say what you found and why. A different person decides." busy={busy} actions={[
          { label: 'Recommend filing a report', run: (grounds) => act({ action: 'PROPOSE', outcome: 'REPORT_TO_FILE', grounds }, 'Sent to a second person.') },
          { label: 'Recommend closing', run: (grounds) => act({ action: 'PROPOSE', outcome: 'CLOSED_NO_REPORT', grounds }, 'Sent to a second person.') },
          { label: 'Save as a note', run: (note) => act({ action: 'ADD_NOTE', note }, 'Note saved.') },
        ]} />
      )}
      {c.status === 'WAITING_DECISION' && (
        <div className="space-y-3">
          <p className="break-words"><strong>{c.proposedOutcome === 'REPORT_TO_FILE' ? 'Recommended: file a report.' : 'Recommended: close without a report.'}</strong> {c.proposedGrounds}</p>
          {c.proposedByMe ? <p className="text-[var(--bkc-muted)]">A different person must decide.</p> : (
            <ReasonActions label="Your reason" hint="It is kept with the case." busy={busy} actions={[
              { label: 'Agree', run: (reason) => act({ action: 'DECIDE', agree: true, seen: { outcome: c.proposedOutcome, at: c.proposedAt }, reason }, 'Decided.') },
              { label: 'Send back', run: (reason) => act({ action: 'DECIDE', agree: false, seen: { outcome: c.proposedOutcome, at: c.proposedAt }, reason }, 'Sent back for another look.') },
            ]} />
          )}
        </div>
      )}
      {c.status === 'REPORT_TO_FILE' && <Filing busy={busy} onSave={(reference, date) => act({ action: 'RECORD_FILING', reference, date }, 'Filing recorded.')} />}
      <ActionNotice notice={notice} />
      <div>
        <h3 className="font-semibold text-[var(--bkc-ink)]">History</h3>
        <ol className="mt-1 space-y-1">
          {c.history.map((h: any, i: number) => <li key={i} className="break-words">{formatIndiaDate(h.at, { withTime: true })}: {STEP[h.action] || 'Changed'}, {h.by}{h.note ? `. ${h.note}` : ''}</li>)}
        </ol>
      </div>
    </div>
  );
}

function Pattern({ i, onDone }: { i: any; onDone: () => void }) {
  const { notice, busy, run } = useAction(onDone);
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div><p className="font-semibold text-[var(--bkc-ink)]">{i.title}</p><p>{i.explanation}</p><p className="break-words text-[var(--bkc-muted)]">Customer {i.customers.join(', ')}</p></div>
      <ReasonActions label="What you think" hint="It is kept in this register." busy={busy} actions={[
        { label: 'Open a case', run: (reason) => run(API, { key: i.key, outcome: 'CASE_OPENED', reason }, 'Case opened.') },
        { label: 'Not suspicious', run: (reason) => run(API, { key: i.key, outcome: 'NOT_SUSPICIOUS', reason }, 'Recorded.') },
      ]} />
      <ActionNotice notice={notice} />
    </Card>
  );
}

export default function SuspiciousActivityPage() {
  const { data, load, gate } = useRegister<any>(API);
  const [open, setOpen] = useState<string | null>(null);
  if (gate) return gate;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Suspicious activity" description="Concerns from staff and patterns found in the records. Only compliance and administrators can see this, and every look is recorded." breadcrumbs={[{ label: 'Suspicious activity' }]} />
      {!data.schemaReady ? <NeedsUpdate083 /> : (
        <>
          <p className="rounded-xl bg-[var(--bkc-danger-soft)] p-3 text-sm text-[var(--bkc-danger)]">Do not tell the customer, or anyone outside compliance, that a case exists. It can be an offence. The platform files nothing: reports to FIU-IND are made outside it.</p>
          <section aria-labelledby="sa-cases" className="space-y-3">
            <h2 id="sa-cases" className="text-base font-bold text-[var(--bkc-ink)]">Cases</h2>
            {data.cases.length === 0 ? <AdminEmptyState title="No cases" description="Concerns sent by staff appear here." /> : data.cases.map((c: any) => (
              <Card key={c.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div className="min-w-0"><p className="flex flex-wrap items-center gap-2"><strong className="text-[var(--bkc-ink)]">{c.number}</strong><Chip tone={STATUS[c.status].tone}>{STATUS[c.status].text}</Chip></p>
                    <p className="text-[var(--bkc-muted)]">{c.source === 'INDICATOR' ? 'From a pattern' : 'From staff'}, {formatIndiaDate(c.submittedAt)}</p>{open !== c.id && <p className="break-words">{c.concern}</p>}</div>
                  <Button size="sm" variant="outline" aria-expanded={open === c.id} aria-label={`${open === c.id ? 'Close' : 'Open'} ${c.number}`} onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? 'Close' : 'Open'}</Button>
                </div>
                {open === c.id && <CaseView id={c.id} onChange={load} />}
              </Card>
            ))}
          </section>
          <section aria-labelledby="sa-patterns" className="space-y-3">
            <h2 id="sa-patterns" className="text-base font-bold text-[var(--bkc-ink)]">Patterns to look at ({data.indicators.length})</h2>
            <p className="text-sm text-[var(--bkc-muted)]">These are not findings. Most have an ordinary explanation, such as a couple sharing an account. A person decides.</p>
            {data.indicators.length === 0 ? <AdminEmptyState title="Nothing to look at" description="Shared accounts, quick changes and unusual repayments appear here." /> : data.indicators.map((i: any) => <Pattern key={i.key} i={i} onDone={load} />)}
          </section>
        </>
      )}
    </div>
  );
}
