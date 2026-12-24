'use client';

// Phase 91: borrowers who told us they have trouble paying. Staff read, answer, agree how to keep in touch and note a
// promise to pay. Nothing here changes a loan.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { CaseAction, CaseThread, NeedsMigration080, StaffFilePicker, staffSend, type CaseMessage } from '@/components/admin/CaseKit';
import { ActionNotice, inputCls } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet, staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CONTACT_HOURS } from '@/lib/servicing/payment-help-policy';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

interface Req {
  id: string; reference: string; agreementId: string; agreementNumber: string; reasonLabel: string; description: string; canPayPaise: string | null; canPayOn: string | null; status: 'OPEN' | 'CLOSED';
  contactPlan: string | null; promisedPaise: string | null; promisedOn: string | null; createdAt: string; closedAt: string | null; borrowerId: string; borrowerName?: string | null; waitingForUs?: boolean;
}
const money = (p: string | null) => formatInrFromPaise(p, { always: true });

function Detail({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const [d, setD] = useState<{ request: Req; messages: CaseMessage[]; canWork: boolean; canOpenFiles: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [promise, setPromise] = useState({ rupees: '', date: '' });
  const url = `/api/v1/admin/payment-help/${encodeURIComponent(id)}`;
  const load = useCallback(() => { staffGet(url).then((r) => { setD(r); setError(null); }).catch((e) => setError(friendlyErrorMessage(e))); }, [url]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); load(); onChange(); return true; } catch (e) { setNotice({ ok: false, text: friendlyErrorMessage(e) }); return false; }
  };
  if (error) return <Card className="p-5"><ActionNotice notice={{ ok: false, text: error }} /></Card>;
  if (!d) return <Card className="p-5 text-sm text-[var(--bkc-muted)]">Opening the request…</Card>;
  const r = d.request;
  const open = r.status === 'OPEN';
  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="text-lg font-bold text-[var(--bkc-ink)]">{r.reasonLabel}</h2><p className="break-words text-sm text-[var(--bkc-muted)]">{r.reference} · loan {r.agreementNumber} · borrower {r.borrowerId} · {formatIndiaDate(r.createdAt, { withTime: true })}</p></div>
        <Button size="sm" variant="outline" onClick={onClose}>Close</Button>
      </div>
      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-[var(--bkc-muted)]">What they say they could pay</dt><dd className="font-medium text-[var(--bkc-ink)]">{r.canPayPaise ? money(r.canPayPaise) : 'Not said'}{r.canPayOn ? ` on ${formatIndiaDate(r.canPayOn)}` : ''}</dd></div>
        <div><dt className="text-[var(--bkc-muted)]">Contact plan</dt><dd className="break-words font-medium text-[var(--bkc-ink)]">{r.contactPlan || 'Not agreed yet'}</dd></div>
        <div><dt className="text-[var(--bkc-muted)]">Promise to pay</dt><dd className="font-medium text-[var(--bkc-ink)]">{r.promisedPaise ? `${money(r.promisedPaise)} on ${formatIndiaDate(r.promisedOn)}` : 'None noted'}</dd></div>
      </dl>
      <CaseThread messages={d.messages} canOpenFiles={d.canOpenFiles} empty="No messages yet." />
      <ActionNotice notice={notice} />
      {d.canWork && open && (
        <div className="grid gap-6 border-t border-[var(--bkc-rule)] pt-4 lg:grid-cols-2">
          <CaseAction label="Reply to the borrower" button="Send reply" hint="Do not promise a change to the loan: there is no Board policy for that yet."
            run={async (v) => { const ok = await act(() => staffSend(url, { action: 'REPLY', body: v }, files), 'Reply sent.'); if (ok) setFiles([]); return ok; }}>
            <StaffFilePicker key={`${files.length === 0}`} files={files} onChange={setFiles} />
          </CaseAction>
          <CaseAction label="Contact plan" button="Save contact plan" min={10} hint={`How and when we will contact them, as you agreed. Between ${CONTACT_HOURS} only. The borrower sees this.`} run={(v) => act(() => staffPost(url, { action: 'CONTACT_PLAN', body: v }), 'Contact plan saved. The borrower has been told.')} />
          <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await act(() => staffPost(url, { action: 'PROMISE', amountPaise: /^\d{1,11}$/.test(promise.rupees) ? `${promise.rupees}00` : '', date: promise.date }), 'Promise noted. The borrower has been told.')) setPromise({ rupees: '', date: '' }); }}>
            <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">Note a promise to pay</h3>
            <div className="flex flex-wrap gap-3">
              <label className="block text-sm font-medium text-[var(--bkc-body)]">Amount in rupees<input inputMode="numeric" required value={promise.rupees} onChange={(e) => setPromise({ ...promise, rupees: e.target.value.replace(/\D/g, '').slice(0, 11) })} className={inputCls} /></label>
              <label className="block text-sm font-medium text-[var(--bkc-body)]">Date<input type="date" required value={promise.date} onChange={(e) => setPromise({ ...promise, date: e.target.value })} className={inputCls} /></label>
            </div>
            <p className="text-xs text-[var(--bkc-muted)]">Only a note of what the borrower told you. It does not take a payment or move an EMI date.</p>
            <Button type="submit" size="sm" variant="outline">Save promise</Button>
          </form>
          <CaseAction label="Internal note" button="Save note" hint="Only staff see this." run={(v) => act(() => staffPost(url, { action: 'NOTE', body: v }), 'Note saved.')} />
          <CaseAction label="Close the request" button="Close request" min={10} hint="Say how it ended. The borrower sees this. At least 10 characters." run={(v) => act(() => staffPost(url, { action: 'CLOSE', body: v }), 'Request closed. The borrower has been told.')} />
        </div>
      )}
    </Card>
  );
}

export default function PaymentHelpPage() {
  const [status, setStatus] = useState<'OPEN' | 'CLOSED'>('OPEN');
  const [data, setData] = useState<{ schemaReady: boolean; canWork: boolean; requests: Req[] } | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(() => {
    staffGet(`/api/v1/admin/payment-help?status=${status}`).then((d) => { setData(d); setError(null); }).catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, [status]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (error) return <AdminErrorState title="Couldn't load the requests" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Trouble paying" description="Borrowers who told us they cannot pay as planned. Read, reply, agree how to keep in touch and note what they promise. This does not change the schedule, pause EMIs or remove charges: that needs a policy approved by the Board, and there is none yet." breadcrumbs={[{ label: 'Trouble paying' }]} />
      {!data.schemaReady && <NeedsMigration080 />}
      <div role="group" aria-label="Which requests to show" className="flex gap-2">
        {(['OPEN', 'CLOSED'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => { setStatus(s); setOpenId(null); }} className={`rounded-full border px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] ${status === s ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]' : 'border-[var(--bkc-rule-strong)] text-[var(--bkc-body)]'}`}>{s === 'OPEN' ? 'Open, oldest first' : 'Closed'}</button>
        ))}
      </div>
      {openId && <Detail key={openId} id={openId} onClose={() => setOpenId(null)} onChange={load} />}
      {data.requests.length === 0 ? <AdminEmptyState title={status === 'OPEN' ? 'No open requests' : 'No closed requests'} description="Requests from the borrower's Repayments and loan pages appear here." /> : (
        <ul className="space-y-3">
          {data.requests.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 basis-64 text-sm">
                  <p className="break-words font-semibold text-[var(--bkc-ink)]">{r.borrowerName || `Borrower ${r.borrowerId}`} · {r.reasonLabel}{r.waitingForUs && <span className="ml-2 rounded-full bg-[var(--bkc-caution-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--bkc-caution)]">Waiting for us</span>}</p>
                  <p className="text-xs text-[var(--bkc-muted)]">{r.reference} · loan {r.agreementNumber} · {formatIndiaDate(r.createdAt)}{r.promisedPaise ? ` · promised ${money(r.promisedPaise)} on ${formatIndiaDate(r.promisedOn)}` : ''}</p>
                </div>
                <Button size="sm" variant="outline" aria-label={`Open ${r.reference}`} onClick={() => { setOpenId(r.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open</Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
