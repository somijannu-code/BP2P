'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatIndiaDate } from '@/lib/ui/format';

/** Shows stored codes inside free text (e.g. NOT_INTEGRATED) as plain words; stored data is unchanged. */
const plainCodes = (text?: string | null) =>
  String(text || '').replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (code) => humanizeCode(code).toLowerCase());
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';

// Phase 87: where the data is stored (para 22(10)) and when the business-continuity register was last produced
// (paras 56, 58). Region names and dates only.
function OperationalControls({ controls }: { controls: any }) {
  const db = controls.dataResidency?.database || {};
  const bcp = controls.businessContinuity || {};
  const residency = db.inIndia === true
    ? { tone: 'ok', text: `Yes: ${db.region}${db.basis === 'DECLARED' ? ' (declared)' : ''}` }
    : db.inIndia === false
    ? { tone: 'bad', text: `No: the database is in ${db.region}` }
    : db.provider === 'LOCAL'
    ? { tone: 'ok', text: 'Local database (on this server)' }
    : { tone: 'warn', text: 'Region not confirmed' };
  const drill = !bcp.schemaReady
    ? { tone: 'warn', text: 'Not set up (database migration 070)' }
    : bcp.lastApprovedAt
    ? { tone: bcp.overdue ? 'warn' : 'ok', text: `Last produced ${formatIndiaDate(bcp.lastApprovedAt)} (${bcp.daysSince} day${bcp.daysSince === 1 ? '' : 's'} ago)${bcp.overdue ? `: older than ${bcp.maxAgeDays} days, run a drill` : ''}` }
    : { tone: 'bad', text: 'Never produced: run a continuity drill' };
  const cls = (t: string) => (t === 'ok' ? 'text-emerald-700' : t === 'bad' ? 'text-rose-700' : 'text-amber-700');
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 text-sm">
      <h2 className="text-base font-semibold">Operational controls</h2>
      <div className="flex flex-wrap justify-between gap-2">
        <span>Data stored in India (RBI P2P Directions 2025, para 22(10))</span>
        <Link href="/admin/integrations" className={`font-semibold underline-offset-2 hover:underline ${cls(residency.tone)}`}>{residency.text}</Link>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <span>Business-continuity register (paras 56 and 58)</span>
        <Link href="/admin/business-continuity" className={`font-semibold underline-offset-2 hover:underline ${cls(drill.tone)}`}>{drill.text}</Link>
      </div>
    </div>
  );
}

// Phase 93: the server sends only the lines this role may see.
function NeedsAttention({ items }: { items: Array<{ label: string; text: string; tone: 'ok' | 'warn' | 'bad'; href: string }> }) {
  const cls = { ok: 'text-[var(--bkc-credit)]', warn: 'text-[var(--bkc-caution)]', bad: 'text-[var(--bkc-danger)]' };
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 text-sm">
      <h2 className="text-base font-semibold">What needs attention</h2>
      {items.map((i) => (
        <div key={i.href} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <span>{i.label}</span>
          <Link href={i.href} className={`font-semibold underline-offset-2 hover:underline ${cls[i.tone]}`}>{i.text}</Link>
        </div>
      ))}
    </div>
  );
}

export default function AdminComplianceCentrePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/compliance-centre', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  const { can } = useStaffPermissions();
  const approveTask = async (taskId: number, notes: string) => {
    setMsg(null);
    const res = await fetch('/api/v1/admin/compliance-centre', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'APPROVE', taskId, notes }),
    });
    const j = await res.json().catch(() => ({}));
    setMsg(res.ok && j.success ? 'Task approved.' : friendlyErrorMessage(new Error(j.error || `HTTP ${res.status}`)));
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Compliance centre"
        description="Regulatory tasks, data-protection rollout, screening sources, and what still blocks going live."
        breadcrumbs={[{ label: 'Compliance centre' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        {data.complianceBoundaryNotice}
      </div>
      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      {data.attention?.items?.length > 0 && <NeedsAttention items={data.attention.items} />}

      {data.controls && <OperationalControls controls={data.controls} />}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3">Task &amp; evidence</th>
              <th className="px-4 py-3">Status / formal sign-off</th>
              <th className="px-4 py-3">Due</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data.tasks || []).map((t: any) => (
              <tr key={t.id}>
                <td className="px-4 py-3">
                  <div className="font-bold">{t.title}</div>
                  <div className="text-xs text-slate-500">{plainCodes(t.regulatory_reference || t.category)} • {plainCodes(t.evidence_summary)}</div>
                </td>
                <td className="px-4 py-3 space-x-1">
                  <AdminStatusBadge status={t.status} />
                  <AdminStatusBadge status={t.formal_approval_status} />
                </td>
                <td className="px-4 py-3 font-mono">{formatIndiaDate(t.due_date)}</td>
                <td className="px-4 py-3 text-right">
                  {t.formal_approval_status === 'PENDING_COMPLIANCE_APPROVAL' && can('APPROVE_COMPLIANCE_TASK') && (
                    <ReviewNoteBox
                      hint="You can't approve a task you created."
                      placeholder="What evidence did you check? (at least 10 characters)"
                      actions={[{ label: 'Approve', tone: 'primary', run: (n) => approveTask(t.id, n) }]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
