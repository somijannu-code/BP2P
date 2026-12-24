'use client';

// Phase 91: the complaints report for the Board (NBFC-P2P Directions 2025, paras 49 and 51). Counts and times only.
// It never says the Board has reviewed anything: a review appears only when someone enters the meeting and its reference.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminLabel, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { CaseAction, NeedsMigration080 } from '@/components/admin/CaseKit';
import { ActionNotice, inputCls } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet, staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate } from '@/lib/ui/format';

const TYPES = [['borrowers', 'Borrowers'], ['lenders', 'Lenders'], ['others', 'Others'], ['total', 'Total']] as const;
const COLS = [['outstandingAtStart', 'Open at start'], ['received', 'Received'], ['reopened', 'Reopened'], ['disposed', 'Resolved'], ['outstandingAtEnd', 'Open at end']] as const;

function todayIndia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
/** The quarter `back` quarters before the current one. */
function quarter(today: string, back: number): { from: string; to: string } {
  const start = Number(today.slice(0, 4)) * 4 + Math.floor((Number(today.slice(5, 7)) - 1) / 3) - back;
  const first = new Date(Date.UTC(Math.floor(start / 4), (start % 4) * 3, 1));
  const last = new Date(Date.UTC(Math.floor(start / 4), (start % 4) * 3 + 3, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}
const n1 = (v: number | null, unit: string) => (v === null ? 'Not available' : `${v} ${unit}${v === 1 ? '' : 's'}`);

function toCsv(r: any, notes: any[]): string {
  const rows: Array<Array<string | number>> = [['Section', 'Item', 'Value']];
  for (const [k, label] of TYPES) for (const [c, name] of COLS) rows.push(['By customer type', `${label}: ${name.toLowerCase()}`, r.byCustomerType[k][c]]);
  for (const c of r.byCategory) rows.push(['By category', `${adminLabel(c.category)}: received`, c.received], ['By category', `${adminLabel(c.category)}: reopened`, c.reopened], ['By category', `${adminLabel(c.category)}: resolved`, c.resolved], ['By category', `${adminLabel(c.category)}: open at end`, c.outstandingAtEnd]);
  rows.push(['Time to acknowledge', 'Median hours', r.acknowledgement.median ?? ''], ['Time to acknowledge', 'Longest hours', r.acknowledgement.longest ?? ''], ['Time to acknowledge', 'Later than 48 hours', r.acknowledgement.late], ['Time to acknowledge', 'Not yet acknowledged', r.acknowledgement.notYetAcknowledged], ['Time to acknowledge', 'Time not recorded', r.acknowledgement.notRecorded]);
  rows.push(['Time to resolve', 'Median days', r.resolution.median ?? ''], ['Time to resolve', 'Longest days', r.resolution.longest ?? ''], ['Beyond one month', 'Resolved late in the period', r.resolution.beyondOneMonth], ['Beyond one month', 'Still open at the end', r.openBeyondOneMonth]);
  rows.push(['Customer said', 'Satisfied', r.feedback.satisfied], ['Customer said', 'Not satisfied', r.feedback.notSatisfied], ['Customer said', 'No answer', r.feedback.noAnswer]);
  for (const n of notes) rows.push([n.kind === 'BOARD_REVIEW' ? 'Board review recorded' : 'Fair Practices Code observation', `${n.author}, ${n.at.slice(0, 10)} (period ${n.periodFrom} to ${n.periodTo})`, n.kind === 'BOARD_REVIEW' ? `Meeting ${n.meetingDate}, ${n.meetingReference}${n.note ? `: ${n.note}` : ''}` : n.note]);
  const head = [`Complaints report ${r.period.from} to ${r.period.to}${r.period.complete ? '' : ` (figures to ${r.period.asOn}, not final)`}; sandbox data`];
  // A leading = + - @ would run as a formula in a spreadsheet.
  const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@\t])/, "'$1").replace(/"/g, '""')}"`;
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><dt className="text-sm text-[var(--bkc-muted)]">{label}</dt><dd className="text-base font-semibold text-[var(--bkc-ink)]">{value}</dd></div>;
}

export default function ComplaintReportPage() {
  const today = useMemo(() => todayIndia(), []);
  const [range, setRange] = useState(() => quarter(today, 0));
  const [typed, setTyped] = useState(range);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [meeting, setMeeting] = useState({ date: '', reference: '' });
  const load = useCallback(() => {
    staffGet(`/api/v1/admin/complaint-report?from=${range.from}&to=${range.to}`).then((d) => { setData(d); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, [range]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const choose = (r: { from: string; to: string }) => { setTyped(r); setRange(r); setNotice(null); };
  const save = async (body: Record<string, unknown>, done: string) => {
    setNotice(null);
    try { await staffPost('/api/v1/admin/complaint-report', { ...range, ...body }); setNotice({ ok: true, text: done }); load(); return true; }
    catch (e) { setNotice({ ok: false, text: friendlyErrorMessage(e) }); return false; }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(data.report, data.notes)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `complaints-report-${range.from}-to-${range.to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const r = data?.report;
  const observations = (data?.notes || []).filter((n: any) => n.kind === 'FAIR_PRACTICES');
  const reviews = (data?.notes || []).filter((n: any) => n.kind === 'BOARD_REVIEW');
  const td = 'py-1.5 pr-5';
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Complaints report for the Board" description="Complaints received, resolved and still open in a period, how long they took, and what Compliance observed about the Fair Practices Code (RBI P2P Directions 2025, paras 49 and 51). Counts only, no names." breadcrumbs={[{ label: 'Complaints report' }]} />
      <Card className="p-4 print:hidden">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); choose(typed); }}>
          <label className="block text-sm font-medium text-[var(--bkc-body)]">From<input type="date" required value={typed.from} max={today} onChange={(e) => setTyped({ ...typed, from: e.target.value })} className={inputCls} /></label>
          <label className="block text-sm font-medium text-[var(--bkc-body)]">To<input type="date" required value={typed.to} onChange={(e) => setTyped({ ...typed, to: e.target.value })} className={inputCls} /></label>
          <Button type="submit">Show</Button>
          <Button type="button" variant="outline" onClick={() => choose(quarter(today, 0))}>This quarter</Button>
          <Button type="button" variant="outline" onClick={() => choose(quarter(today, 1))}>Last quarter</Button>
          <Button type="button" variant="outline" disabled={!data} onClick={download}>Download CSV</Button>
          <Button type="button" variant="outline" disabled={!data} onClick={() => window.print()}>Print</Button>
        </form>
      </Card>
      {error && <AdminErrorState title="Couldn't build the report" message={error.msg} forbidden={error.forbidden} onRetry={load} />}
      {!error && !data && <AdminLoadingSkeleton />}
      {!error && r && (
        <>
          <p className="text-sm text-[var(--bkc-body)]"><strong>{formatIndiaDate(r.period.from)} to {formatIndiaDate(r.period.to)}</strong>{r.period.complete ? '' : `. This period is not over: figures are up to ${formatIndiaDate(r.period.asOn)}.`} Sandbox data.</p>
          {!r.schemaReady && <NeedsMigration080 />}
          <Card className="space-y-2 overflow-x-auto p-5">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">By customer type</h2>
            <table className="text-sm">
              <thead><tr className="text-left text-[var(--bkc-muted)]"><th scope="col" className={td}>From</th>{COLS.map(([k, l]) => <th key={k} scope="col" className={td}>{l}</th>)}</tr></thead>
              <tbody>{TYPES.map(([k, l]) => <tr key={k} className={k === 'total' ? 'font-semibold' : ''}><th scope="row" className={`${td} text-left font-[inherit]`}>{l}</th>{COLS.map(([c]) => <td key={c} className={td}>{r.byCustomerType[k][c]}</td>)}</tr>)}</tbody>
            </table>
            <p className="text-xs text-[var(--bkc-muted)]">{r.reconciles ? 'Open at start, plus received and reopened, less resolved, equals open at end.' : 'These figures do not add up. Check the complaint records before using them.'} The same figures as the RBI quarterly return.</p>
          </Card>
          <Card className="space-y-2 overflow-x-auto p-5">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">By what they were about</h2>
            {r.byCategory.length === 0 ? <p className="text-sm text-[var(--bkc-muted)]">No complaints in this period.</p> : (
              <table className="text-sm">
                <thead><tr className="text-left text-[var(--bkc-muted)]"><th scope="col" className={td}>About</th><th scope="col" className={td}>Received</th><th scope="col" className={td}>Reopened</th><th scope="col" className={td}>Resolved</th><th scope="col" className={td}>Open at end</th></tr></thead>
                <tbody>{r.byCategory.map((c: any) => <tr key={c.category}><th scope="row" className={`${td} text-left font-normal`}>{adminLabel(c.category)}</th><td className={td}>{c.received}</td><td className={td}>{c.reopened}</td><td className={td}>{c.resolved}</td><td className={td}>{c.outstandingAtEnd}</td></tr>)}</tbody>
              </table>
            )}
          </Card>
          <Card className="space-y-4 p-5">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">How long they took</h2>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label="Acknowledged: typical (median)" value={n1(r.acknowledgement.median, 'hour')} />
              <Fact label="Acknowledged: longest" value={n1(r.acknowledgement.longest, 'hour')} />
              <Fact label="Acknowledged after 48 hours" value={r.acknowledgement.late} />
              <Fact label="Not acknowledged yet" value={r.acknowledgement.notYetAcknowledged} />
              <Fact label="Resolved: typical (median)" value={n1(r.resolution.median, 'day')} />
              <Fact label="Resolved: longest" value={n1(r.resolution.longest, 'day')} />
              <Fact label="Resolved after one month" value={r.resolution.beyondOneMonth} />
              <Fact label="Still open after one month" value={r.openBeyondOneMonth} />
            </dl>
            <p className="text-xs text-[var(--bkc-muted)]">Resolution time runs from the day we first received the complaint; reopening does not restart it. 48 hours is our own target; one month is the RBI limit.{r.acknowledgement.notRecorded > 0 ? ` For ${r.acknowledgement.notRecorded} complaint${r.acknowledgement.notRecorded === 1 ? '' : 's'} the acknowledgement time was not recorded.` : ''}</p>
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">What customers said about the resolution</h2>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3"><Fact label="Satisfied" value={r.feedback.satisfied} /><Fact label="Not satisfied" value={r.feedback.notSatisfied} /><Fact label="No answer" value={r.feedback.noAnswer} /></dl>
          </Card>
          <ActionNotice notice={notice} />
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">Fair Practices Code: what Compliance observed</h2>
            {observations.length === 0 && <p className="text-sm text-[var(--bkc-muted)]">Nothing has been written for this period.</p>}
            {observations.map((n: any) => (
              <div key={n.id} className="border-l-2 border-[var(--bkc-rule-strong)] pl-3 text-sm">
                <p className="whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{n.note}</p>
                <p className="text-xs text-[var(--bkc-muted)]">{n.author}, {formatIndiaDate(n.at, { withTime: true })} · for {formatIndiaDate(n.periodFrom)} to {formatIndiaDate(n.periodTo)}</p>
              </div>
            ))}
            {data.canWrite && <div className="print:hidden"><CaseAction label="Add an observation" button="Save observation" min={10} hint="In your own words. It is saved with your name and the date and cannot be changed later. At least 10 characters." run={(v) => save({ kind: 'FAIR_PRACTICES', note: v }, 'Observation saved.')} /></div>}
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">Board review</h2>
            {reviews.length === 0 ? <p className="text-sm text-[var(--bkc-body)]">No Board review has been recorded for this period.</p> : reviews.map((n: any) => (
              <p key={n.id} className="break-words text-sm text-[var(--bkc-body)]">Recorded by {n.author} on {formatIndiaDate(n.at)}: meeting on {formatIndiaDate(n.meetingDate)}, reference {n.meetingReference}{n.note ? `. ${n.note}` : ''}</p>
            ))}
            {data.canWrite && (
              <form className="flex flex-wrap items-end gap-3 print:hidden" onSubmit={async (e) => { e.preventDefault(); if (await save({ kind: 'BOARD_REVIEW', meetingDate: meeting.date, meetingReference: meeting.reference }, 'Board review recorded.')) setMeeting({ date: '', reference: '' }); }}>
                <label className="block text-sm font-medium text-[var(--bkc-body)]">Meeting date<input type="date" required max={today} value={meeting.date} onChange={(e) => setMeeting({ ...meeting, date: e.target.value })} className={inputCls} /></label>
                <label className="block text-sm font-medium text-[var(--bkc-body)]">Minutes or agenda reference<input type="text" required minLength={2} maxLength={120} value={meeting.reference} onChange={(e) => setMeeting({ ...meeting, reference: e.target.value })} className={inputCls} /></label>
                <Button type="submit" variant="outline">Record the review</Button>
                <p className="w-full text-xs text-[var(--bkc-muted)]">Record this only after the Board has met. It cannot be changed later.</p>
              </form>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
