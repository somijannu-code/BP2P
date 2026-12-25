'use client';

// Phase 82 (K1): staff screen for GET /api/v1/admin/tasks and POST /api/v1/admin/tasks/[id].
//
// These are the manual review tasks the underwriting engine raises for a loan application
// (manual_review_tasks). They are not the loan-request queue on /admin/underwriting.
// Page gate: the roles GET admits. Decisions: the roles POST admits, with a typed note.

import React, { useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge, StaffCode } from '@/components/admin/AdminComponents';
import { TaskAssignment } from '@/components/admin/TaskAssignment';
import { Card } from '@/components/ui/Card';
import { StaffNoteAction } from '@/components/admin/StaffNoteAction';
import { staffPost, useStaffViewer, viewerHasRole } from '@/components/admin/useStaffRole';
import { ListPage, ListPager, ListStates, ListToolbar } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Feedback, RecordLink } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatInrFromPaise, formatIndiaDate, humanizeCode } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const DECIDE_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER'] as const; // tasks/[id] POST

function Tasks() {
  const viewer = useStaffViewer();
  const list = useAdminList(LISTS.tasks, '/api/v1/admin/tasks', 'tasks');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // Phase 90: why an application is approved although its income was not checked, per task.
  const [exceptions, setExceptions] = useState<Record<string, string>>({});

  const decide = async (taskId: string, action: string, notes: string) => {
    setBusyId(taskId);
    setNotice(null);
    try {
      const j = await staffPost(`/api/v1/admin/tasks/${encodeURIComponent(taskId)}`, { action, notes, incomeExceptionReason: action === 'APPROVE' ? exceptions[taskId]?.trim() || undefined : undefined });
      setNotice({ ok: true, text: `Task ${taskId}: ${humanizeCode(j.newStatus || action)}.` });
      list.reload();
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
    } finally {
      setBusyId(null);
    }
  };
  const assign = async (taskId: string, assignTo: string, dueOn: string) => {
    setBusyId(taskId);
    setNotice(null);
    try {
      await staffPost(`/api/v1/admin/tasks/${encodeURIComponent(taskId)}`, { assignTo: assignTo || null, dueOn: dueOn || null }, 'PATCH');
      setNotice({ ok: true, text: `Task ${taskId}: saved.` });
      list.reload();
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
    } finally {
      setBusyId(null);
    }
  };
  const canDecide = viewerHasRole(viewer, DECIDE_ROLES);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Application review tasks"
        description="Loan applications the scoring engine could not decide on its own. Read the reasons, then approve, reject or ask the borrower for more information. Every decision needs a note."
        breadcrumbs={[{ label: 'Application review tasks' }]}
      />
      <Feedback notice={notice} />
      <ListToolbar list={list}><AdminCsvExportButton kind="review-tasks" {...list.exportProps} /></ListToolbar>
      <ListStates list={list} empty={{ title: 'No tasks', description: 'No application has needed a manual decision.' }}>
      <div className="space-y-4">
        {list.rows.map((t: any) => (
          <Card key={t.id} className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--bkc-ink)]">
                  Application {t.applicationId} · {formatInrFromPaise(t.requestedAmountPaise, { always: true })} for {t.tenureMonths} months
                </h2>
                <p className="text-xs text-[var(--bkc-muted)]">Task {t.id} · <RecordLink href={recordLinks.borrower(t.borrowerId)}>borrower {t.borrowerId}</RecordLink> · raised {formatIndiaDate(t.createdAt, { withTime: true })}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RecordLink href={recordLinks.borrower(t.borrowerId)} className="inline-flex items-center rounded-lg border border-[var(--bkc-rule)] px-2.5 py-1 text-xs">Open borrower and documents</RecordLink>
                {t.overdue && <span className="rounded-full bg-[var(--bkc-danger-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--bkc-danger)]">Past its date</span>}
                <AdminStatusBadge status={t.status} />
              </div>
            </div>
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div><dt className="text-xs text-[var(--bkc-muted)]">Score / grade</dt><dd>{t.score ?? '—'} / {t.riskGrade ?? '—'}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Bureau score</dt><dd>{t.bureauScore ?? '—'}</dd></div>
              <div><dt className="text-xs text-[var(--bkc-muted)]">Monthly income</dt><dd>{t.monthlyIncomePaise != null ? `${formatInrFromPaise(t.monthlyIncomePaise, { always: true })} (${t.incomeChecked ? 'checked by staff' : 'declared, not checked'})` : 'Not given'}</dd></div>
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
            {!t.resolvedAt && canDecide && list.data?.datesReady && <TaskAssignment key={`${t.id}-${t.assignedUserId}-${t.dueOn}`} task={t} people={list.data.people} busy={busyId === t.id} onSave={(to, due) => assign(t.id, to, due)} />}
            {!t.resolvedAt && !canDecide && (t.assignee || t.dueOn) && <p className="text-sm">{t.assignee ? `With ${t.assignee}` : 'With nobody yet'}{t.dueOn ? `, finish by ${formatIndiaDate(t.dueOn)}` : ''}</p>}
            {!t.resolvedAt && canDecide && !t.incomeChecked && (
              <label className="block text-xs font-medium text-[var(--bkc-muted)]">
                The income has not been checked by staff. To approve anyway, write why (at least 10 characters)
                <textarea
                  value={exceptions[t.id] || ''}
                  onChange={(e) => setExceptions((x) => ({ ...x, [t.id]: e.target.value }))}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2 text-sm text-[var(--bkc-ink)]"
                />
              </label>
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
      </ListStates>
      <ListPager list={list} />
    </div>
  );
}

export default function AdminTasksPage() {
  return <ListPage><Tasks /></ListPage>;
}
