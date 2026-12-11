'use client';

// =============================================================================
// Bankscart Borrower Portal — Primary Dashboard
// Route: /borrower
// Phase 19: Complete Borrower Portal Modernization
// Shows real PostgreSQL data: Profile, Active Loans, Applications, Servicing & Actions
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  ApplicationStatusBadge,
  KycStatusIndicator,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  FilePlus,
  ArrowRight,
  Receipt,
  FileCheck2,
  Wallet,
  Clock,
  AlertTriangle,
  ShieldCheck,
  Calendar,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  ChevronRight,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function BorrowerDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboardRequest = () => {
    fetch('/api/v1/borrower/dashboard', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load borrower dashboard.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw new Error(payload.error || 'Failed to load dashboard data.');
        setData(payload.data);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchDashboard = () => {
    setLoading(true);
    setError(null);
    return fetchDashboardRequest();
  };

  useEffect(() => {
    fetchDashboardRequest();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-20 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
        <div className="h-48 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState title="Failed to load dashboard" message={error || 'Unknown error occurred'} onRetry={fetchDashboard} />;
  }

  const { borrower, servicing, applications, agreements, recommendedAction } = data;
  const outstandingPrincipalRupees = Number(servicing.totalOutstandingPrincipal) / 100;
  const nextEmiAmountRupees = servicing.nextInstallment
    ? Number(servicing.nextInstallment.total_installment_paise) / 100
    : 0;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <BorrowerPageHeader
        title={`Welcome, ${borrower.fullName}`}
        description="Monitor institutional personal loan requests, credit evaluation, digital loan agreements, and reducing-balance repayment schedules."
        badge={<KycStatusIndicator status={borrower.kycStatus} />}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/borrower/eligibility"
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
            >
              Check Eligibility
            </Link>
            <Link
              href="/borrower/apply"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-xs"
            >
              <FilePlus className="w-3.5 h-3.5" />
              Apply for Loan
            </Link>
          </div>
        }
      />

      {/* Recommended Next Action Banner */}
      {recommendedAction && (
        <div className="p-5 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50/40 dark:from-blue-950/30 dark:to-indigo-950/20 dark:border-blue-900/50 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-600 text-white">
                {recommendedAction.badge}
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {recommendedAction.title}
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">{recommendedAction.description}</p>
          </div>
          <Link
            href={recommendedAction.href}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors shrink-0 shadow-xs"
          >
            <span>Take Action</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {/* Financial Overview Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <BorrowerStatCard
          label="Active Loans"
          value={servicing.activeLoansCount.toString()}
          subtext="Under active servicing"
          icon={<Wallet className="w-4 h-4 text-blue-600" />}
        />
        <BorrowerStatCard
          label="Outstanding Principal"
          value={`₹${outstandingPrincipalRupees.toLocaleString('en-IN')}`}
          subtext="Reducing-balance basis"
          icon={<Receipt className="w-4 h-4 text-emerald-600" />}
        />
        <BorrowerStatCard
          label="Next Scheduled EMI"
          value={
            servicing.nextInstallment
              ? `₹${nextEmiAmountRupees.toLocaleString('en-IN')}`
              : '₹0'
          }
          subtext={
            servicing.nextInstallment
              ? `Due on ${servicing.nextInstallment.due_date}`
              : 'No upcoming payments'
          }
          icon={<Calendar className="w-4 h-4 text-purple-600" />}
          highlight={Boolean(servicing.nextInstallment)}
        />
        <BorrowerStatCard
          label="Loan Applications"
          value={applications.counts.total.toString()}
          subtext={`${applications.counts.approved} Approved | ${applications.counts.underwriting} Review`}
          icon={<FileCheck2 className="w-4 h-4 text-amber-600" />}
        />
      </div>

      {/* Quick Access Action Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Link
          href="/borrower/apply"
          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-blue-500 hover:shadow-xs transition-all text-left group"
        >
          <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 w-fit mb-2 group-hover:scale-105 transition-transform">
            <FilePlus className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-slate-900 dark:text-white block">New Loan</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Start application wizard</span>
        </Link>

        <Link
          href="/borrower/agreements"
          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-blue-500 hover:shadow-xs transition-all text-left group"
        >
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 w-fit mb-2 group-hover:scale-105 transition-transform">
            <FileCheck2 className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-slate-900 dark:text-white block">Agreements</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Review & eSign contracts</span>
        </Link>

        <Link
          href="/borrower/repayments"
          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-blue-500 hover:shadow-xs transition-all text-left group"
        >
          <div className="p-2 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-600 w-fit mb-2 group-hover:scale-105 transition-transform">
            <Receipt className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-slate-900 dark:text-white block">Repayments</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Schedules & payment info</span>
        </Link>

        <Link
          href="/borrower/documents"
          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-blue-500 hover:shadow-xs transition-all text-left group"
        >
          <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 w-fit mb-2 group-hover:scale-105 transition-transform">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-slate-900 dark:text-white block">Vault</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Encrypted KYC documents</span>
        </Link>
      </div>

      {/* Main Dashboard Columns: Recent Applications & Servicing Schedules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Applications Tracking */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Recent Applications</h3>
              <p className="text-xs text-slate-500">Track real-time underwriting and marketplace listings</p>
            </div>
            <Link
              href="/borrower/applications"
              className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
            >
              View All <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {applications.recent.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                <Clock className="w-6 h-6 mx-auto mb-2 text-slate-400" />
                <span>No loan applications submitted yet.</span>
                <div className="mt-3">
                  <Link
                    href="/borrower/apply"
                    className="inline-block px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                  >
                    Start First Application
                  </Link>
                </div>
              </div>
            ) : (
              applications.recent.map((app: any) => (
                <div key={app.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-slate-500">#{app.reference_number}</span>
                    <h4 className="font-bold text-slate-900 dark:text-white mt-0.5">{app.loan_purpose}</h4>
                    <span className="text-[11px] text-slate-500">
                      ₹{(Number(app.requested_amount_paise) / 100).toLocaleString('en-IN')} • {app.requested_tenure_months}m
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <ApplicationStatusBadge status={app.status} />
                    <Link
                      href={`/borrower/applications/${app.id}`}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      View Details →
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Active Servicing Schedules */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Active Loan Servicing</h3>
              <p className="text-xs text-slate-500">Schedules, DPD tracking, and payment history</p>
            </div>
            <Link
              href="/borrower/repayments"
              className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
            >
              Full Schedule <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="mt-4">
            {servicing.schedules.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                <Wallet className="w-6 h-6 mx-auto mb-2 text-slate-400" />
                <span>No active loans under servicing.</span>
                <p className="text-[11px] text-slate-400 mt-1">Disbursed loans will display full amortization schedules here.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {servicing.schedules.slice(0, 3).map((sched: any) => (
                  <div
                    key={sched.schedule_id}
                    className="p-3.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs flex items-center justify-between"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-500">Agreement #{sched.agreement_number}</span>
                      <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                        Outstanding: ₹{(Number(sched.outstanding_principal_paise) / 100).toLocaleString('en-IN')}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {sched.installments_paid} / {sched.total_installments} Installments Paid
                      </span>
                    </div>
                    <Link
                      href="/borrower/repayments"
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
                    >
                      View EMIs
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Regulatory Institutional Footnote */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/40 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <span className="font-bold text-slate-800 dark:text-slate-200">RBI NBFC-P2P Operating Model A Assurance</span>
          <p className="leading-relaxed text-[11px]">
            Bankscart operates strictly under Model A (Manual Marketplace & Explicit Individual Lender Selection). All loan requests are evaluated under automated underwriting policies and listed on the institutional marketplace. Platform funds are never pooled, and individual lenders approve loan recipients directly prior to disbursement pursuant to RBI Master Direction Paragraph 34.
          </p>
        </div>
      </div>
    </div>
  );
}
