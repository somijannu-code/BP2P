'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatCard,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  adminLabel
} from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';
import { LoanClosurePanel } from '@/components/admin/LoanClosurePanel';
import { CoolingOffExitPanel } from '@/components/admin/CoolingOffExitPanel';
import { WriteOffPanel } from '@/components/admin/WriteOffPanel';

export default function AdminServicingPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/servicing', { credentials: 'same-origin' })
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

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const summary = data.dashboard?.summary || {};
  const schedules = data.schedules || [];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Repayments"
        description="Repayment schedules and recorded payments, and closing loans that are fully repaid."
        breadcrumbs={[{ label: 'Repayments' }]}
      />

      <LoanClosurePanel />

      <CoolingOffExitPanel />
      <WriteOffPanel />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        Sandbox: repayment data here is simulated and no real money moves. Escrow bank connection: <strong>{adminLabel(data.settlementTruthfulness?.escrowRailStatus)}</strong>. Real bank settlements recorded: {data.settlementTruthfulness?.actualBankSettlementsCount ?? 0}.
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <AdminStatCard label="Active Schedules" value={summary.totalActiveSchedules || 0} />
        <AdminStatCard label="Total Scheduled Repayable" value={formatRupees(Number(summary.totalActiveAgreementsPaise || 0) / 100)} />
        <AdminStatCard label="Simulated Paid Total" value={formatRupees(Number(summary.totalPaidPaise || 0) / 100)} />
        <AdminStatCard label="Open Recon Exceptions" value={summary.totalOpenExceptions || 0} highlight={(summary.totalOpenExceptions || 0) > 0} />
      </div>

      {schedules.length === 0 ? (
        <AdminEmptyState title="No repayment schedules yet" description="Schedules appear when loan servicing is initialized." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Agreement</th>
                <th className="px-4 py-3">Principal / Total</th>
                <th className="px-4 py-3">Paid (Simulated) / Outstanding</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {schedules.map((s: any) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-mono font-bold">{s.agreement_number}</td>
                  <td className="px-4 py-3">{formatRupees(Number(s.total_principal_paise) / 100)} / {formatRupees(Number(s.total_repayable_paise) / 100)}</td>
                  <td className="px-4 py-3">{formatRupees(Number(s.paid_total_paise) / 100)} paid • {formatRupees(Number(s.outstanding_total_paise) / 100)} due</td>
                  <td className="px-4 py-3"><AdminStatusBadge status={s.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
