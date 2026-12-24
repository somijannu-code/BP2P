'use client';

// Phase 82 (K1): staff screen for overdue loan cases, their servicing notes and evidence.
//
// APIs: GET /api/v1/servicing/operations/dashboard (page gate: its exact roles),
//       POST /api/v1/servicing/notes (same staff roles),
//       GET /api/v1/servicing/evidence?agreementId= (VIEW_SERVICING_OVERSIGHT or VIEW_DOCUMENT_VAULT).
// Saved notes are listed from GET /api/v1/servicing/notes?caseId=… (newest first).
// Sandbox data only.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge, AdminStatCard } from '@/components/admin/AdminComponents';
import { FollowUpPanel, PromiseBadge } from '@/components/admin/collections/FollowUpPanel';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Notice, RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffGet, staffPost, useStaffViewer, viewerHasRole } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';
import { DPD_BUCKET_LABELS, LISTS } from '@/lib/admin/lists/meta';
import { PaymentHelpFlag } from '@/components/admin/PaymentHelpFlag';
import { recordLinks } from '@/lib/admin/record-links';
import { formatInrFromPaise, formatIndiaDate, formatPersonName, humanizeCode } from '@/lib/ui/format';

const NOTE_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'] as const; // servicing/notes (also SYSTEM)
const EVIDENCE_PERMISSIONS = ['VIEW_SERVICING_OVERSIGHT', 'VIEW_DOCUMENT_VAULT'] as const; // servicing/evidence GET
// Contacts and promises go in the follow-up log above, which checks contact hours and tracks each promise.
const NOTE_TYPES = ['NOTE', 'CASE_ESCALATION', 'RESOLUTION_NOTE'];


function NotesAndEvidence({ c, canNote, canEvidence }: { c: any; canNote: boolean; canEvidence: boolean }) {
  const [noteType, setNoteType] = useState('NOTE');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Array<{ type: string; text: string; at: string }>>([]);
  const [noteErr, setNoteErr] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<any[] | null>(null);
  const [evErr, setEvErr] = useState<string | null>(null);

  const addNote = async (_c: string, note: string) => {
    setBusy(true);
    setNoteErr(null);
    try {
      await staffPost('/api/v1/servicing/notes', {
        caseId: c.id,
        agreementId: c.agreementId,
        actionType: noteType,
        notes: note,
      });
      setSaved((s) => [{ type: noteType, text: note, at: new Date().toISOString() }, ...s]);
    } catch (e) {
      setNoteErr(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!canNote) return;
    let alive = true;
    staffGet(`/api/v1/servicing/notes?caseId=${encodeURIComponent(c.id)}`)
      .then((j) => {
        if (!alive) return;
        const rows = Array.isArray(j.data) ? j.data : [];
        setSaved(rows.map((n: any) => ({ type: String(n.actionType), text: String(n.notes), at: String(n.createdAt) })));
      })
      .catch((e) => alive && setNoteErr(e instanceof Error ? e.message : 'Could not load notes'));
    return () => { alive = false; };
  }, [c.id, canNote]);

  const loadEvidence = async () => {
    setEvErr(null);
    try {
      const j = await staffGet(`/api/v1/servicing/evidence?agreementId=${encodeURIComponent(c.agreementId)}&limit=50`);
      setEvidence(Array.isArray(j.items) ? j.items : []);
    } catch (e) {
      setEvErr(e instanceof Error ? e.message : 'Request failed');
    }
  };

  return (
    <div className="grid gap-6 border-t border-[var(--bkc-rule)] pt-4 lg:grid-cols-2">
      {canNote && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Case notes for colleagues</h3>
          <div className="max-w-xs">
            <label htmlFor={`note-type-${c.id}`} className="block text-xs font-medium text-[var(--bkc-muted)]">Kind of note</label>
            <SelectField id={`note-type-${c.id}`} aria-label="Kind of note" size="sm" className="mt-1" value={noteType} onValueChange={setNoteType} options={NOTE_TYPES.map((t) => ({ value: t, label: humanizeCode(t) }))} />
          </div>
          <StaffNoteAction label="Note" busy={busy} choices={[{ value: 'SAVE', label: 'Save note' }]} onRun={addNote} />
          {noteErr && <p className="text-sm text-rose-700">{noteErr}</p>}
          {saved.length > 0 && (
            <ul className="text-sm space-y-1">
              {saved.map((n, i) => (
                <li key={i} className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2.5"><Sub>{humanizeCode(n.type)} · {formatIndiaDate(n.at, { withTime: true })}</Sub><span className="whitespace-pre-wrap break-words">{n.text}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}
      {canEvidence && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Payment evidence on this loan</h3>
            <Button size="sm" variant="outline" onClick={loadEvidence}>{evidence ? 'Refresh' : 'Show'}</Button>
          </div>
          {evErr && <p className="text-sm text-rose-700">{evErr}</p>}
          {evidence && evidence.length === 0 && <p className="text-sm text-[var(--bkc-muted)]">No evidence uploaded for this loan.</p>}
          {evidence && evidence.length > 0 && (
            <ul className="text-sm divide-y divide-[var(--bkc-rule)]">
              {evidence.map((ev: any) => (
                <li key={ev.objectUuid || ev.id} className="py-1 flex flex-wrap gap-2 items-center">
                  <span>{ev.fileName}</span>
                  <span className="text-[var(--bkc-muted)]">instalment {String(ev.installmentId)} · version {ev.version} · {formatIndiaDate(ev.uploadedAt, { withTime: true })}</span>
                  {ev.isTampered && <AdminStatusBadge status="TAMPERED" />}
                  {ev.isLegalHold && <AdminStatusBadge status="LEGAL_HOLD" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function OverdueCases() {
  const viewer = useStaffViewer();
  const list = useAdminList(LISTS.overdue, '/api/v1/servicing/cases', 'cases');
  const [totals, setTotals] = useState<any>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const loadTotals = useCallback(() => {
    staffGet('/api/v1/servicing/operations/dashboard').then((j) => setTotals(j.data)).catch(() => setTotals(null));
  }, []);
  useEffect(loadTotals, [loadTotals]);

  const canNote = viewerHasRole(viewer, NOTE_ROLES);
  const canEvidence = Boolean(viewer && EVIDENCE_PERMISSIONS.some((p) => viewer.permissions.includes(p)));
  const s = totals?.summary;
  const mine = list.value('who') === 'ME';

  const columns: ListColumn<any>[] = [
    { key: 'loan', header: 'Loan', cell: (c) => (<>
      <RecordLink href={recordLinks.borrower(c.borrowerId)}>{formatPersonName(c.borrowerName) || `Customer ${c.borrowerId}`}</RecordLink>
      <Sub>{c.agreementNumber}</Sub>
      <PaymentHelpFlag agreementId={c.agreementId} compact />
    </>) },
    { key: 'late', header: 'How late', sort: 'late', cell: (c) => (<><div className="whitespace-nowrap font-semibold">{c.dpd} {c.dpd === 1 ? 'day' : 'days'}</div><Sub className="whitespace-nowrap">{DPD_BUCKET_LABELS[c.dpdBucket]}</Sub></>) },
    { key: 'amount', header: 'Overdue', sort: 'amount', align: 'right', cell: (c) => (<><Rupees paise={c.overduePaise} className="font-semibold" />{c.oldestUnpaid && <Sub className="whitespace-nowrap">since {formatIndiaDate(c.oldestUnpaid)}</Sub>}</>) },
    { key: 'contact', header: 'Last contact', cell: (c) => (c.lastContact ? <><div>{c.lastContact.outcome}</div><Sub className="whitespace-nowrap">{formatIndiaDate(c.lastContact.at, { withTime: true })}</Sub></> : <Sub>None yet</Sub>) },
    { key: 'promise', header: 'Latest promise', cell: (c) => (c.promise ? <><PromiseBadge state={c.promise.state} /><Sub className="mt-1 whitespace-nowrap">{formatInrFromPaise(c.promise.amountPaise)} by {formatIndiaDate(c.promise.date)}</Sub></> : <Sub>None</Sub>) },
    { key: 'next', header: 'Next action', sort: 'nextAction', cell: (c) => <When at={c.nextActionDate} /> },
    { key: 'who', header: 'Assigned to', cell: (c) => c.assignedTo?.label || <Sub>Nobody</Sub> },
    { key: 'case', header: 'Case', cell: (c) => <AdminStatusBadge status={c.caseStatus} /> },
    { key: 'open', header: 'Follow up', align: 'right', action: true, cell: (c) => <Button size="sm" variant="outline" className="whitespace-nowrap" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>{openId === c.id ? 'Close' : 'Open'}</Button> },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Overdue loan cases"
        description="Loans that are behind on repayments. Log each contact with the borrower, note what they promised, and see whether they paid. The platform does not call or message anyone from here."
        breadcrumbs={[{ label: 'Overdue loan cases' }]}
      />
      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <AdminStatCard label="Loans being repaid" value={s.totalActiveSchedules} />
          <AdminStatCard label="Overdue amount" value={formatInrFromPaise(s.totalOverduePaise, { always: true })} highlight={Number(s.totalOverduePaise) > 0} />
          <AdminStatCard label="Repaid so far (simulated)" value={formatInrFromPaise(s.totalPaidPaise, { always: true })} />
          <AdminStatCard label="Open record problems" value={s.totalOpenExceptions} href="/admin/servicing-reconciliation" />
        </div>
      )}
      {list.data && !list.data.followUpsReady && <Notice>Logging contacts and promises needs a database update (migration 082). The list of overdue loans works without it.</Notice>}
      <ListToolbar list={list}>
        <Button size="sm" variant={mine ? 'primary' : 'outline'} aria-pressed={mine} onClick={() => list.set({ who: mine ? null : 'ME' })}>My cases</Button>
        <AdminCsvExportButton kind="overdue-loans" {...list.exportProps} />
      </ListToolbar>
      <ListTable list={list} columns={columns} rowKey={(c) => c.id} empty={{ title: 'No overdue loans', description: 'Every active loan is up to date.' }}
        expanded={(c) => (openId === c.id ? (
          <FollowUpPanel caseId={c.id} staff={list.data?.staff || []} viewerUserId={list.data?.viewerUserId || ''} onChanged={list.reload}>
            {(canNote || canEvidence) && <NotesAndEvidence c={c} canNote={canNote} canEvidence={canEvidence} />}
          </FollowUpPanel>
        ) : null)} />
      <ListPager list={list} />
    </div>
  );
}

export default function ServicingCasesPage() {
  return <ListPage><OverdueCases /></ListPage>;
}
