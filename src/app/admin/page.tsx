'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminSandboxBanner,
  AdminStatCard,
  AdminErrorState,
  AdminLoadingSkeleton,
  AdminStatusBadge,
} from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';
import { RefreshCw } from 'lucide-react';

export default function AdminOverviewPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadOverviewRequest = () => {
    fetch('/api/v1/admin/overview', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw { message: json.error || `HTTP ${res.status}`, forbidden: res.status === 403 || res.status === 401 };
        }
        setData(json);
      })
      .catch((err) => setError({ msg: err.message || 'Failed to load overview', forbidden: Boolean(err.forbidden) }))
      .finally(() => setLoading(false));
  };
  const loadOverview = () => {
    setLoading(true);
    setError(null);
    return loadOverviewRequest();
  };

  useEffect(() => {
    loadOverviewRequest();
  }, []);

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return (
      <AdminErrorState
        title="Executive Operations Overview Unavailable"
        message={error?.msg || 'Unknown error'}
        forbidden={error?.forbidden}
        onRetry={loadOverview}
      />
    );
  }

  const m = data.metrics;
  const defs = data.metricDefinitions || {};

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Executive Operations Dashboard"
        description="Real-time operational queues, compliance posture, repayment due/overdue exposure, and recent audit activity derived from PostgreSQL."
        badge={<AdminStatusBadge status={data.environment} />}
        actions={
          <button
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        }
      />

      <AdminSandboxBanner />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStatCard label="Total Borrowers" value={m.totalBorrowers} subtext={defs.totalBorrowers} href="/admin/borrowers" />
        <AdminStatCard label="Total Lenders" value={m.totalLenders} subtext={defs.totalLenders} href="/admin/lenders" />
        <AdminStatCard label="Pending KYC Cases" value={m.pendingKycCases} subtext={`Onboarding: ${m.pendingOnboardingKyc}`} href="/admin/kyc" highlight={m.pendingKycCases > 0} />
        <AdminStatCard label="Pending Underwriting" value={m.pendingUnderwritingCases} subtext={defs.pendingUnderwritingCases} href="/admin/underwriting" highlight={m.pendingUnderwritingCases > 0} />
        <AdminStatCard label="Active Marketplace Listings" value={m.activeMarketplaceListings} subtext={`Funded: ${formatRupees(Number(m.marketplaceFundedPaise) / 100)}`} href="/admin/marketplace" />
        <AdminStatCard label="Pending Commitments" value={m.pendingLenderCommitments} subtext={`Confirmed: ${m.confirmedLenderCommitments} (${formatRupees(Number(m.confirmedCommitmentsPaise) / 100)})`} href="/admin/commitments" />
        <AdminStatCard label="Formation Readiness Queue" value={m.pendingFormationReadiness} subtext={`Agreement Ready: ${m.readyForAgreementFormation}`} href="/admin/disbursement-readiness" />
        <AdminStatCard label="Ready / Active Agreements" value={m.activeLoansCount} subtext={`Pending Executions: ${m.pendingAgreementsCount}`} href="/admin/loans" />
        <AdminStatCard label="Repayment Due (Paise-Exact)" value={formatRupees(Number(m.repaymentDuePaise) / 100)} subtext="Simulated/scheduled installments due" href="/admin/servicing" />
        <AdminStatCard label="Overdue Repayments" value={formatRupees(Number(m.overdueRepaymentsPaise) / 100)} subtext={`${m.overdueInstallmentsCount} overdue installments`} href="/admin/delinquency" highlight={m.overdueInstallmentsCount > 0} />
        <AdminStatCard label="Open Grievances" value={m.openGrievances} subtext={`SLA Breached: ${m.breachedSlaGrievances}`} href="/admin/grievances" highlight={m.breachedSlaGrievances > 0} />
        <AdminStatCard label="Compliance Tasks Pending" value={m.pendingComplianceTasks} subtext={`Prod Blocked: ${m.blockedComplianceTasks}`} href="/admin/compliance" />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Platform Audit Events</h2>
          <Link href="/admin/audit-logs" className="text-xs font-semibold text-indigo-600 hover:underline">
            View Full Audit Trail →
          </Link>
        </div>
        {(data.recentAuditEvents || []).length === 0 ? (
          <p className="text-xs text-slate-500">No audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2 pr-4">Actor Role</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recentAuditEvents.map((ev: any) => (
                  <tr key={ev.id}>
                    <td className="py-2 pr-4 font-mono text-[11px] text-slate-500">{String(ev.created_at).slice(0, 19).replace('T', ' ')}</td>
                    <td className="py-2 pr-4 font-semibold">{ev.actor_role}</td>
                    <td className="py-2 pr-4 font-mono text-indigo-600 dark:text-indigo-400">{ev.action_type}</td>
                    <td className="py-2 pr-4 font-mono text-[11px]">{ev.target_entity_type}:{ev.target_entity_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
