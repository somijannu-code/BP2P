'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatCard,
  AdminErrorState,
  AdminLoadingSkeleton,
  AdminStatusBadge,
  adminLabel,
} from '@/components/admin/AdminComponents';
import { RefreshCw } from 'lucide-react';
import { formatInr, formatIndiaDate } from '@/lib/ui/format';
import { canOpenAdminPage } from '@/lib/admin/page-access';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';

export default function AdminOverviewPage() {
  const { viewer } = useStaffPermissions();
  /** Link a tile only to pages this role can open (same rule as the menu). */
  const linkIf = (href: string) => (canOpenAdminPage(href, viewer) ? href : undefined);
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
        title="Couldn&apos;t load this screen"
        message={error?.msg || 'Unknown error'}
        forbidden={error?.forbidden}
        onRetry={loadOverview}
      />
    );
  }

  const m = data.metrics;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Overview"
        description="Work waiting in each queue, money due and overdue, and the latest recorded actions."
        badge={<AdminStatusBadge status={data.environment} />}
        actions={
          <button type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminStatCard label="Borrowers" value={m.totalBorrowers} subtext="People registered as borrowers" href={linkIf("/admin/borrowers")} />
        <AdminStatCard label="Lenders" value={m.totalLenders} subtext="Individual and institutional lenders" href={linkIf("/admin/lenders")} />
        <AdminStatCard label="Identity checks waiting" value={m.pendingKycCases} subtext={`${m.pendingOnboardingKyc} from onboarding`} href={linkIf("/admin/kyc")} highlight={m.pendingKycCases > 0} />
        <AdminStatCard label="Loan requests to review" value={m.pendingUnderwritingCases} subtext="Waiting for underwriting" href={linkIf("/admin/underwriting")} highlight={m.pendingUnderwritingCases > 0} />
        <AdminStatCard label="Live listings" value={m.activeMarketplaceListings} subtext={`${formatInr(Number(m.marketplaceFundedPaise) / 100)} committed so far`} href={linkIf("/admin/marketplace")} />
        <AdminStatCard label="Commitments to confirm" value={m.pendingLenderCommitments} subtext={`${m.confirmedLenderCommitments} confirmed · ${formatInr(Number(m.confirmedCommitmentsPaise) / 100)}`} href={linkIf("/admin/commitments")} />
        <AdminStatCard label="Loans to check before agreement" value={m.pendingFormationReadiness} subtext={`${m.readyForAgreementFormation} ready for agreement`} href={linkIf("/admin/disbursement-readiness")} />
        <AdminStatCard label="Active agreements" value={m.activeLoansCount} subtext={`${m.pendingAgreementsCount} waiting for signatures`} href={linkIf("/admin/loans")} />
        <AdminStatCard label="Repayments due" value={formatInr(Number(m.repaymentDuePaise) / 100)} subtext="Scheduled instalments due (sandbox)" href={linkIf("/admin/servicing")} />
        <AdminStatCard label="Overdue" value={formatInr(Number(m.overdueRepaymentsPaise) / 100)} subtext={`${m.overdueInstallmentsCount} overdue instalments`} href={linkIf("/admin/delinquency")} highlight={m.overdueInstallmentsCount > 0} />
        <AdminStatCard label="Open complaints" value={m.openGrievances} subtext={`${m.breachedSlaGrievances} past the response deadline`} href={linkIf("/admin/grievances")} highlight={m.breachedSlaGrievances > 0} />
        <AdminStatCard label="Compliance tasks open" value={m.pendingComplianceTasks} subtext={`${m.blockedComplianceTasks} block going live`} href={linkIf("/admin/compliance")} />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink dark:text-white">Latest recorded actions</h2>
          {canOpenAdminPage('/admin/audit-logs', viewer) && (
            <Link href="/admin/audit-logs" className="text-xs font-semibold text-[var(--bkc-primary)] hover:underline">
              Open audit log
            </Link>
          )}
        </div>
        {(data.recentAuditEvents || []).length === 0 ? (
          <p className="text-sm text-ink-muted">No actions recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-4">When</th>
                  <th className="py-2 pr-4">Who</th>
                  <th className="py-2 pr-4">What happened</th>
                  <th className="py-2 pr-4">Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recentAuditEvents.map((ev: any) => (
                  <tr key={ev.id}>
                    <td className="py-2 pr-4 font-mono text-xs text-slate-500">{formatIndiaDate(ev.created_at, { withTime: true })}</td>
                    <td className="py-2 pr-4 font-semibold">{adminLabel(ev.actor_role)}</td>
                    <td className="py-2 pr-4" title={ev.action_type}>{adminLabel(ev.action_type)}</td>
                    <td className="py-2 pr-4 text-xs text-ink-muted">{adminLabel(ev.target_entity_type)} {ev.target_entity_id}</td>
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
