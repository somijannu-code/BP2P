'use client';

// Phase 90: declared income next to checked income, the documents behind it, and the two-person income check.
// The server enforces every rule shown here (different people, documents opened, own note).

import React, { useId, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SelectField } from '@/components/ui/SelectField';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffPost } from '@/components/admin/useStaffRole';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

export const DOCUMENT_LABEL: Record<string, string> = {
  SALARY_SLIP: 'Payslip', BANK_STATEMENT: 'Bank statement', ITR_V: 'Income tax return or Form 16', PAN_CARD: 'PAN card', AADHAAR_FRONT: 'Aadhaar (front)',
  AADHAAR_BACK: 'Aadhaar (back)', PASSPORT: 'Passport', VOTER_ID: 'Voter ID', DRIVING_LICENSE: 'Driving licence',
};
const MIN_NOTE = 10;

export interface ReviewDocument { id: string; type: string; fileName: string; uploadedAt: string | null; scanStatus: string; hasStoredFile: boolean; showsIncome: boolean; openedByYou: boolean }

/** "75,000.50" → "7500050". Null when it is not an amount in rupees. */
function rupeesToPaise(v: string): string | null {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(v.replace(/[,\s₹]/g, ''));
  if (!m) return null;
  const p = BigInt(m[1]) * 100n + BigInt((m[2] || '').padEnd(2, '0') || '0');
  return p > 0n ? p.toString() : null;
}

export function IncomeFigures({ income }: { income: any }) {
  const c = income.check;
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl bg-[var(--bkc-surface-alt)] p-3">
        <dt className="text-xs text-[var(--bkc-muted)]">Declared by the borrower</dt>
        <dd className="text-lg font-semibold text-[var(--bkc-ink)]">{income.declaredPaise ? `${formatInrFromPaise(income.declaredPaise)} a month` : 'Not given'}</dd>
        <dd className="text-xs text-[var(--bkc-muted)]">Typed by the borrower. Nobody has confirmed this figure.</dd>
      </div>
      <div className="rounded-xl bg-[var(--bkc-surface-alt)] p-3">
        <dt className="text-xs text-[var(--bkc-muted)]">Checked by staff</dt>
        <dd className="text-lg font-semibold text-[var(--bkc-ink)]">{income.verified ? `${formatInrFromPaise(income.verifiedPaise)} a month` : income.outOfDate ? 'Out of date' : 'Not checked yet'}</dd>
        <dd className="text-xs text-[var(--bkc-muted)]">
          {income.verified
            ? `${c.basisLabel}, ${formatIndiaDate(c.periodFrom)} to ${formatIndiaDate(c.periodTo)}. Confirmed ${formatIndiaDate(c.decidedOn)}, valid until ${formatIndiaDate(c.validUntil)}.`
            : income.outOfDate
            ? `Last checked figure was ${formatInrFromPaise(c.monthlyIncomePaise)}, but ${income.outOfDateText}. Check it again.`
            : 'Two staff members need to read the documents and agree on the figure.'}
        </dd>
      </div>
    </dl>
  );
}

export function DocumentsList({ documents, hidden, onOpened }: { documents: ReviewDocument[]; hidden: boolean; onOpened: () => void }) {
  if (hidden) return <p className="text-sm text-[var(--bkc-muted)]">Your role cannot see this borrower&apos;s documents.</p>;
  if (documents.length === 0) return <p className="text-sm text-[var(--bkc-muted)]">The borrower has not uploaded any documents. Ask them for payslips, a bank statement or a tax return.</p>;
  return (
    <ul className="divide-y divide-[var(--bkc-rule)]">
      {documents.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--bkc-ink)]">{DOCUMENT_LABEL[d.type] || d.type}{d.openedByYou && <span className="ml-2 text-xs font-normal text-emerald-700 dark:text-emerald-400">Opened by you</span>}</p>
            <p className="break-all text-xs text-[var(--bkc-muted)]">{d.fileName} · uploaded {formatIndiaDate(d.uploadedAt)}</p>
          </div>
          <OpenKycFileButton documentId={d.id} hasStoredFile={d.hasStoredFile} scanStatus={d.scanStatus} onOpened={onOpened} />
        </li>
      ))}
    </ul>
  );
}

function RecordIncomeForm({ requestId, participantId, documents, onDone }: { requestId?: string; participantId?: string; documents: ReviewDocument[]; onDone: (message: string) => void }) {
  const id = useId();
  const [basis, setBasis] = useState('PAYSLIPS');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usable = documents.filter((d) => d.showsIncome && d.hasStoredFile && !['INFECTED', 'QUARANTINED'].includes(d.scanStatus));
  const paise = rupeesToPaise(amount);
  const ready = Boolean(paise && from && to && picked.length && note.trim().length >= MIN_NOTE);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await staffPost('/api/v1/admin/income-checks', { loanRequestId: requestId, participantId, basis, monthlyIncomePaise: paise, periodFrom: from, periodTo: to, documentIds: picked, note: note.trim() });
      onDone('Income recorded. A different person must now open the same documents and confirm it.');
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (usable.length === 0) {
    return <p className="text-sm text-[var(--bkc-muted)]">There is no payslip, bank statement or tax document to read yet. Ask the borrower to upload one, then record the income here.</p>;
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300">Documents you used</legend>
        {usable.map((d) => (
          <label key={d.id} className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" disabled={!d.openedByYou} checked={picked.includes(d.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, d.id] : p.filter((x) => x !== d.id)))} />
            <span className="min-w-0 break-all">{DOCUMENT_LABEL[d.type]}: {d.fileName}{!d.openedByYou && <span className="block text-xs text-[var(--bkc-muted)]">Open it first</span>}</span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-basis`} className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">Based on</label>
          <SelectField id={`${id}-basis`} value={basis} onChange={(e) => setBasis(e.target.value)}>
            <option value="PAYSLIPS">Payslips</option>
            <option value="BANK_STATEMENT">Bank statement</option>
            <option value="ITR_FORM16">Income tax return or Form 16</option>
          </SelectField>
        </div>
        <Input label="Take-home income a month (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amount && !paise ? 'Enter an amount in rupees, for example 52000' : undefined} />
        <Input label="Documents cover, from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="Documents cover, to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        What you saw, in your own words
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={`At least ${MIN_NOTE} characters`} className="mt-1 w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2.5 text-sm font-normal text-[var(--bkc-ink)]" />
      </label>
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <Button type="submit" size="sm" disabled={!ready || busy} isLoading={busy}>Send to a second person</Button>
    </form>
  );
}

function ConfirmIncome({ check, documents, viewer, onDone, onOpened }: { check: any; documents: ReviewDocument[]; viewer: any; onDone: (message: string) => void; onOpened: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMaker = check.makerUserId === viewer.userId;
  const used = documents.filter((d) => check.documents.some((x: any) => x.documentId === d.id));
  const decide = async (decision: string, note: string) => {
    setBusy(true);
    setError(null);
    try {
      await staffPost(`/api/v1/admin/income-checks/${check.id}/decision`, { decision, note });
      onDone(decision === 'CONFIRM' ? 'Income confirmed. The policy check has been run again with this figure.' : 'Returned. The income can now be recorded again.');
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--bkc-ink)]">
        {check.makerName || `Staff member ${check.makerUserId}`} found <strong>{formatInrFromPaise(check.monthlyIncomePaise)} a month</strong> from {check.basisLabel.toLowerCase()}{check.periodFrom ? `, ${formatIndiaDate(check.periodFrom)} to ${formatIndiaDate(check.periodTo)}` : '. It was recorded without a period, so it can only be returned'}.
      </p>
      <p className="text-sm text-[var(--bkc-muted)]">Their note: {check.makerNote}</p>
      {isMaker ? (
        <p className="text-sm text-[var(--bkc-muted)]">You recorded this, so a different person must confirm it.</p>
      ) : viewer.canCheckIncome ? (
        <>
          <DocumentsList documents={used} hidden={false} onOpened={onOpened} />
          <StaffNoteAction label="Your reason" busy={busy} onRun={decide} choices={[{ value: 'CONFIRM', label: 'Confirm this income' }, { value: 'RETURN', label: 'Return it', variant: 'outline' }]} />
        </>
      ) : (
        <p className="text-sm text-[var(--bkc-muted)]">Waiting for a checker to confirm it.</p>
      )}
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    </div>
  );
}

const CHECK_STATUS: Record<string, string> = { PENDING_CHECK: 'Waiting for a second person', CONFIRMED: 'Confirmed', RETURNED: 'Returned' };

export function IncomeCheckHistory({ checks }: { checks: any[] }) {
  if (!checks.length) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium text-[var(--bkc-primary)]">All income checks ({checks.length})</summary>
      <ol className="mt-2 space-y-3">
        {checks.map((c) => (
          <li key={c.id} className="border-l-2 border-[var(--bkc-rule)] pl-3">
            <p className="font-medium text-[var(--bkc-ink)]">{formatInrFromPaise(c.monthlyIncomePaise)} a month · {CHECK_STATUS[c.status] || c.status}{c.outOfDateAt ? `, out of date since ${formatIndiaDate(c.outOfDateAt)}` : ''}</p>
            <p className="text-xs text-[var(--bkc-muted)]">{c.beforeEvidenceRules ? `${c.basisLabel}. Recorded before the documents and period were kept with a check, so it does not count as checked.` : `${c.basisLabel}, ${formatIndiaDate(c.periodFrom)} to ${formatIndiaDate(c.periodTo)} · ${c.documents.length} ${c.documents.length === 1 ? 'document' : 'documents'}`}</p>
            <p className="text-xs text-[var(--bkc-muted)]">Recorded {formatIndiaDate(c.recordedAt, { withTime: true })} by {c.makerName || `staff member ${c.makerUserId}`}: {c.makerNote}</p>
            {c.decidedAt && <p className="text-xs text-[var(--bkc-muted)]">{c.status === 'CONFIRMED' ? 'Confirmed' : 'Returned'} {formatIndiaDate(c.decidedAt, { withTime: true })} by {c.checkerName || `staff member ${c.checkerUserId}`}: {c.checkerNote}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function IncomeCheckPanel({ requestId, participantId, income, documents, viewer, onDone, onOpened }: { requestId?: string; participantId?: string; income: any; documents: ReviewDocument[]; viewer: any; onDone: (message: string) => void; onOpened: () => void }) {
  const pending = income.checks.find((c: any) => c.status === 'PENDING_CHECK');
  return (
    <Card className="space-y-4 p-5" id="income">
      <h2 className="text-base font-semibold text-[var(--bkc-ink)]">Income</h2>
      <IncomeFigures income={income} />
      {!income.schemaReady ? (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Income checks need a database update (migration 077). Until then no income can be marked as checked.</p>
      ) : pending ? (
        <ConfirmIncome check={pending} documents={documents} viewer={viewer} onDone={onDone} onOpened={onOpened} />
      ) : !income.verified && viewer.canRecordIncome ? (
        <RecordIncomeForm requestId={requestId} participantId={participantId} documents={documents} onDone={onDone} />
      ) : income.verified && viewer.canRecordIncome ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-[var(--bkc-primary)]">Check the income again</summary>
          <div className="mt-3"><RecordIncomeForm requestId={requestId} participantId={participantId} documents={documents} onDone={onDone} /></div>
        </details>
      ) : null}
      <IncomeCheckHistory checks={income.checks.filter((c: any) => c.status !== 'PENDING_CHECK')} />
    </Card>
  );
}
