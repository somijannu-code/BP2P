'use client';

// Phase 91: nominee claims. A family member contacts us; staff record it, compare the person with the nominee on file
// and collect documents; a different person decides. Records only: no money, loan ownership or bank account changes.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { CaseAction, NeedsMigration080, StaffFileList, StaffFilePicker, staffSend, type CaseFileLink } from '@/components/admin/CaseKit';
import { ActionNotice, inputCls } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet, staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CLAIM_STATUS_LABEL, NOMINEE_DOCUMENTS, NOMINEE_DRAFT_NOTICE, NOMINEE_NOT_DONE, NOMINEE_STEPS_AFTER_ACCEPTANCE, type NomineeDetails, type NomineeMatch } from '@/lib/compliance/nominee-claim-policy';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate } from '@/lib/ui/format';

interface Claim {
  id: string; reference: string; lenderId: string; lenderName: string | null; status: string; claimant: { name: string; relationship: string; contact: string }; onFile: NomineeDetails;
  match: { name: NomineeMatch; relationship: NomineeMatch; contact: NomineeMatch }; dateOfDeath: string; documents: string[]; recordedBy: string; createdAt: string; decidedBy: string | null; decidedAt: string | null; decisionReason: string | null; canDecide: boolean; canEdit: boolean;
}
interface ClaimDetail { claim: Claim; nomineeChangedSince: boolean; accountBlocked: boolean; canOpenFiles: boolean; events: Array<{ id: string; kind: string; body: string | null; author: string; at: string; files: CaseFileLink[] }> }

const EVENT: Record<string, string> = { RECORDED: 'Claim recorded', DOCUMENTS: 'Documents received', NOTE: 'Note', FILES: 'Files added', SENT_FOR_REVIEW: 'Sent for review', SENT_BACK: 'Sent back', ACCEPTED: 'Accepted', REJECTED: 'Rejected' };
const MATCH: Record<NomineeMatch, { text: string; tone: string }> = {
  MATCH: { text: 'Same', tone: 'text-[var(--bkc-credit)]' }, DIFFERENT: { text: 'Different', tone: 'text-[var(--bkc-danger)]' }, NOT_ON_FILE: { text: 'Nothing on file', tone: 'text-[var(--bkc-caution)]' },
};

function Documents({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <fieldset className="space-y-1 text-sm" disabled={disabled}>
      <legend className="font-semibold text-[var(--bkc-ink)]">Documents received</legend>
      <p className="text-xs text-[var(--bkc-muted)]">{NOMINEE_DRAFT_NOTICE} Tick only what you have seen.</p>
      {Object.entries(NOMINEE_DOCUMENTS).map(([k, label]) => (
        <label key={k} className="flex items-start gap-2 text-[var(--bkc-body)]"><input type="checkbox" className="mt-1" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />{label}</label>
      ))}
    </fieldset>
  );
}

function RecordForm({ onDone }: { onDone: (id: string) => void }) {
  const [lenderId, setLenderId] = useState('');
  const [lender, setLender] = useState<{ id: string; name: string | null; nominee: NomineeDetails; openClaims: number } | null>(null);
  const [f, setF] = useState({ name: '', relationship: '', contact: '', dateOfDeath: '', note: '' });
  const [docs, setDocs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(null); try { await fn(); } catch (e) { setError(friendlyErrorMessage(e)); } finally { setBusy(false); } };
  const field = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm font-medium text-[var(--bkc-body)]">{label}<input required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={inputCls} {...props} /></label>
  );
  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-base font-bold text-[var(--bkc-ink)]">Record a claim</h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => setLender((await staffGet(`/api/v1/admin/nominee-claims?lookup=${encodeURIComponent(lenderId)}`)).lender)); }}>
        <label className="block w-full max-w-xs text-sm font-medium text-[var(--bkc-body)]">Lender number<input inputMode="numeric" required value={lenderId} onChange={(e) => { setLenderId(e.target.value.replace(/\D/g, '').slice(0, 18)); setLender(null); }} className={inputCls} /></label>
        <Button type="submit" variant="outline" disabled={busy || !lenderId}>Find the lender</Button>
        <p className="w-full text-xs text-[var(--bkc-muted)]">The number shown on the lender&apos;s page under Lenders.</p>
      </form>
      {lender && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await staffPost('/api/v1/admin/nominee-claims', { lenderId: lender.id, ...f, documents: docs }); onDone(String(r.id)); }); }}>
          <p className="rounded-xl bg-[var(--bkc-surface-alt)] p-3 text-sm text-[var(--bkc-body)]"><strong>{lender.name || `Lender ${lender.id}`}</strong>. Nominee on file: {lender.nominee.name ? `${lender.nominee.name}${lender.nominee.relationship ? `, ${lender.nominee.relationship}` : ''}` : 'none'}.{lender.openClaims > 0 ? ` There ${lender.openClaims === 1 ? 'is already an open claim' : `are already ${lender.openClaims} open claims`} for this lender.` : ''}</p>
          <p className="text-sm text-[var(--bkc-muted)]">Write what the caller tells you, not what is on file. Do not read the nominee&apos;s details out to them.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {field('name', "Claimant's full name", { maxLength: 150 })}
            {field('relationship', 'Relationship to the lender', { maxLength: 60, placeholder: 'For example: wife' })}
            {field('contact', "Claimant's phone or email", { maxLength: 150 })}
            {field('dateOfDeath', 'Date of death', { type: 'date' })}
          </div>
          <Documents value={docs} onChange={setDocs} />
          {field('note', 'What the caller told you (optional)', { required: false, maxLength: 2000 })}
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record the claim'}</Button>
        </form>
      )}
      {error && <ActionNotice notice={{ ok: false, text: error }} />}
    </Card>
  );
}

function Detail({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const [d, setD] = useState<ClaimDetail | null>(null);
  const [docs, setDocs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const url = `/api/v1/admin/nominee-claims/${encodeURIComponent(id)}`;
  const load = useCallback(() => { staffGet<ClaimDetail>(url).then((r) => { setD(r); setDocs(r.claim.documents); setError(null); }).catch((e) => setError(friendlyErrorMessage(e))); }, [url]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const act = async (body: Record<string, unknown>, done: string) => {
    setNotice(null);
    try { await staffPost(url, body); setNotice({ ok: true, text: done }); load(); onChange(); return true; } catch (e) { setNotice({ ok: false, text: friendlyErrorMessage(e) }); return false; }
  };
  if (error) return <Card className="p-5"><ActionNotice notice={{ ok: false, text: error }} /></Card>;
  if (!d) return <Card className="p-5 text-sm text-[var(--bkc-muted)]">Opening the claim…</Card>;
  const c = d.claim;
  const open = ['RECEIVED', 'UNDER_REVIEW'].includes(c.status);
  const rows = [['Name', c.claimant.name, c.onFile.name, c.match.name], ['Relationship', c.claimant.relationship, c.onFile.relationship, c.match.relationship], ['Phone or email', c.claimant.contact, c.onFile.contact, c.match.contact]] as const;
  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="break-words text-lg font-bold text-[var(--bkc-ink)]">{c.lenderName || `Lender ${c.lenderId}`}</h2><p className="text-sm text-[var(--bkc-muted)]">{c.reference} · lender {c.lenderId} · died {formatIndiaDate(c.dateOfDeath)} · {CLAIM_STATUS_LABEL[c.status]}</p></div>
        <Button size="sm" variant="outline" onClick={onClose}>Close</Button>
      </div>
      {!d.accountBlocked && open && (
        <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">This lender&apos;s account is still open. Consider blocking it with the reason &ldquo;The customer is reported to have died&rdquo;. Repayments and payouts carry on under a block. <Link href="/admin/account-blocks" className="font-semibold underline">Open Account blocks</Link></p>
      )}
      <div className="overflow-x-auto">
        <h3 id="claim-compare" className="sticky left-0 pb-1 text-sm font-semibold text-[var(--bkc-ink)]">Claimant compared with the nominee on file</h3>
        <table aria-labelledby="claim-compare" className="w-full min-w-[420px] text-sm">
          <thead><tr className="text-left text-[var(--bkc-muted)]"><th scope="col" className="py-1 pr-3">&nbsp;</th><th scope="col" className="py-1 pr-3">Claimant</th><th scope="col" className="py-1 pr-3">Nominee on file</th><th scope="col" className="py-1">Result</th></tr></thead>
          <tbody>{rows.map(([l, a, b, m]) => <tr key={l} className="border-t border-[var(--bkc-rule)] align-top"><th scope="row" className="py-1.5 pr-3 text-left font-normal text-[var(--bkc-muted)]">{l}</th><td className="break-words py-1.5 pr-3">{a}</td><td className="break-words py-1.5 pr-3">{b || '—'}</td><td className={`py-1.5 font-semibold ${MATCH[m].tone}`}>{MATCH[m].text}</td></tr>)}</tbody>
        </table>
      </div>
      {d.nomineeChangedSince && <p className="text-sm font-semibold text-[var(--bkc-danger)]">The nominee on this account was changed after the claim was recorded. Find out why before deciding.</p>}
      <div className="space-y-2">
        <Documents value={docs} onChange={setDocs} disabled={!c.canEdit || c.status !== 'RECEIVED'} />
        {c.canEdit && c.status === 'RECEIVED' && <Button size="sm" variant="outline" disabled={[...docs].sort().join() === [...c.documents].sort().join()} onClick={() => act({ action: 'DOCUMENTS', documents: docs }, 'Documents saved.')}>Save documents</Button>}
      </div>
      {c.canEdit && c.status === 'RECEIVED' && <AddFiles run={async (files) => {
        setNotice(null);
        try { await staffSend(url, { action: 'ADD_FILES' }, files); setNotice({ ok: true, text: 'Files added.' }); load(); return true; } catch (e) { setNotice({ ok: false, text: friendlyErrorMessage(e) }); return false; }
      }} />}
      <div>
        <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">History</h3>
        <ol className="mt-1 space-y-2">{d.events.map((e) => <li key={e.id} className="border-l-2 border-[var(--bkc-rule-strong)] pl-3 text-sm"><p className="text-xs text-[var(--bkc-muted)]"><strong className="text-[var(--bkc-body)]">{EVENT[e.kind] || e.kind}</strong> · {e.author} · {formatIndiaDate(e.at, { withTime: true })}</p>{e.body && <p className="whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{e.body}</p>}<StaffFileList files={e.files} base={`${url}/files`} canOpen={d.canOpenFiles} /></li>)}</ol>
        {!d.canOpenFiles && d.events.some((e) => e.files.length > 0) && <p className="mt-2 text-xs text-[var(--bkc-muted)]">Administrators, compliance officers and operations checkers can open these files.</p>}
      </div>
      <ActionNotice notice={notice} />
      {c.canEdit && (
        <div className="grid gap-6 border-t border-[var(--bkc-rule)] pt-4 lg:grid-cols-2">
          <CaseAction label="Add a note" button="Save note" run={(v) => act({ action: 'NOTE', note: v }, 'Note saved.')} />
          {c.status === 'RECEIVED' && <CaseAction label="Send for review" button="Send for review" min={10} hint="Say what you checked. Someone else will decide. At least 10 characters." run={(v) => act({ action: 'SEND_FOR_REVIEW', note: v }, 'Sent for review. A different person must decide.')} />}
        </div>
      )}
      {c.status === 'UNDER_REVIEW' && !c.canDecide && <p className="text-sm text-[var(--bkc-muted)]">Waiting for a decision from an administrator, a compliance officer or an operations checker who did not record or send this claim.</p>}
      {c.canDecide && (
        <div className="space-y-4 border-t border-[var(--bkc-rule)] pt-4">
          <p className="text-sm text-[var(--bkc-body)]">{NOMINEE_NOT_DONE}</p>
          <Decide onRun={(action, note) => act({ action, note }, action === 'ACCEPT' ? 'Claim accepted. See the steps still to do.' : action === 'REJECT' ? 'Claim rejected.' : 'Sent back.')} />
        </div>
      )}
      {c.status === 'ACCEPTED' && (
        <div className="space-y-2 rounded-xl border border-[var(--bkc-rule)] p-4 text-sm">
          <h3 className="font-semibold text-[var(--bkc-ink)]">Still to do, by people</h3>
          <p className="text-[var(--bkc-body)]">{NOMINEE_NOT_DONE}</p>
          <ol className="list-decimal space-y-1 pl-5 text-[var(--bkc-body)]">{NOMINEE_STEPS_AFTER_ACCEPTANCE.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="text-xs text-[var(--bkc-muted)]">{NOMINEE_DRAFT_NOTICE}</p>
        </div>
      )}
    </Card>
  );
}

function AddFiles({ run }: { run: (files: File[]) => Promise<boolean> }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await run(files)) { setFiles([]); setRound((n) => n + 1); } setBusy(false); }}>
      <StaffFilePicker key={round} label="Add copies of documents" files={files} onChange={setFiles} />
      <Button size="sm" variant="outline" type="submit" disabled={busy || files.length === 0}>{busy ? 'Adding…' : 'Add files'}</Button>
    </form>
  );
}

function Decide({ onRun }: { onRun: (action: string, note: string) => Promise<boolean> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (a: string) => { setBusy(true); if (await onRun(a, note.trim())) setNote(''); setBusy(false); };
  const off = busy || note.trim().length < 10;
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-[var(--bkc-body)]">Your reason
        <textarea rows={3} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
        <span className="block text-xs font-normal text-[var(--bkc-muted)]">In your own words. If the claimant differs from the nominee on file, say why you accept or reject. At least 10 characters.</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={off} onClick={() => go('ACCEPT')}>Accept the claim</Button>
        <Button size="sm" variant="outline" disabled={off} onClick={() => go('REJECT')}>Reject the claim</Button>
        <Button size="sm" variant="outline" disabled={off} onClick={() => go('SEND_BACK')}>Send back for more</Button>
      </div>
    </div>
  );
}

export default function NomineeClaimsPage() {
  const [data, setData] = useState<{ schemaReady: boolean; canRecord: boolean; claims: Claim[] } | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const load = useCallback(() => {
    staffGet('/api/v1/admin/nominee-claims').then((d) => { setData(d); setError(null); }).catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (error) return <AdminErrorState title="Couldn't load the claims" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Nominee claims" description="When a family member tells us a lender has died: record who they are, compare them with the nominee on file, collect documents and have a second person decide. This keeps the record only; it does not move money or change who owns a loan." breadcrumbs={[{ label: 'Nominee claims' }]} />
      {!data.schemaReady && <NeedsMigration080 />}
      {data.schemaReady && data.canRecord && !recording && <Button onClick={() => { setRecording(true); setOpenId(null); }}>Record a claim</Button>}
      {recording && <RecordForm onDone={(id) => { setRecording(false); setOpenId(id); load(); }} />}
      {openId && <Detail key={openId} id={openId} onClose={() => setOpenId(null)} onChange={load} />}
      {data.claims.length === 0 ? <AdminEmptyState title="No nominee claims" description="Claims recorded by staff appear here, open ones first." /> : (
        <ul className="space-y-3">
          {data.claims.map((c) => (
            <li key={c.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 basis-64 text-sm">
                  <p className="break-words font-semibold text-[var(--bkc-ink)]">{c.lenderName || `Lender ${c.lenderId}`} · claimed by {c.claimant.name}</p>
                  <p className="text-xs text-[var(--bkc-muted)]">{c.reference} · recorded by {c.recordedBy}, {formatIndiaDate(c.createdAt)} · name on file: {MATCH[c.match.name].text.toLowerCase()}</p>
                </div>
                <div className="flex items-center gap-3"><span className="text-sm font-semibold text-[var(--bkc-body)]">{CLAIM_STATUS_LABEL[c.status]}</span>
                  <Button size="sm" variant="outline" aria-label={`Open ${c.reference}`} onClick={() => { setOpenId(c.id); setRecording(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open</Button></div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
