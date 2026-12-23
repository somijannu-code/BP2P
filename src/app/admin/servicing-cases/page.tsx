'use client';

// Phase 82 (K1): staff screen for overdue loan cases, their servicing notes and evidence.
//
// APIs: GET /api/v1/servicing/operations/dashboard (page gate: its exact roles),
//       POST /api/v1/servicing/notes (same staff roles),
//       GET /api/v1/servicing/evidence?agreementId= (VIEW_SERVICING_OVERSIGHT or VIEW_DOCUMENT_VAULT).
// Saved notes are listed from GET /api/v1/servicing/notes?caseId=… (newest first).
// Sandbox data only.

import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  AdminStatCard,
  StaffCode,
} from '@/components/admin/AdminComponents';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffGet, staffPost, useStaffViewer, viewerHasRole, StaffApiError } from '@/components/admin/useStaffRole';
import { formatInrFromPaise, formatIndiaDate, humanizeCode } from '@/lib/ui/format';

const NOTE_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'] as const; // servicing/notes (also SYSTEM)
const EVIDENCE_PERMISSIONS = ['VIEW_SERVICING_OVERSIGHT', 'VIEW_DOCUMENT_VAULT'] as const; // servicing/evidence GET
const NOTE_TYPES = ['NOTE', 'CONTACT_ATTEMPT', 'BORROWER_RESPONSE', 'PROMISE_TO_PAY', 'FOLLOW_UP_SCHEDULED', 'CASE_ESCALATION', 'RESOLUTION_NOTE'];

const inputCls = 'mt-1 w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2 text-sm text-[var(--bkc-ink)]';

function CasePanel({ c, canNote, canEvidence }: { c: any; canNote: boolean; canEvidence: boolean }) {
  const [noteType, setNoteType] = useState('NOTE');
  const [followUp, setFollowUp] = useState('');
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
        caseId: String(c.id),
        agreementId: String(c.agreement_id),
        actionType: noteType,
        notes: note,
        followUpDate: followUp || undefined,
      });
      setSaved((s) => [{ type: noteType, text: note, at: new Date().toISOString() }, ...s]);
      setFollowUp('');
    } catch (e) {
      setNoteErr(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!canNote) return;
    let alive = true;
    staffGet(`/api/v1/servicing/notes?caseId=${encodeURIComponent(String(c.id))}`)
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
      const j = await staffGet(`/api/v1/servicing/evidence?agreementId=${encodeURIComponent(String(c.agreement_id))}&limit=50`);
      setEvidence(Array.isArray(j.items) ? j.items : []);
    } catch (e) {
      setEvErr(e instanceof Error ? e.message : 'Request failed');
    }
  };

  return (
    <div className="space-y-4 border-t border-[var(--bkc-rule)] pt-3">
      {canNote && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Add a servicing note</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            <label className="text-xs text-[var(--bkc-muted)]">
              What happened
              <select value={noteType} onChange={(e) => setNoteType(e.target.value)} className={inputCls}>
                {NOTE_TYPES.map((t) => <option key={t} value={t}>{humanizeCode(t)}</option>)}
              </select>
            </label>
            <label className="text-xs text-[var(--bkc-muted)]">
              Follow up on (optional)
              <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} className={inputCls} />
            </label>
          </div>
          <StaffNoteAction label="Note" busy={busy} choices={[{ value: 'SAVE', label: 'Save note' }]} onRun={addNote} />
          {noteErr && <p className="text-sm text-rose-700">{noteErr}</p>}
          {saved.length > 0 && (
            <ul className="text-sm space-y-1">
              {saved.map((n, i) => (
                <li key={i} className="rounded bg-emerald-50 text-emerald-900 p-2">Saved {formatIndiaDate(n.at, { withTime: true })} · {humanizeCode(n.type)}: {n.text}</li>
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

export default function ServicingCasesPage() {
  const viewer = useStaffViewer();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    staffGet('/api/v1/servicing/operations/dashboard')
      .then((j) => {
        setError(null);
        setData(j.data);
      })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  const load = useCallback(() => {
    setError(null);
    loadRequest();
  }, [loadRequest]);
  useEffect(loadRequest, [loadRequest]);

  const canNote = viewerHasRole(viewer, NOTE_ROLES);
  const canEvidence = Boolean(viewer && EVIDENCE_PERMISSIONS.some((p) => viewer.permissions.includes(p)));
  const cases: any[] = Array.isArray(data?.overdueCases) ? data.overdueCases : [];
  const s = data?.summary;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Overdue loan cases"
        description="Loans that are behind on repayments. Record each contact with the borrower and see the payment evidence on the loan. Sandbox records only."
        breadcrumbs={[{ label: 'Overdue loan cases' }]}
      />
      {error && <AdminErrorState title="Couldn't load overdue cases" message={error.msg} forbidden={error.forbidden} onRetry={load} />}
      {!error && !data && <AdminLoadingSkeleton />}
      {s && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <AdminStatCard label="Active schedules" value={s.totalActiveSchedules} />
          <AdminStatCard label="Overdue amount" value={formatInrFromPaise(s.totalOverduePaise, { always: true })} highlight={Number(s.totalOverduePaise) > 0} />
          <AdminStatCard label="Repaid so far" value={formatInrFromPaise(s.totalPaidPaise, { always: true })} />
          <AdminStatCard label="Open record problems" value={s.totalOpenExceptions} href="/admin/servicing-reconciliation" />
        </div>
      )}
      {data && cases.length === 0 && <AdminEmptyState title="No overdue loans" description="Every active loan is up to date." />}
      <div className="space-y-3">
        {cases.map((c) => {
          const id = String(c.id);
          return (
            <Card key={id} className="p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[var(--bkc-ink)]">
                    Loan agreement {String(c.agreement_id)} · {c.current_dpd} day(s) late · {formatInrFromPaise(c.total_overdue_paise, { always: true })} overdue
                  </p>
                  <p className="text-xs text-[var(--bkc-muted)]">
                    Case {id} · borrower {String(c.borrower_id)} · oldest unpaid {formatIndiaDate(c.oldest_unpaid_due_date)} · <StaffCode code={c.dpd_bucket} />
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <AdminStatusBadge status={c.case_status} />
                  {(canNote || canEvidence) && (
                    <Button size="sm" variant="outline" onClick={() => setOpenId(openId === id ? null : id)}>{openId === id ? 'Close' : 'Notes and evidence'}</Button>
                  )}
                </div>
              </div>
              {openId === id && <CasePanel c={c} canNote={canNote} canEvidence={canEvidence} />}
            </Card>
          );
        })}
      </div>
      {data?.simulationNotice && <p className="text-xs text-[var(--bkc-muted)]"><StaffCode code="SIMULATED_SERVICING_DATA" /> No real money moved.</p>}
    </div>
  );
}
