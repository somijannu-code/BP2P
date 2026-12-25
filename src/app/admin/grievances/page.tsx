'use client';

// Complaints for staff (Phase 21; reworked in Phase 91): most urgent first, with filters, days left and the thread.

import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatCard, AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { ListPage } from '@/components/admin/list/AdminList';
import { NeedsMigration080 } from '@/components/admin/CaseKit';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { ComplaintPanel, DaysLeft } from '@/components/admin/ComplaintPanel';
import { GrievanceThread } from '@/components/grievance/GrievanceThread';
import { StaffApiError, staffGet } from '@/components/admin/useStaffRole';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { inputCls } from '@/components/admin/ReasonField';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { SelectField } from '@/components/ui/SelectField';
import { formatIndiaDate } from '@/lib/ui/format';

const SHOW = { open: 'Open', overdue: 'Overdue', mine: 'Assigned to me', all: 'All' } as const;
type Show = keyof typeof SHOW;
const STATUSES = ['SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'REOPENED', 'ESCALATED_TO_GRO', 'RESOLVED', 'CLOSED'];
const LIMIT = 25;

export default function AdminGrievancesPage() {
  return <ListPage><Grievances /></ListPage>;
}

function Grievances() {
  const { can } = useStaffPermissions();
  const [show, setShow] = useState<Show>('open');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [typed, setTyped] = useState('');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [sort, setSort] = useState('urgent');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // A link from the staff search or a customer page opens its complaint (?complaint=<id>).
  const linked = useSearchParams().get('complaint');
  const [seenLink, setSeenLink] = useState<string | null>(null);
  if (linked !== seenLink) {
    setSeenLink(linked);
    if (linked && /^[0-9a-f-]{36}$/i.test(linked)) setOpenId(linked);
  }

  const filters = new URLSearchParams();
  if (show === 'open' && !status) filters.set('open', '1');
  if (show === 'overdue') filters.set('overdue', '1');
  if (show === 'mine') { filters.set('mine', '1'); if (!status) filters.set('open', '1'); }
  if (status) filters.set('status', status);
  if (search) filters.set('search', search);
  const filterText = filters.toString();

  const load = useCallback(() => {
    const q = new URLSearchParams(filterText);
    q.set('page', String(page));
    q.set('limit', String(LIMIT));
    if (sort === 'newest') q.set('sort', 'newest');
    staffGet(`/api/v1/admin/grievances?${q}`).then((d) => { setData(d); setError(null); setSearchError(null); })
      .catch((e) => (e instanceof StaffApiError && e.status === 400 ? setSearchError(friendlyErrorMessage(e)) : setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden })));
  }, [page, filterText, sort]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const changed = () => { setReloadKey((k) => k + 1); load(); };

  if (error) return <AdminErrorState title="Couldn't load the complaints" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  const c = data.counts;
  const pages = Math.max(1, Math.ceil(data.pagination.total / LIMIT));
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Complaints" description="Acknowledge each complaint within 48 hours (our own target) and resolve it within one month of receiving it (RBI limit). Reopening does not restart the month." breadcrumbs={[{ label: 'Complaints' }]} actions={<AdminCsvExportButton kind="grievances" query={filterText} />} />
      {!data.schemaReady && <NeedsMigration080 />}
      {data.governanceConfig?.config_status !== 'CONFIGURED' && <p className="text-sm text-[var(--bkc-muted)]">The Board has not appointed a Grievance Redressal Officer yet, so no name is published to customers.</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <AdminStatCard label="Open" value={c.open} />
        <AdminStatCard label="Acknowledgement late" value={c.ackLate} highlight={c.ackLate > 0} />
        <AdminStatCard label="20 days or older" value={c.dueSoon} highlight={c.dueSoon > 0} />
        <AdminStatCard label="Past one month" value={c.pastMonth} highlight={c.pastMonth > 0} />
        <AdminStatCard label="Not assigned" value={c.unassigned} />
      </div>
      {openId && (
        <ComplaintPanel key={openId} id={openId} onClose={() => setOpenId(null)} onChange={changed} canEscalate={can('ESCALATE_GRIEVANCE')} reloadKey={reloadKey}
          thread={(t) => <GrievanceThread ticketId={t.id} status={t.status} resolutionSummary={t.resolutionSummary} mode="staff" canReply={t.canManage} reloadKey={reloadKey} onChanged={changed} />} />
      )}
      <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(typed.trim()); setPage(1); }}>
        <label className="min-w-0 flex-1 basis-64 text-sm font-medium sm:max-w-md">Search complaints
          <input type="search" className={inputCls} maxLength={100} placeholder="Complaint number, subject, customer name or number" value={typed}
            onChange={(e) => { setTyped(e.target.value); if (!e.target.value) { setSearch(''); setSearchError(null); setPage(1); } }} />
        </label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {searchError && <p role="alert" className="text-sm text-[var(--bkc-danger)]">{searchError}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Which complaints to show" className="flex flex-wrap gap-2">
          {(Object.keys(SHOW) as Show[]).map((k) => (
            <button key={k} type="button" aria-pressed={show === k} onClick={() => { setShow(k); setPage(1); }}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] ${show === k ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]' : 'border-[var(--bkc-rule-strong)] text-[var(--bkc-body)]'}`}>
              {SHOW[k]}{k === 'mine' ? ` (${c.mine})` : ''}
            </button>
          ))}
        </div>
        <div className="w-48">
          <label htmlFor="cmp-status" className="mb-1 block text-xs font-semibold text-[var(--bkc-body)]">Status</label>
          <SelectField id="cmp-status" size="sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Any status</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </SelectField>
        </div>
        <div className="w-48">
          <label htmlFor="cmp-sort" className="mb-1 block text-xs font-semibold text-[var(--bkc-body)]">Order</label>
          <SelectField id="cmp-sort" size="sm" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
            <option value="urgent">Most urgent first</option>
            <option value="newest">Newest first</option>
          </SelectField>
        </div>
      </div>
      {data.tickets.length === 0 ? <AdminEmptyState title="No complaints here" description={show === 'all' && !status && !search ? 'Complaints from borrowers and lenders appear here.' : 'Nothing matches these filters.'} /> : (
        <ul className="space-y-3">
          {data.tickets.map((t: any) => (
            <li key={t.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 basis-64 text-sm">
                  <p className="break-words font-semibold text-[var(--bkc-ink)]">{t.subject}{t.customerWaiting && <span className="ml-2 rounded-full bg-[var(--bkc-caution-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--bkc-caution)]">New from customer</span>}</p>
                  <p className="text-xs text-[var(--bkc-muted)]">{t.ticket_number} · {adminLabel(t.category)} · {String(t.participant_type).includes('LENDER') ? 'Lender' : 'Borrower'} {t.participant_id} · received {formatIndiaDate(t.created_at)}{t.reopen_count > 0 ? ' · reopened' : ''}</p>
                  <p className="text-xs text-[var(--bkc-muted)]">{t.assignee ? `With ${t.assignee}` : 'Not assigned'}{t.deadline.waitingAck ? ` · acknowledge by ${formatIndiaDate(t.acknowledgment_due_at, { withTime: true })}` : ''}{t.deadline.ackLate ? ' (late)' : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <DaysLeft d={t.deadline} />
                  {t.priority !== 'NORMAL' && <AdminStatusBadge status={t.priority} />}
                  <AdminStatusBadge status={t.status} />
                  <Button size="sm" variant="outline" aria-label={`Open ${t.ticket_number}`} onClick={() => { setOpenId(t.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = {
  SUBMITTED: 'Waiting for acknowledgement', ACKNOWLEDGED: 'Acknowledged', IN_INVESTIGATION: 'Being looked into', REOPENED: 'Reopened', ESCALATED_TO_GRO: 'With the grievance officer', RESOLVED: 'Resolved', CLOSED: 'Closed',
};
