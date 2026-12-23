'use client';

// Phase 82 (K1): staff screen for GET /api/v1/admin/tasks and POST /api/v1/admin/tasks/[id].
//
// These are the manual review tasks the underwriting engine raises for a loan application
// (manual_review_tasks). They are not the loan-request queue on /admin/underwriting.
// Page gate: the roles GET admits. Decisions: the roles POST admits, with a typed note.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  StaffCode,
} from '@/components/admin/AdminComponents';
import { Card } from '@/components/ui/Card';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffGet, staffPost, useStaffViewer, viewerHasRole, StaffApiError } from '@/components/admin/useStaffRole';
import { formatInrFromPaise, formatInr, formatIndiaDate, humanizeCode } from '@/lib/ui/format';

const DECIDE_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER'] as const; // tasks/[id] POST

export default function AdminTasksPage() {
  const viewer = useStaffViewer();
  const [tasks, setTasks] = useState<any[] | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showDone, setShowDone] = useState(false);

  const loadRequest = useCallback(() => {
    staffGet('/api/v1/admin/tasks')
      .then((j) => {
        setError(null);
        setTasks(Array.isArray(j.tasks) ? j.tasks : []);
      })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  const load = useCallback(() => {
    setError(null);
    loadRequest();
  }, [loadRequest]);
  useEffect(loadRequest, [loadRequest]);

  const decide = async (taskId: string, action: string, notes: string) => {
    setBusyId(taskId);
    setNotice(null);
    try {
      const j = await staffPost(`/api/v1/admin/tasks/${encodeURIComponent(taskId)}`, { action, notes });
      setNotice({ kind: 'ok', text: `Task ${taskId}: ${humanizeCode(j.newStatus || action)}.` });
      load();
    } catch (e) {
      setNotice({ kind: 'err', text: e instanceof Error ? e.message : 'Request failed' });
    } finally {
      setBusyId(null);
    }
  };

  const canDecide = viewerHasRole(viewer, DECIDE_ROLES);
  const open = (tasks || []).filter((t) => !t.resolvedAt);
  const done = (tasks || []).filter((t) => t.resolvedAt);
  const shown = showDone ? done : open;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Application review tasks"
        description="Loan applications the scoring engine could not decide on its own. Read the reasons, then approve, reject or ask the borrower for more information. Every decision needs a note."
        breadcrumbs={[{ label: 'Application review tasks' }]}
      />
      {notice && (
        <p className={`text-sm rounded-lg p-2 ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{notice.text}</p>
      )}
      {error && <AdminErrorState title="Couldn't load the tasks" message={error.msg} forbidden={error.forbidden} onRetry={load} />}
      {!error && tasks === null && <AdminLoadingSkeleton />}
      {tasks && (
        <div className="flex gap-2 text-sm">
          <button type="button" onClick={() => setShowDone(false)} className={`px-3 py-1 rounded-full ${!showDone ? 'bg-[var(--bkc-primary)] text-white' : 'border border-[var(--bkc-rule)]'}`}>Open ({open.length})</button>
          <button type="button" onClick={() => setShowDone(true)} className={`px-3 py-1 rounded-full ${showDone ? 'bg-[var(--bkc-primary)] text-white' : 'border border-[var(--bkc-rule)]'}`}>Done ({done.length})</button>
        </div>
      )}
      {tasks && shown.length === 0 && (
        <AdminEmptyState title={showDone ? 'No finished tasks yet' : 'Nothing waiting'} description={showDone ? 'Decided tasks appear here.' : 'No application is waiting for a manual decision.'} />
      )}
      <div className="space-y-4">
        {shown.map((t) => (
          <Card key={t.id} className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--bkc-ink)]">
                  Application {t.applicationId} · {formatInrFromPaise(t.requestedAmountPaise, { always: true })} for {t.tenureMonths} months
                </h2>
                <p className="text-xs text-[var(--bkc-muted)]">
                  Task {t.id} ·{' '}
                  <Link href={`/admin/borrowers/${t.borrowerId}`} className="font-semibold text-[var(--bkc-primary)] hover:underline">
                    borrower #{t.borrowerId}
                  </Link>{' '}
                  · raised {formatIndiaDate(t.createdAt, { withTime: true })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/borrowers/${t.borrowerId}`}
                  className="inline-flex items-center px-2.5 py-1 rounded-lg border border-[var(--bkc-rule)] text-xs font-semibold text-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)]"
                >
                  Open borrower &amp; documents
                </Link>
                <AdminStatusBadge status={t.status} />
              </div>
            </div>
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div><dt className="text-xs text-[var(--bkc-muted)]">Score / grade</dt><dd>{t.score ?? '—'} / {t.riskGrade ?? '—'}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Bureau score</dt><dd>{t.bureauScore ?? '—'}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Monthly income</dt><dd>{t.monthlyIncome != null ? formatInr(t.monthlyIncome, { always: true }) : '—'}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Debt to income</dt><dd>{t.foirPercentage != null ? `${t.foirPercentage}%` : '—'}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Purpose</dt><dd>{humanizeCode(t.purpose)}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Work</dt><dd>{humanizeCode(t.employmentType)}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-[var(--bkc-muted)]">Engine suggestion</dt><dd>{humanizeCode(t.recommendation)} <StaffCode code={t.recommendation} /></dd></div>
            </dl>
            {Array.isArray(t.adverseReasons) && t.adverseReasons.length > 0 && (
              <div className="text-sm">
                <p className="text-xs text-[var(--bkc-muted)]">Why it needs a person</p>
                <ul className="list-disc pl-5">
                  {t.adverseReasons.map((r: any, i: number) => (
                    <li key={i}>{typeof r === 'string' ? humanizeCode(r) : r?.description || humanizeCode(r?.code)} {typeof r === 'string' && <StaffCode code={r} />}</li>
                  ))}
                </ul>
              </div>
            )}
            {Array.isArray(t.triggeredKnockouts) && t.triggeredKnockouts.length > 0 && (
              <p className="text-sm text-rose-700">Hard stops hit: {t.triggeredKnockouts.map((k: any) => humanizeCode(typeof k === 'string' ? k : k?.code)).join(', ')}</p>
            )}
            {(t.makerNotes || t.checkerNotes) && (
              <p className="text-sm text-[var(--bkc-muted)]">Notes: {[t.makerNotes, t.checkerNotes].filter(Boolean).join(' · ')}</p>
            )}
            {!t.resolvedAt && canDecide && (
              <StaffNoteAction
                label="Decision note"
                busy={busyId === t.id}
                choices={[
                  { value: 'APPROVE', label: 'Approve' },
                  { value: 'REQUEST_INFO', label: 'Ask for more information', variant: 'secondary' },
                  { value: 'REJECT', label: 'Reject', variant: 'destructive' },
                ]}
                onRun={(a, n) => decide(t.id, a, n)}
              />
            )}
            {!t.resolvedAt && !canDecide && (
              <p className="text-xs text-[var(--bkc-muted)]">An operations checker or admin makes the decision on this task.</p>
            )}
            {t.resolvedAt && <p className="text-xs text-[var(--bkc-muted)]">Decided {formatIndiaDate(t.resolvedAt, { withTime: true })}.</p>}
          </Card>
        ))}
      </div>
    </div>
  );
}
