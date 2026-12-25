'use client';

// Phase 97: loading the Home Ministry list by hand: one person copies it, another approves, and someone confirms it daily.

import React, { useState } from 'react';
import { AdminLoadingSkeleton } from './AdminComponents';
import { ActionNotice, inputCls } from './ReasonField';
import { ReasonActions, useAction, useRegister } from './RegisterParts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';

const API = '/api/v1/admin/home-ministry-list';
const link = 'font-semibold text-[var(--bkc-primary)] underline underline-offset-2';

function Totals({ i, o, set }: { i: string; o: string; set: (v: { i?: string; o?: string }) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-medium">Total individuals on the website<input className={inputCls} inputMode="numeric" maxLength={4} value={i} onChange={(e) => set({ i: e.target.value.replace(/\D/g, '') })} /></label>
      <label className="text-sm font-medium">Total organisations on the website<input className={inputCls} inputMode="numeric" maxLength={4} value={o} onChange={(e) => set({ o: e.target.value.replace(/\D/g, '') })} /></label>
    </div>
  );
}

function Names({ title, names }: { title: string; names: string[] }) {
  if (!names.length) return null;
  return (
    <details className="rounded-xl border border-[var(--bkc-rule)] p-3">
      <summary className="cursor-pointer font-semibold">{title} ({names.length})</summary>
      <ol className="mt-2 max-h-80 list-decimal space-y-1 overflow-y-auto pl-8" tabIndex={0} aria-label={title}>{names.map((n) => <li key={n} className="break-words">{n}</li>)}</ol>
    </details>
  );
}

function Load({ busy, run }: Pick<ReturnType<typeof useAction>, 'busy' | 'run'>) {
  const [f, setF] = useState({ individuals: '', organisations: '', i: '', o: '' });
  const box = (key: 'individuals' | 'organisations', label: string) => (
    <label className="block text-sm font-medium">{label}<textarea className={inputCls} rows={6} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></label>
  );
  return (
    <div className="space-y-3">
      <p>Copy the English names from every page of both lists, one name per line. Keep the other names after each @ sign. Buttons and file sizes copied with them are ignored.</p>
      {box('individuals', 'Individuals (Fourth Schedule)')}
      {box('organisations', 'Organisations (First Schedule)')}
      <Totals i={f.i} o={f.o} set={(v) => setF({ ...f, ...v })} />
      <Button isLoading={busy} disabled={!f.individuals.trim() || !f.organisations.trim() || !f.i || !f.o}
        onClick={() => run(API, { action: 'SUBMIT', individuals: f.individuals, organisations: f.organisations, individualsTotal: f.i, organisationsTotal: f.o }, 'Sent to a second person to approve.')}>Send for approval</Button>
    </div>
  );
}

function Confirm({ busy, run }: Pick<ReturnType<typeof useAction>, 'busy' | 'run'>) {
  const [f, setF] = useState({ i: '', o: '', compared: false });
  return (
    <div className="space-y-3">
      <Totals i={f.i} o={f.o} set={(v) => setF({ ...f, ...v })} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5" checked={f.compared} onChange={(e) => setF({ ...f, compared: e.target.checked })} />I opened both lists on the Home Ministry website today and they have not changed.</label>
      <Button isLoading={busy} disabled={!f.i || !f.o || !f.compared} onClick={async () => { if (await run(API, { action: 'CONFIRM', compared: f.compared, individualsTotal: f.i, organisationsTotal: f.o }, 'Confirmed for the next 24 hours.')) setF({ i: '', o: '', compared: false }); }}>Confirm no change</Button>
    </div>
  );
}

export function HomeMinistryList({ onChange }: { onChange: () => void }) {
  const { data, load, gate } = useRegister<any>(API);
  const { notice, busy, run } = useAction(() => { load(); onChange(); });
  const [replacing, setReplacing] = useState<string | null>(null); // the version being replaced
  if (!data) return gate || <AdminLoadingSkeleton />;
  const w = data.waiting;
  return (
    <Card className="space-y-4 p-5 text-sm">
      <h2 className="text-base font-bold text-[var(--bkc-ink)]">Home Ministry list</h2>
      {!data.schemaReady ? <p className="rounded-xl bg-[var(--bkc-caution-soft)] p-3 text-[var(--bkc-caution)]">This needs a database update (migration 084). Until then it is not available.</p> : (
        <>
          <p>{data.loaded ? `${data.loaded.individuals} individuals and ${data.loaded.organisations} organisations, copied ${formatIndiaDate(data.loaded.copiedAt, { withTime: true })}.` : 'Not loaded yet.'}{data.lastConfirmedAt ? ` Last confirmed ${formatIndiaDate(data.lastConfirmedAt, { withTime: true })}.` : ''}</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1"><a className={link} href={data.pages.individuals} target="_blank" rel="noreferrer">Open the individuals list</a><a className={link} href={data.pages.organisations} target="_blank" rel="noreferrer">Open the page with the organisations list</a></p>
          {w ? (
            <div className="space-y-3">
              <p><strong>Waiting for approval:</strong> {w.individuals} individuals and {w.organisations} organisations, copied {formatIndiaDate(w.submittedAt, { withTime: true })}.</p>
              {!w.firstLoad && <><Names title="Added" names={w.added} /><Names title="Removed" names={w.removed} /></>}
              <Names title="Individuals" names={w.names.filter((n: any) => n.kind === 'INDIVIDUAL').map((n: any) => n.text)} />
              <Names title="Organisations" names={w.names.filter((n: any) => n.kind === 'ENTITY').map((n: any) => n.text)} />
              {w.byMe ? (
                <><p className="text-[var(--bkc-muted)]">A different administrator or compliance officer must approve it today.</p><Button variant="outline" disabled={busy} onClick={() => run(API, { action: 'WITHDRAW', id: w.id }, 'Withdrawn.')}>Withdraw</Button></>
              ) : (
                <ReasonActions label="What you compared with the website" busy={busy} actions={[
                  { label: 'Approve and load', run: (reason) => run(API, { action: 'APPROVE', id: w.id, checksum: w.checksum, reason }, 'Loaded. Customers are checked against it from now on.') },
                  { label: 'Reject', danger: true, run: (reason) => run(API, { action: 'REJECT', id: w.id, checksum: w.checksum, reason }, 'Rejected. Nothing was loaded.') },
                ]} />
              )}
            </div>
          ) : data.loaded && replacing !== data.loaded.copiedAt ? (
            <><p>Compare the website once a day. Without that, new customers go to manual review and re-checks stop.</p><Confirm busy={busy} run={run} /><Button variant="outline" onClick={() => setReplacing(data.loaded.copiedAt)}>The list has changed</Button></>
          ) : <Load busy={busy} run={run} />}
          <ActionNotice notice={notice} />
        </>
      )}
    </Card>
  );
}
