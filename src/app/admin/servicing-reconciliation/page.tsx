'use client';

// Phase 82 (K1): staff screen for the repayment reconciliation APIs, which had no screen.
//
// Page gate (page-access.ts): the roles GET /api/v1/servicing/reconciliation/cases admits.
// Each section is shown only to the roles its own API admits; the server checks again.
// Sandbox data only: nothing here moves money.

import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  StaffCode,
} from '@/components/admin/AdminComponents';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffGet, staffPost, useStaffViewer, viewerHasRole, StaffApiError } from '@/components/admin/useStaffRole';
import { formatInrFromPaise, formatIndiaDate, humanizeCode } from '@/lib/ui/format';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';

// Exact role lists copied from each route's requireExactRole call.
const RUN_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'] as const; // reconciliation/run (also SYSTEM)
const BATCH_ROLES = ['OPERATIONS', 'ADMIN'] as const; // reconciliation (also SYSTEM)
const REVIEW_ROLES = ['OPERATIONS_CHECKER', 'ADMIN'] as const; // cases/[id]/review, chronology-resolve
const VERIFY_ROLES = ['OPERATIONS_CHECKER', 'ADMIN', 'COMPLIANCE'] as const; // cases/[id]/verify-evidence

type Err = { msg: string; forbidden: boolean } | null;
const toErr = (e: unknown): Err => ({
  msg: e instanceof Error ? e.message : 'Request failed',
  forbidden: e instanceof StaffApiError ? e.forbidden : false,
});

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="p-5 space-y-3">
      <div>
        <h2 className="text-base font-semibold text-[var(--bkc-ink)]">{title}</h2>
        {description && <p className="text-sm text-[var(--bkc-muted)]">{description}</p>}
      </div>
      {children}
    </Card>
  );
}

function Notice({ kind, text }: { kind: 'ok' | 'err'; text: string }) {
  return (
    <p className={`text-sm rounded-lg p-2 ${kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{text}</p>
  );
}

const inputCls = 'mt-1 w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2 text-sm text-[var(--bkc-ink)]';

export default function ServicingReconciliationPage() {
  const viewer = useStaffViewer();

  // ── Repayment check run ──────────────────────────────────────────────
  const [runBusy, setRunBusy] = useState(false);
  const [runResult, setRunResult] = useState<any>(null);
  const [runErr, setRunErr] = useState<Err>(null);
  const runCheck = async () => {
    setRunBusy(true);
    setRunErr(null);
    try {
      const j = await staffPost('/api/v1/servicing/reconciliation/run', {});
      setRunResult(j.data);
    } catch (e) {
      setRunErr(toErr(e));
    } finally {
      setRunBusy(false);
    }
  };

  // ── Daily 5-way batches ──────────────────────────────────────────────
  const canBatches = viewerHasRole(viewer, BATCH_ROLES);
  const [batches, setBatches] = useState<any[] | null>(null);
  const [batchErr, setBatchErr] = useState<Err>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDate, setBatchDate] = useState('');
  const loadBatchesRequest = useCallback(() => {
    staffGet('/api/v1/servicing/reconciliation')
      .then((j) => {
        setBatchErr(null);
        setBatches(Array.isArray(j.data) ? j.data : []);
      })
      .catch((e) => setBatchErr(toErr(e)));
  }, []);
  const loadBatches = useCallback(() => {
    setBatchErr(null);
    loadBatchesRequest();
  }, [loadBatchesRequest]);
  useEffect(() => {
    if (canBatches) loadBatchesRequest();
  }, [canBatches, loadBatchesRequest]);
  const runBatch = async () => {
    setBatchBusy(true);
    setBatchErr(null);
    try {
      await staffPost('/api/v1/servicing/reconciliation', batchDate ? { reconciliationDate: batchDate } : {});
      loadBatches();
    } catch (e) {
      setBatchErr(toErr(e));
    } finally {
      setBatchBusy(false);
    }
  };

  // ── Case lookup ──────────────────────────────────────────────────────
  const [lookupKind, setLookupKind] = useState<'caseId' | 'installmentId'>('caseId');
  const [lookupValue, setLookupValue] = useState('');
  const [caseList, setCaseList] = useState<any[] | null>(null);
  const [caseDetail, setCaseDetail] = useState<{ caseRecord: any; events: any[] } | null>(null);
  const [caseErr, setCaseErr] = useState<Err>(null);
  const [caseLoading, setCaseLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const openCase = useCallback(async (caseId: string) => {
    setCaseLoading(true);
    setCaseErr(null);
    try {
      const j = await staffGet(`/api/v1/servicing/reconciliation/cases?caseId=${encodeURIComponent(caseId)}`);
      setCaseDetail(j.data);
    } catch (e) {
      setCaseErr(toErr(e));
      setCaseDetail(null);
    } finally {
      setCaseLoading(false);
    }
  }, []);

  const lookup = async () => {
    const v = lookupValue.trim();
    if (!/^\d+$/.test(v)) {
      setCaseErr({ msg: 'Enter a number (the case or instalment reference).', forbidden: false });
      return;
    }
    setActionMsg(null);
    setCaseList(null);
    setCaseDetail(null);
    if (lookupKind === 'caseId') {
      await openCase(v);
      return;
    }
    setCaseLoading(true);
    setCaseErr(null);
    try {
      const j = await staffGet(`/api/v1/servicing/reconciliation/cases?installmentId=${encodeURIComponent(v)}`);
      setCaseList(Array.isArray(j.data) ? j.data : []);
    } catch (e) {
      setCaseErr(toErr(e));
    } finally {
      setCaseLoading(false);
    }
  };

  const reviewCase = async (decision: string, note: string) => {
    if (!caseDetail) return;
    setActionBusy(true);
    setActionMsg(null);
    try {
      const id = String(caseDetail.caseRecord.id);
      const j = await staffPost(`/api/v1/servicing/reconciliation/cases/${encodeURIComponent(id)}/review`, {
        decision,
        reviewNotes: note,
        rejectionReason: decision === 'REJECT' ? note : undefined,
      });
      setActionMsg({ kind: 'ok', text: j.message || 'Decision recorded.' });
      await openCase(id);
    } catch (e) {
      setActionMsg({ kind: 'err', text: toErr(e)!.msg });
    } finally {
      setActionBusy(false);
    }
  };

  const verifyEvent = async (eventId: string, decision: string, note: string) => {
    if (!caseDetail) return;
    setActionBusy(true);
    setActionMsg(null);
    try {
      const id = String(caseDetail.caseRecord.id);
      const j = await staffPost(`/api/v1/servicing/reconciliation/cases/${encodeURIComponent(id)}/verify-evidence`, {
        eventId,
        decision,
        verificationReason: note,
      });
      setActionMsg({ kind: 'ok', text: j.message || 'Evidence decision recorded.' });
      await openCase(id);
    } catch (e) {
      setActionMsg({ kind: 'err', text: toErr(e)!.msg });
    } finally {
      setActionBusy(false);
    }
  };

  // ── Chronology resolve ───────────────────────────────────────────────
  const [chrInstallment, setChrInstallment] = useState('');
  const [chrProof, setChrProof] = useState('');
  const [chrMsg, setChrMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [chrBusy, setChrBusy] = useState(false);
  const resolveChronology = async (_choice: string, note: string) => {
    if (!/^\d+$/.test(chrInstallment.trim()) || chrProof.trim().length < 3) {
      setChrMsg({ kind: 'err', text: 'Enter the instalment number and the settlement proof reference.' });
      return;
    }
    setChrBusy(true);
    setChrMsg(null);
    try {
      const j = await staffPost('/api/v1/servicing/reconciliation/chronology-resolve', {
        installmentId: chrInstallment.trim(),
        settlementProofReference: chrProof.trim(),
        resolutionNotes: note,
      });
      setChrMsg({ kind: 'ok', text: j.message || 'Payment order recorded.' });
    } catch (e) {
      setChrMsg({ kind: 'err', text: toErr(e)!.msg });
    } finally {
      setChrBusy(false);
    }
  };

  if (!viewer) {
    return (
      <div className="space-y-6">
        <AdminPageHeader title="Repayment reconciliation" breadcrumbs={[{ label: 'Repayment reconciliation' }]} />
        <AdminLoadingSkeleton />
      </div>
    );
  }

  const c = caseDetail?.caseRecord;
  const caseOpenForReview = c && String(c.status).toUpperCase() === 'SUBMITTED';

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Repayment reconciliation"
        description="Check that repayment records agree, look up correction cases, and approve or reject them. A case needs a different person to approve it than the one who raised it. Sandbox records only; nothing here moves money."
        breadcrumbs={[{ label: 'Repayment reconciliation' }]}
      />

      {viewerHasRole(viewer, RUN_ROLES) && (
        <Section title="Run a repayment check" description="Compares every repayment schedule with its instalments and payments and lists anything that does not agree.">
          <Button onClick={runCheck} isLoading={runBusy} disabled={runBusy}>Run check now</Button>
          {runErr && <AdminErrorState title="The check did not run" message={runErr.msg} forbidden={runErr.forbidden} />}
          {runResult?.run && (
            <div className="space-y-2 text-sm">
              <p>
                Checked {runResult.run.total_schedules_checked} schedules and {runResult.run.total_installments_checked} instalments on{' '}
                {formatIndiaDate(runResult.run.created_at, { withTime: true })}. Found {runResult.run.total_exceptions_found} problem(s).
              </p>
              <span className="font-mono text-xs text-[var(--bkc-muted)] break-all">{runResult.run.run_uuid}</span>
              {Array.isArray(runResult.exceptions) && runResult.exceptions.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[var(--bkc-muted)]"><th className="py-1 pr-3">Problem</th><th className="pr-3">Severity</th><th className="pr-3">Loan / instalment</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {runResult.exceptions.map((x: any, i: number) => (
                        <tr key={i} className="border-t border-[var(--bkc-rule)] align-top">
                          <td className="py-1 pr-3">{x.description || humanizeCode(x.exception_type)}<div><StaffCode code={x.exception_type} /></div></td>
                          <td className="pr-3 whitespace-nowrap">{humanizeCode(x.severity)}</td>
                          <td className="pr-3 whitespace-nowrap">{x.agreement_id ?? '—'} / {x.installment_id ?? '—'}</td>
                          <td className="whitespace-nowrap"><AdminStatusBadge status={x.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </Section>
      )}

      {canBatches && (
        <Section title="Daily five-way balance" description="Collections received, principal and interest allocated, and amounts paid to lenders for a day must add up.">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-[var(--bkc-muted)]">
              Date (optional)
              <input type="date" value={batchDate} onChange={(e) => setBatchDate(e.target.value)} className={inputCls} />
            </label>
            <Button variant="secondary" onClick={runBatch} isLoading={batchBusy} disabled={batchBusy}>Run daily balance</Button>
          </div>
          {batchErr && <AdminErrorState title="Couldn't load the daily balances" message={batchErr.msg} forbidden={batchErr.forbidden} onRetry={loadBatches} />}
          {batches === null && !batchErr && <AdminLoadingSkeleton />}
          {batches && batches.length === 0 && <AdminEmptyState title="No daily balances yet" description="Run the daily balance to create the first one." />}
          {batches && batches.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[var(--bkc-muted)]"><th className="py-1 pr-3">Day</th><th className="pr-3">Collected</th><th className="pr-3">Principal</th><th className="pr-3">Interest</th><th className="pr-3">Paid to lenders</th><th>Result</th></tr>
                </thead>
                <tbody>
                  {batches.map((b: any) => (
                    <tr key={String(b.id)} className="border-t border-[var(--bkc-rule)]">
                      <td className="py-1 pr-3 whitespace-nowrap">{formatIndiaDate(b.reconciliation_date)}</td>
                      <td className="pr-3 whitespace-nowrap">{formatInrFromPaise(b.total_collections_verified_paise, { always: true })}</td>
                      <td className="pr-3 whitespace-nowrap">{formatInrFromPaise(b.total_allocated_principal_paise, { always: true })}</td>
                      <td className="pr-3 whitespace-nowrap">{formatInrFromPaise(b.total_allocated_interest_paise, { always: true })}</td>
                      <td className="pr-3 whitespace-nowrap">{formatInrFromPaise(b.total_lender_disbursed_paise, { always: true })}</td>
                      <td className="whitespace-nowrap">
                        <AdminStatusBadge status={b.status} />
                        {Number(b.discrepancy_count) > 0 && <div className="text-xs text-rose-700">{b.discrepancy_count} difference(s)</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}

      <Section title="Find a correction case" description="Look up a payment-order correction case by its number, or list the cases for one instalment.">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-[var(--bkc-muted)]">
            Look up by
            <select value={lookupKind} onChange={(e) => setLookupKind(e.target.value as 'caseId' | 'installmentId')} className={inputCls}>
              <option value="caseId">Case number</option>
              <option value="installmentId">Instalment number</option>
            </select>
          </label>
          <label className="text-xs text-[var(--bkc-muted)]">
            Number
            <input value={lookupValue} onChange={(e) => setLookupValue(e.target.value)} inputMode="numeric" className={inputCls} />
          </label>
          <Button variant="secondary" onClick={lookup} isLoading={caseLoading} disabled={caseLoading}>Look up</Button>
        </div>
        {caseErr && <AdminErrorState title="Couldn't load the case" message={caseErr.msg} forbidden={caseErr.forbidden} />}
        {caseList && caseList.length === 0 && <AdminEmptyState title="No cases for this instalment" description="Nobody has raised a correction case for it." />}
        {caseList && caseList.length > 0 && (
          <ul className="divide-y divide-[var(--bkc-rule)] text-sm">
            {caseList.map((k: any) => (
              <li key={String(k.id)} className="py-2 flex items-center justify-between gap-2">
                <span>
                  Case {String(k.id)} · raised {formatIndiaDate(k.submitted_at)} <AdminStatusBadge status={k.status} />
                </span>
                <Button size="sm" variant="outline" onClick={() => openCase(String(k.id))}>Open</Button>
              </li>
            ))}
          </ul>
        )}

        {c && (
          <div className="space-y-4 border-t border-[var(--bkc-rule)] pt-4">
            <div className="text-sm space-y-1">
              <div className="flex items-center gap-2"><strong>Case {String(c.id)}</strong> <AdminStatusBadge status={c.status} /></div>
              <span className="font-mono text-xs text-[var(--bkc-muted)] break-all">{c.case_uuid}</span>
              <p>Loan agreement {String(c.agreement_id)}, instalment {String(c.installment_id)}. Version {c.case_version}.</p>
              <p>Reason: {c.reconciliation_reason}</p>
              <p>Raised by {humanizeCode(c.submitted_by_role)} on {formatIndiaDate(c.submitted_at, { withTime: true })}.</p>
              {c.reviewed_at && (
                <p>Reviewed by {humanizeCode(c.reviewed_by_role)} on {formatIndiaDate(c.reviewed_at, { withTime: true })}: {c.review_notes || c.rejection_reason}</p>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold">Payment evidence in this case</h3>
              {(caseDetail?.events || []).length === 0 && <p className="text-sm text-[var(--bkc-muted)]">No events.</p>}
              <ul className="space-y-3 mt-2">
                {(caseDetail?.events || []).map((ev: any) => (
                  <li key={String(ev.id)} className="rounded-lg border border-[var(--bkc-rule)] p-3 text-sm space-y-1">
                    <div className="flex items-center gap-2">
                      Payment {String(ev.payment_event_id)}: position {ev.reconstructed_sequence_number} → {ev.proposed_sequence_number}
                      <AdminStatusBadge status={ev.evidence_verification_status} />
                    </div>
                    <p>{humanizeCode(ev.evidence_source_type)} · {ev.evidence_notes || 'No notes'}</p>
                    <span className="font-mono text-xs text-[var(--bkc-muted)] break-all">{ev.evidence_reference}</span>
                    {ev.verification_reason && <p className="text-[var(--bkc-muted)]">Decision note: {ev.verification_reason}</p>}
                    {viewerHasRole(viewer, VERIFY_ROLES) && String(ev.evidence_verification_status).toUpperCase() === 'PENDING_VERIFICATION' &&
                      ['DRAFT', 'SUBMITTED'].includes(String(c.status).toUpperCase()) && (
                      <StaffNoteAction
                        label="Why are you accepting or rejecting this evidence?"
                        busy={actionBusy}
                        choices={[
                          { value: 'VERIFY', label: 'Evidence checks out' },
                          { value: 'REJECT', label: 'Reject evidence', variant: 'destructive' },
                        ]}
                        onRun={(d, n) => verifyEvent(String(ev.id), d, n)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>

            {viewerHasRole(viewer, REVIEW_ROLES) && caseOpenForReview && (
              <div className="rounded-lg border border-[var(--bkc-rule)] p-3">
                <h3 className="text-sm font-semibold mb-2">Checker decision</h3>
                <StaffNoteAction
                  label={`Review note (at least ${MIN_REVIEW_NOTE_LENGTH} characters)`}
                  busy={actionBusy}
                  choices={[
                    { value: 'APPROVE', label: 'Approve case' },
                    { value: 'REJECT', label: 'Reject case', variant: 'destructive' },
                  ]}
                  onRun={reviewCase}
                />
                <p className="mt-2 text-xs text-[var(--bkc-muted)]">The server refuses approval by the person who raised the case.</p>
              </div>
            )}
            {actionMsg && <Notice kind={actionMsg.kind} text={actionMsg.text} />}
          </div>
        )}
      </Section>

      {viewerHasRole(viewer, REVIEW_ROLES) && (
        <Section
          title="Record the correct payment order"
          description="When old payments were recorded in the wrong order, record the order the bank statement proves. Checker or admin only."
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-[var(--bkc-muted)]">
              Instalment number
              <input value={chrInstallment} onChange={(e) => setChrInstallment(e.target.value)} inputMode="numeric" className={inputCls} />
            </label>
            <label className="text-xs text-[var(--bkc-muted)]">
              Settlement proof reference
              <input value={chrProof} onChange={(e) => setChrProof(e.target.value)} className={inputCls} />
            </label>
          </div>
          <StaffNoteAction label="Resolution note" busy={chrBusy} choices={[{ value: 'RESOLVE', label: 'Record payment order' }]} onRun={resolveChronology} />
          {chrMsg && <Notice kind={chrMsg.kind} text={chrMsg.text} />}
        </Section>
      )}

      <p className="text-xs text-[var(--bkc-muted)]">
        Raising a new correction case needs evidence files and their fingerprints; it is still done through the API by the operations maker.
      </p>
    </div>
  );
}
