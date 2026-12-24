'use client';

// Phase 87: business continuity — the servicing register (RBI P2P Directions 2025, paras 56 and 58).
// A maker asks for a register; a different person approves it and sees the decryption key once; only the
// maker downloads the encrypted file. The page shows counts, totals and hashes, never personal details.

import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  AdminStatCard,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';
import { Card } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/SelectField';
import { staffGet, staffPost, StaffApiError } from '@/components/admin/useStaffRole';
import { formatIndiaDate, formatInrFromPaise, humanizeCode } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const PURPOSES: Array<{ value: string; label: string; hint: string }> = [
  { value: 'BCP_DRILL', label: 'Continuity drill', hint: 'Check that a complete register can be produced and opened. The file stays with your team.' },
  { value: 'REGULATOR_INSPECTION', label: 'Regulator inspection', hint: 'For RBI or an inspecting authority.' },
  { value: 'SUCCESSOR_SERVICER_HANDOVER', label: 'Handover to a successor servicer', hint: 'Not available yet.' },
];

const fieldCls = 'w-full rounded-lg border border-[var(--bkc-rule)] bg-white dark:bg-slate-950 px-2 py-1.5 text-sm';

function Decision({ onRun }: { onRun: (decision: 'APPROVE' | 'REJECT', note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10;
  const run = async (d: 'APPROVE' | 'REJECT') => {
    setBusy(true);
    try { await onRun(d, note.trim()); setNote(''); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 min-w-[260px]">
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label="Decision note"
        placeholder="Your reason, in your own words (at least 10 characters)" className={fieldCls} />
      <div className="flex flex-wrap justify-end gap-1.5">
        <button type="button" disabled={!ok || busy} onClick={() => run('REJECT')}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-300 text-rose-700 disabled:opacity-50">Reject</button>
        <button type="button" disabled={!ok || busy} onClick={() => run('APPROVE')}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white disabled:opacity-50">{busy ? 'Building…' : 'Approve and build'}</button>
      </div>
    </div>
  );
}

export default function BusinessContinuityPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [key, setKey] = useState<{ exportId: string; key: string; fingerprint: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [purpose, setPurpose] = useState('BCP_DRILL');
  const [recipient, setRecipient] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    staffGet('/api/v1/admin/bcp-register')
      .then((d) => { setData(d); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const ask = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await staffPost('/api/v1/admin/bcp-register/exports', { purpose, recipient: recipient.trim(), notes: notes.trim() });
      setRecipient('');
      setNotes('');
      setNotice('Request sent. A different person must approve it.');
      load();
    } catch (e) {
      setNotice(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const decide = async (id: string, decision: 'APPROVE' | 'REJECT', note: string) => {
    setNotice(null);
    try {
      const r = await staffPost(`/api/v1/admin/bcp-register/exports/${id}/decision`, { decision, notes: note });
      if (r.key) { setKey({ exportId: id, key: r.key, fingerprint: r.export?.keyFingerprint || '' }); setCopied(false); }
      else setNotice('Request rejected.');
      load();
    } catch (e) {
      setNotice(friendlyErrorMessage(e));
    }
  };

  const download = async (id: string) => {
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/admin/bcp-register/exports/${id}/download`, { method: 'POST', credentials: 'same-origin', headers: { ...getAdminCsrfHeaders() } });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'The download did not work. Try again.');
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'servicing-register.bksreg';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      load();
    } catch (e) {
      setNotice(friendlyErrorMessage(e));
    }
  };

  const copyKey = async () => {
    if (!key) return;
    try { await navigator.clipboard.writeText(key.key.replace(/\s/g, '')); setCopied(true); } catch { setCopied(false); }
  };

  const preview = data?.preview;
  const viewer = data?.viewer || {};
  const exportsList: any[] = Array.isArray(data?.exports) ? data.exports : [];
  const pending = exportsList.filter((x) => x.status === 'PENDING_APPROVAL');
  const done = exportsList.filter((x) => x.status !== 'PENDING_APPROVAL');
  const chosen = PURPOSES.find((p) => p.value === purpose);
  const handover = purpose === 'SUCCESSOR_SERVICER_HANDOVER';
  const canAsk = !handover && recipient.trim().length >= 2 && notes.trim().length >= 10 && !busy;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Business continuity"
        description="A complete record of every live loan, its lenders, money in transit and contacts, so the loans can be serviced to the end of their term if the platform closes (RBI P2P Directions 2025, paras 56 and 58)."
        breadcrumbs={[{ label: 'Business continuity' }]}
      />
      {error && <AdminErrorState title="Couldn't load the servicing register" message={error.msg} forbidden={error.forbidden} onRetry={load} />}
      {!error && !data && <AdminLoadingSkeleton />}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <AdminStatCard label="Live loans" value={String(preview?.counts?.liveLoans ?? 0)} subtext={`${preview?.counts?.closedLoans ?? 0} closed`} />
            <AdminStatCard label="Outstanding" value={formatInrFromPaise(preview?.totals?.outstandingTotalPaise ?? '0', { always: true })} subtext={`principal ${formatInrFromPaise(preview?.totals?.outstandingPrincipalPaise ?? '0', { always: true })}`} />
            <AdminStatCard label="Money in transit" value={formatInrFromPaise(preview?.totals?.moneyInTransitPaise ?? '0', { always: true })} subtext="pay-ins held and collections not yet paid out" />
            <AdminStatCard label="Last register" value={data.lastApprovedAt ? formatIndiaDate(data.lastApprovedAt) : 'Never'} highlight={!data.lastApprovedAt} subtext="approved and built" />
          </div>

          {data.schemaReady === false && (
            <Card className="p-4 border-amber-300 space-y-1">
              <h2 className="text-base font-semibold">Apply database migration 070 to produce registers</h2>
              <p className="text-sm">The figures above are live, but requests can&apos;t be saved until the migration is applied: <code className="font-mono text-xs">npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=070</code></p>
            </Card>
          )}

          {preview && !preview.reconciled && (
            <Card className="p-4 border-rose-300 space-y-1">
              <h2 className="text-base font-semibold text-rose-700">The register would not reconcile today</h2>
              <p className="text-sm">{preview.issues} check{preview.issues === 1 ? '' : 's'} failed: a schedule or the lender shares don&apos;t agree with a loan&apos;s terms. The register can still be built, and the failed checks are listed inside it. Fix the loan records first if you can.</p>
            </Card>
          )}

          {Number(preview?.contactsNotConfirmed) > 0 && (
            <Card className="p-4 border-amber-300 space-y-1">
              <h2 className="text-base font-semibold">Mobile not confirmed for {preview.contactsNotConfirmed} of {preview.counts?.participants} people</h2>
              <p className="text-sm">A contact is complete only when the customer has confirmed their mobile number with a code. They do this in their profile, under Contact and bank details. The register&apos;s notes list the people who have not.</p>
            </Card>
          )}

          {key && (
            <Card className="p-4 space-y-3 border-amber-300">
              <h2 className="text-base font-semibold">Decryption key for register #{key.exportId}</h2>
              <p className="text-sm">Copy this key now. Give it to the register holder by a different channel from the file, for example by phone. It is not stored and cannot be shown again.</p>
              <p className="font-mono text-base tracking-wider break-all select-all rounded-lg bg-slate-50 dark:bg-slate-900 p-3">{key.key}</p>
              <p className="text-xs text-[var(--bkc-muted)]">Key fingerprint {key.fingerprint}: the register list shows the same fingerprint, so the holder can check they have the right key.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={copyKey} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white">{copied ? 'Copied' : 'Copy key'}</button>
                <button type="button" onClick={() => setKey(null)} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--bkc-rule)]">I have stored the key</button>
              </div>
            </Card>
          )}

          {notice && <p role="status" className="text-sm">{notice}</p>}

          {viewer.canRequest && data.schemaReady !== false && (
            <Card className="p-4 space-y-3">
              <h2 className="text-base font-semibold">Ask for a register</h2>
              <div className="grid md:grid-cols-2 gap-3">
                <div className="text-sm space-y-1">
                  <label htmlFor="register-purpose" className="block">What it is for</label>
                  <SelectField id="register-purpose" size="sm" value={purpose} onChange={(e) => setPurpose(e.target.value)} className="w-full" aria-describedby="register-purpose-hint">
                    {PURPOSES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </SelectField>
                  <span id="register-purpose-hint" className="block text-xs text-[var(--bkc-muted)]">{chosen?.hint}</span>
                </div>
                <label className="text-sm space-y-1 block">
                  <span>Who will hold it</span>
                  <input value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={200} placeholder="Name and organisation" className={fieldCls} />
                </label>
              </div>
              {handover && <p className="text-sm text-rose-700">{data.policy?.handoverBlockedReason}</p>}
              <label className="text-sm space-y-1 block">
                <span>Why it is needed</span>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="At least 10 characters" className={fieldCls} />
              </label>
              <div className="flex justify-end">
                <button type="button" disabled={!canAsk} onClick={ask} className="px-4 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white disabled:opacity-50">{busy ? 'Sending…' : 'Ask for approval'}</button>
              </div>
            </Card>
          )}

          <Card className="p-4 space-y-3">
            <h2 className="text-base font-semibold">Waiting for approval</h2>
            {pending.length === 0 ? (
              <AdminEmptyState title="Nothing to approve" description="Requests for a register appear here until a different person approves or rejects them." />
            ) : (
              <ul className="space-y-3">
                {pending.map((x) => (
                  <li key={x.id} className="rounded-lg border border-[var(--bkc-rule)] p-3 flex flex-wrap justify-between gap-3">
                    <div className="text-sm space-y-1">
                      <p className="font-semibold">#{x.id} · {humanizeCode(x.purpose)} · held by {x.recipient}</p>
                      <p>Asked by user {x.makerUserId} ({humanizeCode(x.makerRole)}) on {formatIndiaDate(x.requestedAt, { withTime: true })}</p>
                      <p className="text-[var(--bkc-muted)]">&ldquo;{x.makerNotes}&rdquo;</p>
                    </div>
                    {viewer.canApprove && x.makerUserId !== viewer.userId ? (
                      <Decision onRun={(d, n) => decide(x.id, d, n)} />
                    ) : (
                      <p className="text-xs text-[var(--bkc-muted)] max-w-[260px]">{x.makerUserId === viewer.userId ? 'A different person must approve your request.' : 'Your role cannot approve registers.'}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4 space-y-2 overflow-x-auto">
            <h2 className="text-base font-semibold">Registers</h2>
            {done.length === 0 ? (
              <AdminEmptyState title="No registers yet" description="Approved registers are listed here with their counts, totals and file fingerprints." />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[var(--bkc-muted)]"><th className="py-1">Register</th><th>Status</th><th>As of</th><th>Live loans</th><th>Outstanding</th><th>Checks</th><th>Key fingerprint</th><th>File</th></tr>
                </thead>
                <tbody>
                  {done.map((x) => (
                    <tr key={x.id} className="border-t border-[var(--bkc-rule)] align-top">
                      <td className="py-1">#{x.id} · {humanizeCode(x.purpose)}<div className="text-xs text-[var(--bkc-muted)]">held by {x.recipient}</div></td>
                      <td><AdminStatusBadge status={x.status} /></td>
                      <td>{x.asOfDate ? formatIndiaDate(x.asOfDate) : '—'}</td>
                      <td>{x.liveLoans ?? '—'}</td>
                      <td>{x.outstandingTotalPaise ? formatInrFromPaise(x.outstandingTotalPaise, { always: true }) : '—'}</td>
                      <td>{x.reconciled === null ? '—' : x.reconciled ? 'All passed' : `${x.reconciliationIssues} failed`}</td>
                      <td className="font-mono text-xs">{x.keyFingerprint || '—'}</td>
                      <td>
                        {x.fileAvailable && x.makerUserId === viewer.userId ? (
                          <button type="button" onClick={() => download(x.id)} className="px-2 py-1 rounded-lg text-xs font-semibold border border-[var(--bkc-rule)]">Download</button>
                        ) : x.fileAvailable ? (
                          <span className="text-xs text-[var(--bkc-muted)]">Requester only</span>
                        ) : (
                          <span className="text-xs text-[var(--bkc-muted)]">{x.status === 'REJECTED' ? 'Not built' : 'Removed'}</span>
                        )}
                        {x.expiresAt && x.fileAvailable && <div className="text-xs text-[var(--bkc-muted)]">until {formatIndiaDate(x.expiresAt)}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card className="p-4 space-y-2 text-sm">
            <h2 className="text-base font-semibold">What the register holds</h2>
            <p>Each live loan&apos;s terms, agreement text and fingerprint, and full repayment schedule. Each lender&apos;s share, what they have received and been paid, and what is still owed. Money in transit and escrow balances. Contact details for every borrower and lender involved, including lenders&apos; nominees. Closed loans with their no-dues certificate numbers.</p>
            <p>To open a file, run <code className="font-mono text-xs">npx tsx scripts/ops/bcp-register-open.ts --in &lt;file&gt; --out &lt;folder&gt;</code> and paste the key when asked. It checks the file, then writes the register as JSON and spreadsheet (CSV) files. Each file is kept for {data.policy?.fileKeptDays ?? 7} days.</p>
            <ul className="list-disc pl-5 space-y-1 text-[var(--bkc-muted)]">
              {(data.policy?.limitations || []).map((l: string) => <li key={l}>{l}</li>)}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
