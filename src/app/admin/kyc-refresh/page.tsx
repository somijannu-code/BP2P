'use client';

// Phase 93: when each verified customer's details are due to be checked again. Shows only; nothing here blocks anyone.

import React, { useState } from 'react';
import Link from 'next/link';
import { AdminEmptyState, AdminPageHeader, AdminStatCard } from '@/components/admin/AdminComponents';
import { inputCls } from '@/components/admin/ReasonField';
import { Chip, NeedsUpdate083, useRegister } from '@/components/admin/RegisterParts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/SelectField';
import { formatIndiaDate } from '@/lib/ui/format';

const STATUS = { OVERDUE: { text: 'Overdue', tone: 'bad' }, DUE_SOON: { text: 'Due soon', tone: 'warn' }, UP_TO_DATE: { text: 'Up to date', tone: 'ok' } } as const;
const RISK: Record<string, string> = { LOW: 'Low risk', MEDIUM: 'Medium risk', HIGH: 'High risk' };

export default function KycRefreshPage() {
  const [f, setF] = useState({ status: '', risk: '', q: '', page: 1 });
  const [typed, setTyped] = useState('');
  const { data, gate } = useRegister<any>(`/api/v1/admin/kyc-refresh?${new URLSearchParams({ status: f.status, risk: f.risk, q: f.q, page: String(f.page) })}`);
  if (gate) return gate;
  const pages = data.schemaReady ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="KYC refresh" description="When each verified customer's details are due to be checked again. Being overdue does not block the customer." breadcrumbs={[{ label: 'KYC refresh' }]} />
      {!data.schemaReady ? <NeedsUpdate083 /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <AdminStatCard label="Overdue" value={data.counts.overdue} highlight={data.counts.overdue > 0} />
            <AdminStatCard label="Due soon" value={data.counts.dueSoon} subtext="in the next 90 days" />
            <AdminStatCard label="Up to date" value={data.counts.upToDate} />
            <AdminStatCard label="Told us of a change" value={data.counts.changeReported} subtext="waiting to verify again" />
          </div>
          <p className="text-sm text-[var(--bkc-muted)]">{data.periodNote} The risk group is the higher of the one on record and what the current risk rules give for occupation and public position.</p>
          <Card className="p-4">
            <form className="grid items-end gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); setF({ ...f, q: typed, page: 1 }); }}>
              <div><label htmlFor="refresh-status" className="text-sm font-medium">Status</label>
                <SelectField id="refresh-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} className="w-full">
                  <option value="">All</option><option value="OVERDUE">Overdue</option><option value="DUE_SOON">Due soon</option><option value="UP_TO_DATE">Up to date</option><option value="CHANGE_REPORTED">Told us of a change</option>
                </SelectField></div>
              <div><label htmlFor="refresh-risk" className="text-sm font-medium">Risk</label>
                <SelectField id="refresh-risk" value={f.risk} onChange={(e) => setF({ ...f, risk: e.target.value, page: 1 })} className="w-full">
                  <option value="">All</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
                </SelectField></div>
              <label className="text-sm font-medium">Name or customer number<input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={100} className={inputCls} /></label>
              <Button type="submit" variant="outline">Search</Button>
            </form>
          </Card>
          {data.rows.length === 0 ? <AdminEmptyState title="No customers here" description="No verified customer fits these filters." /> : (
            <Card className="divide-y divide-[var(--bkc-rule)] px-4">
              {data.rows.map((r: any) => {
                const s = STATUS[r.status as keyof typeof STATUS];
                return (
                  <div key={r.participantId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-semibold"><Link className="underline underline-offset-2" href={`/admin/${r.kind === 'BORROWER' ? 'borrowers' : 'lenders'}/${r.participantId}`}>{r.name}</Link> · {r.kind === 'BORROWER' ? 'Borrower' : 'Lender'} {r.participantId}</p>
                      <p className="text-[var(--bkc-muted)]">Verified {formatIndiaDate(r.verifiedOn)}{r.confirmedOn ? ` · confirmed no change ${formatIndiaDate(r.confirmedOn)}` : ''} · {r.riskKnown ? RISK[r.risk] : 'Risk not worked out (shortest period used)'}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2"><span>Due {formatIndiaDate(r.dueDate)}</span><Chip tone={s.tone}>{s.text}</Chip>{r.changeReported && <Chip tone="warn">Details changed</Chip>}</div>
                  </div>
                );
              })}
            </Card>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <Button size="sm" variant="outline" disabled={data.page <= 1} onClick={() => setF({ ...f, page: data.page - 1 })}>Previous</Button>
              <span>Page {data.page} of {pages}</span>
              <Button size="sm" variant="outline" disabled={data.page >= pages} onClick={() => setF({ ...f, page: data.page + 1 })}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
