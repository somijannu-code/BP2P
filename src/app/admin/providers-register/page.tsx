'use client';

// Phase 93: outside providers (NBFC-P2P Directions 2025, paras 33 and 72). Whatever nobody has typed in shows as "Not recorded".

import React, { useState } from 'react';
import { AdminPageHeader } from '@/components/admin/AdminComponents';
import { ActionNotice, ReasonField, inputCls, reasonOk } from '@/components/admin/ReasonField';
import { Chip, NeedsUpdate083, ReasonActions, useAction, useRegister } from '@/components/admin/RegisterParts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/SelectField';
import { AGREEMENT, ASSESSMENT_QUESTIONS } from '@/lib/compliance/provider-register-text';
import { formatIndiaDate } from '@/lib/ui/format';

const API = '/api/v1/admin/providers-register';
const RISK: Record<string, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };
const yes = (v: string) => (v === '' ? undefined : v === 'yes');

function Pick({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <div><label htmlFor={id} className="text-sm font-medium">{label}</label>
      <SelectField id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full">{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</SelectField></div>
  );
}
const YES_NO: Array<[string, string]> = [['', 'Choose'], ['yes', 'Yes'], ['no', 'No']];

function EditProvider({ p, onDone }: { p: any | null; onDone: () => void }) {
  const [v, setV] = useState<Record<string, string>>({
    name: p?.name || '', service: p?.service || '', dataShared: p?.dataShared || '', dataLocation: p?.dataLocation || '', agreementStatus: p?.agreementStatus || 'NOT_ON_FILE', agreementReference: p?.agreementReference || '',
    dueDiligenceDate: p?.dueDiligenceDate || '', riskRating: p?.riskRating || '', nextReviewDate: p?.nextReviewDate || '', inUse: p?.inUse === true ? 'yes' : p?.inUse === false ? 'no' : '',
  });
  const { notice, busy, run } = useAction(() => undefined);
  const set = (k: string) => (x: string) => setV({ ...v, [k]: x });
  const field = (k: string, label: string, type = 'text', max = 200) => <label className="text-sm font-medium">{label}<input type={type} value={v[k]} maxLength={type === 'text' ? max : undefined} onChange={(e) => set(k)(e.target.value)} className={inputCls} /></label>;
  const id = p?.id || 'new';
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await run(API, { ...v, id: p?.id, inUse: yes(v.inUse) }, 'Saved.')) onDone(); }}>
      {field('name', 'Provider name', 'text', 160)}{field('service', 'Service', 'text', 300)}{field('dataShared', 'Customer data shared', 'text', 2000)}{field('dataLocation', 'Where the data is held')}
      <Pick id={`agreement-${id}`} label="Agreement" value={v.agreementStatus} onChange={set('agreementStatus')} options={Object.entries(AGREEMENT)} />
      {field('agreementReference', 'Agreement reference or where it is kept')}{field('dueDiligenceDate', 'Due-diligence date', 'date')}{field('nextReviewDate', 'Next review date', 'date')}
      <Pick id={`risk-${id}`} label="Risk rating" value={v.riskRating} onChange={set('riskRating')} options={[['', 'Not recorded'], ...Object.entries(RISK)]} />
      <Pick id={`use-${id}`} label="In use" value={v.inUse} onChange={set('inUse')} options={[['', 'Not recorded'], ['yes', 'Yes'], ['no', 'No']]} />
      <div className="space-y-2 sm:col-span-2"><Button type="submit" isLoading={busy}>Save</Button><ActionNotice notice={notice} /></div>
    </form>
  );
}

function Assess({ p, onDone }: { p: any; onDone: () => void }) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(String(thisYear));
  const [pricing, setPricing] = useState('');
  const [a, setA] = useState<Record<string, string>>({});
  const [findings, setFindings] = useState('');
  const { notice, busy, run } = useAction(() => undefined);
  const complete = pricing && ASSESSMENT_QUESTIONS.every((q) => a[q.key]) && reasonOk(findings);
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await run(`${API}/assessments`, { providerId: p.id, year: Number(year), pricingKeptInHouse: pricing === 'yes', answers: Object.fromEntries(Object.entries(a).map(([k, x]) => [k, x === 'yes'])), findings }, 'Sent for approval.')) onDone();
    }}>
      <Pick id={`year-${p.id}`} label="Year" value={year} onChange={setYear} options={[[String(thisYear), String(thisYear)], [String(thisYear - 1), String(thisYear - 1)]]} />
      <Pick id={`pricing-${p.id}`} label="Does Bankscart itself make every pricing decision?" value={pricing} onChange={setPricing} options={YES_NO} />
      {pricing === 'no' && <p className="text-sm text-[var(--bkc-danger)]">Pricing decisions can&apos;t be outsourced. This can be recorded but not approved.</p>}
      {ASSESSMENT_QUESTIONS.map((q) => <Pick key={q.key} id={`${q.key}-${p.id}`} label={q.text} value={a[q.key] || ''} onChange={(x) => setA({ ...a, [q.key]: x })} options={YES_NO} />)}
      <ReasonField label="What you checked and found" value={findings} onChange={setFindings} />
      <Button type="submit" isLoading={busy} disabled={!complete}>Send for approval</Button>
      <ActionNotice notice={notice} />
    </form>
  );
}

function Assessment({ x, canEdit, onDone }: { x: any; canEdit: boolean; onDone: () => void }) {
  const { notice, busy, run } = useAction(onDone);
  const decide = (approve: boolean) => (reason: string) => run(`${API}/assessments`, { assessmentId: x.id, approve, reason }, 'Decided.');
  return (
    <li className="space-y-2">
      <p className="flex flex-wrap items-center gap-2"><strong>{x.year} self-assessment</strong><Chip tone={x.status === 'APPROVED' ? 'ok' : x.status === 'REJECTED' ? 'bad' : 'warn'}>{x.status === 'APPROVED' ? 'Approved' : x.status === 'REJECTED' ? 'Rejected' : 'Waiting for approval'}</Chip></p>
      <p className="break-words">{x.findings}</p>
      <p className="text-[var(--bkc-muted)]">Pricing decided by Bankscart: {x.pricingKeptInHouse ? 'yes' : 'no'}{ASSESSMENT_QUESTIONS.map((q) => `. ${q.text} ${x.answers?.[q.key] ? 'Yes' : 'No'}`).join('')}</p>
      {x.reason && <p className="break-words">Decision: {x.reason}</p>}
      {x.status === 'WAITING_APPROVAL' && canEdit && (x.madeByMe ? <p className="text-[var(--bkc-muted)]">A different person must approve this.</p>
        : <ReasonActions label="Your reason" busy={busy} actions={[{ label: 'Approve', run: decide(true) }, { label: 'Reject', run: decide(false) }]} />)}
      <ActionNotice notice={notice} />
    </li>
  );
}

export default function ProvidersRegisterPage() {
  const { data, load, gate } = useRegister<any>(API);
  const [open, setOpen] = useState<string | null>(null);
  if (gate) return gate;
  const done = () => { setOpen(null); load(); };
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const none = <span className="text-[var(--bkc-caution)]">Not recorded</span>;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Outside providers" description="Companies that do work for Bankscart, what they hold, and the yearly self-assessment (RBI P2P Directions 2025, paras 33 and 72)." breadcrumbs={[{ label: 'Outside providers' }]}
        actions={data.schemaReady ? <a href={`${API}?format=csv`} className="rounded-xl border border-[var(--bkc-rule-strong)] px-4 py-2 text-sm font-semibold">Download CSV</a> : undefined} />
      {!data.schemaReady ? <NeedsUpdate083 /> : (
        <>
          <p className="text-sm text-[var(--bkc-muted)]">The first names here are services the software can connect to. A name in this list does not mean the service is in use or that an agreement exists.</p>
          {data.canEdit && <Button variant="outline" aria-expanded={open === 'new'} onClick={() => toggle('new')}>Add a provider</Button>}
          {open === 'new' && <Card className="p-5"><h2 className="mb-3 text-base font-bold">New provider</h2><EditProvider p={null} onDone={done} /></Card>}
          <ul className="space-y-3">
            {data.providers.map((p: any) => (
              <li key={p.id}>
                <Card className="space-y-3 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-bold text-[var(--bkc-ink)]">{p.name}</h2>{p.reviewOverdue && <Chip tone="bad">Review overdue</Chip>}<Chip tone={p.assessedThisYear ? 'ok' : 'warn'}>{p.assessedThisYear ? 'Assessed this year' : 'Not assessed this year'}</Chip></div>
                  <p className="break-words">{p.service}</p>
                  <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                    {([['In use', p.inUse === null ? null : p.inUse ? 'Yes' : 'No'], ['Customer data shared', p.dataShared], ['Data held in', p.dataLocation], ['Agreement', `${AGREEMENT[p.agreementStatus as keyof typeof AGREEMENT]}${p.agreementReference ? `, ${p.agreementReference}` : ''}`],
                      ['Due diligence', p.dueDiligenceDate && formatIndiaDate(p.dueDiligenceDate)], ['Risk', RISK[p.riskRating]], ['Next review', p.nextReviewDate && formatIndiaDate(p.nextReviewDate)]] as Array<[string, string | null]>).map(([k, x]) => (
                      <div key={k} className="min-w-0"><dt className="text-[var(--bkc-muted)]">{k}</dt><dd className="break-words">{x || none}</dd></div>
                    ))}
                  </dl>
                  {p.assessments.length > 0 && <ul className="space-y-3 border-t border-[var(--bkc-rule)] pt-3">{p.assessments.map((x: any) => <Assessment key={x.id} x={x} canEdit={data.canEdit} onDone={load} />)}</ul>}
                  {data.canEdit && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" aria-expanded={open === `e${p.id}`} aria-label={`Edit ${p.name}`} onClick={() => toggle(`e${p.id}`)}>Edit</Button>
                      <Button size="sm" variant="outline" aria-expanded={open === `a${p.id}`} aria-label={`Self-assess ${p.name}`} onClick={() => toggle(`a${p.id}`)}>Self-assessment</Button>
                    </div>
                  )}
                  {open === `e${p.id}` && <EditProvider p={p} onDone={done} />}
                  {open === `a${p.id}` && <Assess p={p} onDone={done} />}
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
