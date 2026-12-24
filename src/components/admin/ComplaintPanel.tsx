'use client';

// Phase 91: one complaint for staff — deadlines, assignment, the thread, replying, notes and moving it on.

import React, { useCallback, useEffect, useState } from 'react';
import { adminLabel, getAdminCsrfHeaders } from './AdminComponents';
import { CaseAction } from './CaseKit';
import { ActionNotice } from './ReasonField';
import { StaffApiError, staffGet, staffPost } from './useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/SelectField';
import type { DeadlineView } from '@/lib/compliance/complaint-deadlines';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate } from '@/lib/ui/format';

interface Detail {
  schemaReady: boolean; canManage: boolean; handlers: Array<{ id: string; label: string }>;
  ticket: { id: string; ticket_number: string; participant_id: string; category: string; subject: string; description: string; status: string; created_at: string; acknowledgment_due_at: string; resolution_due_at: string; resolution_summary: string | null; resolved_at: string | null; reopen_count: number; customer_satisfied: boolean | null; is_open: boolean; assignedTo: string | null; deadline: DeadlineView };
}

/** "3 days left", "Due today" or "2 days late", with a tone. */
export function DaysLeft({ d }: { d: DeadlineView }) {
  if (!d.open || d.daysLeft === null) return null;
  const n = Math.abs(d.daysLeft);
  const words = d.daysLeft < 0 ? `${n} ${n === 1 ? 'day' : 'days'} late` : d.daysLeft === 0 ? 'Due today' : `${n} ${n === 1 ? 'day' : 'days'} left`;
  const tone = d.daysLeft < 0 ? 'text-[var(--bkc-danger)]' : d.daysLeft <= 10 ? 'text-[var(--bkc-caution)]' : 'text-[var(--bkc-body)]';
  return <span className={`text-sm font-semibold ${tone}`}>{words}</span>;
}

/** `thread` draws the conversation for the complaint as it is now; `reloadKey` changes whenever this panel changes it. */
export function ComplaintPanel({ id, onClose, onChange, canEscalate, reloadKey, thread }: { id: string; onClose: () => void; onChange: () => void; canEscalate: boolean; reloadKey: number; thread: (t: { id: string; status: string; resolutionSummary: string | null; canManage: boolean }) => React.ReactNode }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [assignTo, setAssignTo] = useState('');
  const url = `/api/v1/admin/grievances/${encodeURIComponent(id)}`;
  const load = useCallback(() => {
    staffGet<Detail>(url).then((r) => { setD(r); setAssignTo(r.ticket.assignedTo || ''); setError(null); }).catch((e) => setError(friendlyErrorMessage(e)));
  }, [url]);
  useEffect(() => { void Promise.resolve().then(load); }, [load, reloadKey]);

  const act = async (fn: () => Promise<unknown>, done: string): Promise<boolean> => {
    setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); onChange(); return true; }
    catch (e) { setNotice({ ok: false, text: friendlyErrorMessage(e) }); return false; }
  };
  const move = async (status: string, extra: Record<string, unknown> = {}) => {
    const r = await fetch('/api/v1/admin/grievances', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() }, body: JSON.stringify({ ticketId: id, status, ...extra }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) throw new StaffApiError(j.error || `HTTP ${r.status}`, r.status);
  };

  if (error) return <Card className="p-5"><ActionNotice notice={{ ok: false, text: error }} /></Card>;
  if (!d) return <Card className="p-5 text-sm text-[var(--bkc-muted)]">Opening the complaint…</Card>;
  const t = d.ticket;
  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-bold text-[var(--bkc-ink)]">{t.subject}</h2>
          <p className="text-sm text-[var(--bkc-muted)]">{t.ticket_number} · {adminLabel(t.category)} · customer {t.participant_id}{t.reopen_count > 0 ? ` · reopened ${t.reopen_count === 1 ? 'once' : `${t.reopen_count} times`}` : ''}</p>
        </div>
        <Button size="sm" variant="outline" onClick={onClose}>Close</Button>
      </div>
      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-[var(--bkc-muted)]">Received</dt><dd className="font-medium text-[var(--bkc-ink)]">{formatIndiaDate(t.created_at, { withTime: true })}</dd></div>
        <div><dt className="text-[var(--bkc-muted)]">Acknowledge by (our target)</dt><dd className="font-medium text-[var(--bkc-ink)]">{formatIndiaDate(t.acknowledgment_due_at, { withTime: true })} {t.deadline.ackLate ? <span className="font-semibold text-[var(--bkc-danger)]">Late</span> : t.deadline.waitingAck ? '' : <span className="text-[var(--bkc-muted)]">Done</span>}</dd></div>
        <div><dt className="text-[var(--bkc-muted)]">Resolve by (RBI limit)</dt><dd className="font-medium text-[var(--bkc-ink)]">{formatIndiaDate(t.resolution_due_at)} <DaysLeft d={t.deadline} /></dd></div>
      </dl>
      <div>
        <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">What the customer wrote</h3>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--bkc-body)]">{t.description}</p>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">Messages and history</h3>
        {thread({ id: t.id, status: t.status, resolutionSummary: t.resolution_summary, canManage: d.canManage })}
        {!t.is_open && <p className="text-sm text-[var(--bkc-muted)]">{t.customer_satisfied === null ? 'The customer has not said whether they are satisfied.' : t.customer_satisfied ? 'The customer is satisfied.' : 'The customer is not satisfied.'}</p>}
      </div>
      <ActionNotice notice={notice} />
      {d.canManage && t.is_open && (
        <div className="grid gap-6 border-t border-[var(--bkc-rule)] pt-4 lg:grid-cols-2">
          {t.status !== 'SUBMITTED' && (
            <CaseAction label="Resolve the complaint" button="Resolve" min={10} hint="Say how it was resolved, in your own words. The customer sees this and can reopen it within 30 days. At least 10 characters."
              run={(v) => act(() => move('RESOLVED', { resolutionSummary: v }), 'Complaint resolved. The customer has been told.')} />
          )}
          {d.schemaReady && <CaseAction label="Internal note" button="Save note" hint="Only staff see this." run={(v) => act(() => staffPost(url, { action: 'NOTE', note: v }), 'Note saved.')} />}
          <div className="space-y-4">
            {d.schemaReady && (
              <div className="space-y-2">
                <label htmlFor="assign-to" className="block text-sm font-medium text-[var(--bkc-body)]">Who is handling it</label>
                <SelectField id="assign-to" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
                  <option value="">Nobody yet</option>
                  {d.handlers.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
                </SelectField>
                <Button size="sm" variant="outline" disabled={!assignTo || assignTo === t.assignedTo} onClick={() => act(() => staffPost(url, { action: 'ASSIGN', userId: assignTo }), 'Assigned.')}>Assign</Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {t.status === 'SUBMITTED' && <Button size="sm" onClick={() => act(() => move('ACKNOWLEDGED', { assignToSelf: !t.assignedTo }), 'Acknowledged. The customer has been told.')}>Acknowledge</Button>}
              {['ACKNOWLEDGED', 'REOPENED', 'ESCALATED_TO_GRO'].includes(t.status) && <Button size="sm" variant="outline" onClick={() => act(() => move('IN_INVESTIGATION'), 'Marked as being looked into.')}>Start looking into it</Button>}
              {canEscalate && t.status !== 'ESCALATED_TO_GRO' && !t.status.includes('OMBUDSMAN') && <Button size="sm" variant="outline" onClick={() => act(() => move('ESCALATED_TO_GRO'), 'Escalated to the grievance officer. The customer has been told.')}>Escalate to the grievance officer</Button>}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
