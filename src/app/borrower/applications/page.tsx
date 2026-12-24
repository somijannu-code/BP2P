'use client';

// =============================================================================
// Bankscart Borrower Applications List Page
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { formatIndiaDate, humanizeCode, statusLabel, formatInr } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  ApplicationStatusBadge,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  PlusCircle,
  ChevronRight,
  Filter,
  Search,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { useI18n } from '@/lib/i18n/client';

interface LoanRequestItem {
  id: string | number;
  referenceNumber?: string;
  requestedAmountPaise: string;
  requestedTenureMonths: number;
  loanPurpose: string;
  status: string;
  createdAt: string;
  riskGrade?: string;
}

export default function BorrowerApplicationsPage() {
  const { t, lang, tp } = useI18n();
  const [applications, setApplications] = useState<LoanRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchApplicationsRequest = (isRefresh = false) => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/loan-requests?limit=50', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to fetch loan applications.');
      }
      setApplications(data.loanRequests || []);
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
      setRefreshing(false);
    });
  };
  const fetchApplications = (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    return fetchApplicationsRequest(isRefresh);
  };

  useEffect(() => {
    fetchApplicationsRequest();
  }, []);

  // Filter & Search
  const filteredApps = applications.filter((app) => {
    const REVIEW = ['SUBMITTED', 'RESUBMITTED', 'UNDER_OPERATIONS_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER'];
    const matchesStatus =
      filterStatus === 'ALL' ||
      app.status === filterStatus ||
      (filterStatus === 'UNDER_OPERATIONS_REVIEW' && REVIEW.slice(2).includes(app.status)) ||
      (filterStatus === 'SUBMITTED' && app.status === 'RESUBMITTED');
    const matchesSearch =
      searchQuery === '' ||
      app.loanPurpose?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(app.id).includes(searchQuery) ||
      (app.referenceNumber && app.referenceNumber.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesStatus && matchesSearch;
  });

  // Aggregated Stats
  const totalCount = applications.length;
  const inReviewCount = applications.filter((a) =>
    ['SUBMITTED', 'RESUBMITTED', 'UNDERWRITING_REVIEW', 'UNDER_OPERATIONS_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER', 'INFO_REQUESTED'].includes(a.status)
  ).length;
  const listedCount = applications.filter((a) =>
    ['APPROVED_FOR_NEXT_STAGE', 'LISTED', 'FUNDED'].includes(a.status)
  ).length;
  const draftCount = applications.filter((a) => a.status === 'DRAFT').length;

  return (
    <div className="space-y-6">
      <BorrowerPageHeader
        title={t('b.apps.title')}
        description={t('b.apps.description')}
        actions={
          <div className="flex items-center gap-2">
            <button type="button"
              onClick={() => fetchApplications(true)}
              disabled={refreshing || loading}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
              title={t('b.apps.refresh')}
              aria-label={tp('Refresh applications')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[var(--bkc-primary)]' : ''}`} />
            </button>
            <Link
              href="/borrower/apply"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white shadow-xs transition-colors"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{tp('New application')}</span>
            </Link>
          </div>
        }
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <BorrowerStatCard
          label={tp('All applications')}
          value={totalCount.toString()}
          subtext={tp('Since you joined')}
          icon={<FileText className="w-5 h-5 text-[var(--bkc-primary)]" />}
        />
        <BorrowerStatCard
          label={tp('In review')}
          value={inReviewCount.toString()}
          subtext={tp('Being checked by our team')}
          icon={<Clock className="w-5 h-5 text-amber-600" />}
        />
        <BorrowerStatCard
          label={tp('Approved')}
          value={listedCount.toString()}
          subtext={tp('Approved for lenders, or already listed')}
          icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
          highlight={listedCount > 0}
        />
        <BorrowerStatCard
          label={tp('Drafts')}
          value={draftCount.toString()}
          subtext={tp('Not sent yet')}
          icon={<FileText className="w-5 h-5 text-slate-500" />}
        />
      </div>

      {/* Search and Filters Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder={t('b.apps.search')}
            aria-label={tp('Search applications')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0 text-xs">
          <span className="text-xs font-bold text-[var(--bkc-muted)] flex items-center gap-1 mr-1">
            <Filter className="w-3 h-3" /> {tp('Status:')}
          </span>
          {['ALL', 'DRAFT', 'SUBMITTED', 'UNDER_OPERATIONS_REVIEW', 'APPROVED_FOR_NEXT_STAGE', 'WITHDRAWN'].map(
            (status) => (
              <button type="button"
                key={status}
                onClick={() => setFilterStatus(status)}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors shrink-0 text-xs ${
                  filterStatus === status
                    ? 'bg-[var(--bkc-primary)] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {status === 'ALL' ? 'All' : ({ DRAFT: 'Drafts', SUBMITTED: 'Sent', UNDER_OPERATIONS_REVIEW: 'In review', APPROVED_FOR_NEXT_STAGE: 'Approved', WITHDRAWN: 'Withdrawn' } as Record<string, string>)[status] || humanizeCode(status)}
              </button>
            )
          )}
        </div>
      </div>

      {/* Error State */}
      {error && <ErrorState title={t('b.apps.loadError')} message={error} onRetry={fetchApplications} />}

      {/* Applications List */}
      {loading ? (
        <div aria-busy="true" className="p-12 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
          <p className="text-xs font-semibold">{tp('Loading your applications…')}</p>
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <FileText className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-ink dark:text-slate-200">{filterStatus !== 'ALL' || searchQuery ? t('b.apps.nothingMatches') : t('b.apps.none')}</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {filterStatus !== 'ALL' || searchQuery
              ? 'Try a different search or choose All.'
              : 'Start an application and it will appear here.'}
          </p>
          <div className="mt-4">
            <Link
              href="/borrower/apply"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] transition-colors shadow-xs"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>{tp('Start an Application')}</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredApps.map((app) => {
            const principalRupees = Number(app.requestedAmountPaise) / 100;
            const refNumber = app.referenceNumber || `LR-${app.id}`;
            const formattedDate = formatIndiaDate(app.createdAt);

            return (
              <div
                key={app.id}
                className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl hover:border-brand-400 dark:hover:border-brand-800 transition-all shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-bold text-slate-500">{tp('Ref.')} {refNumber}</span>
                    <ApplicationStatusBadge status={app.status} />
                    {app.riskGrade && (
                      <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                        {statusLabel(String(app.riskGrade).startsWith('GRADE_') ? app.riskGrade : `GRADE_${app.riskGrade}`, lang)}
                      </span>
                    )}
                  </div>
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">{app.loanPurpose}</h4>
                  <p className="text-xs text-slate-500">{tp('Created on')} {formattedDate}</p>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-6 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 dark:border-slate-800">
                  <div className="text-left sm:text-right">
                    <span className="text-xs text-[var(--bkc-muted)] font-semibold block">{tp('Amount')}</span>
                    <span className="text-base font-bold text-slate-900 dark:text-white">
                      {formatInr(principalRupees)}
                    </span>
                  </div>

                  <div className="text-left sm:text-right">
                    <span className="text-xs text-[var(--bkc-muted)] font-semibold block">{tp('Tenure')}</span>
                    <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                      {app.requestedTenureMonths} {tp('Months')}
                    </span>
                  </div>

                  <Link
                    href={`/borrower/applications/${app.id}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-[var(--bkc-primary-hover)] hover:text-white text-slate-800 dark:text-slate-200 transition-colors ml-auto sm:ml-0"
                  >
                    <span>{tp('See progress')}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
