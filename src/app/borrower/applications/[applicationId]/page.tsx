'use client';

// =============================================================================
// Bankscart Borrower Application Detail & Progress Tracking Page
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { SelectField } from '@/components/ui/SelectField';
import { formatIndiaDate, statusLabel, formatInr } from '@/lib/ui/format';
import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import BorrowerIdentityConsentPanel from '@/components/borrower/BorrowerIdentityConsentPanel';
import {
  BorrowerPageHeader,
  ApplicationStatusBadge,
  LoanSummaryCard,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  ChevronRight,
  TrendingUp,
  Percent,
  Calendar,
  AlertCircle,
  ArrowRight,
  Send,
  X,
  RefreshCw,
  Award,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { useI18n } from '@/lib/i18n/client';

interface AuditEvent {
  id: string | number;
  eventType: string;
  payload: any;
  createdAt: string;
}

interface ApplicationDetail {
  id: string | number;
  referenceNumber?: string;
  requestedAmountPaise: string;
  requestedTenureMonths: number;
  loanPurpose: string;
  status: string;
  makerNotes?: string | null;
  returnReason?: string | null;
  informationRequestedItems?: string[] | null;
  riskGrade?: string;
  cibilScore?: number;
  createdAt: string;
  submittedAt?: string;
}

const LIFECYCLE_STAGES = [
  { key: 'DRAFT', label: 'Draft started' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'UNDERWRITING_REVIEW', label: 'In review' },
  { key: 'LISTED', label: 'Shown to lenders' },
  { key: 'FUNDED', label: 'Fully funded' },
  { key: 'AGREEMENT_EXECUTED', label: 'Agreement signed' },
  { key: 'DISBURSED', label: 'Paid out' },
];

export default function ApplicationDetailPage() {
  const { t, lang, tp, tpv } = useI18n();
  const params = useParams();
  const router = useRouter();
  const applicationId = params?.applicationId as string;

  const [application, setApplication] = useState<ApplicationDetail | null>(null);
  const [listing, setListing] = useState<{ id?: string; status: string; targetPaise: string; fundedPaise: string; interestRateBps?: number } | null>(null);
  const [journey, setJourney] = useState<{
    submittedAt: string | null; reviewedAt?: string | null; fundingClosesAt?: string | null; listedAt: string | null; fullyFundedAt: string | null; fundedPercent: number | null;
    agreementId: string | null; agreementStatus: string | null; agreementSignedAt: string | null; paidOutAt: string | null;
  } | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionInProgress, setActionInProgress] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('Change of financial plans');
  const [replyText, setReplyText] = useState('');

  const fetchApplicationDetailsRequest = useCallback(() => {
    if (!applicationId) return;
    return Promise.resolve()
      .then(async () => {
      // 1. Fetch Loan Request details
      const res = await fetch(`/api/v1/loan-requests/${applicationId}`, {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to load application details.');
      }
      setApplication(data.loanRequest);
      setListing(data.listing || null);
      setJourney(data.journey || null);

      // 2. Fetch Lifecycle Audit Events
      try {
        const eventsRes = await fetch(`/api/v1/loan-requests/${applicationId}/events`, {
          credentials: 'same-origin',
        });
        const eventsData = await eventsRes.json();
        if (eventsRes.ok && eventsData.success) {
          setEvents(eventsData.events || []);
        }
      } catch {
        // Events call non-critical
      }
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
    });
  }, [applicationId]);
  const fetchApplicationDetails = () => {
    setLoading(true);
    setError(null);
    return fetchApplicationDetailsRequest();
  };

  useEffect(() => {
    fetchApplicationDetailsRequest();
  }, [fetchApplicationDetailsRequest]);

  // Reply to a "more information" request, or explain corrections on a returned application.
  const handleReply = async (kind: 'respond-info' | 'resubmit') => {
    setActionInProgress(true);
    setError(null);
    try {
      const body = kind === 'respond-info' ? { responseNotes: replyText.trim() } : { correctionExplanation: replyText.trim() };
      const res = await fetch(`/api/v1/loan-requests/${applicationId}/${kind}`, {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw apiError(data, 'Your reply could not be sent.');
      }
      setReplyText('');
      await fetchApplicationDetails();
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setActionInProgress(false);
    }
  };

  // The server refuses the rest: a decided request, or a listing that lenders have already put money towards.
  const requestWithdrawable = Boolean(application) && !['APPROVED_FOR_NEXT_STAGE', 'REJECTED', 'WITHDRAWN', 'CANCELLED', 'FUNDED', 'AGREEMENT_EXECUTED', 'DISBURSED'].includes(application!.status);
  const listingWithdrawable = application?.status === 'APPROVED_FOR_NEXT_STAGE' && Boolean(listing?.id) && ['PENDING_LISTING_REVIEW', 'ACTIVE', 'PAUSED'].includes(listing!.status) && Number(listing!.fundedPaise || 0) === 0;

  const handleWithdraw = async () => {
    setActionInProgress(true);
    setError(null);
    try {
      // Before the decision the request itself is withdrawn; once it is approved and listed, the listing is.
      const res = await fetch(listingWithdrawable ? `/api/v1/marketplace/listings/${listing?.id}/withdraw` : `/api/v1/loan-requests/${applicationId}/withdraw`, {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: withdrawReason }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to withdraw application.');
      }
      setShowWithdrawModal(false);
      await fetchApplicationDetails();
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setActionInProgress(false);
    }
  };

  if (loading) {
    return (
      <div aria-busy="true" className="p-16 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
        <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[var(--bkc-primary)] mb-3" />
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
          {tp('Retrieving Application Record...')}
        </h3>
        <p className="text-xs text-[var(--bkc-muted)] mt-1">{tp('Checking the latest status…')}</p>
      </div>
    );
  }

  if (error || !application) {
    return (
      <div className="space-y-4">
        <BorrowerPageHeader
          title={t('b.app.title')}
          breadcrumbs={[
            { label: tp('Applications'), href: '/borrower/applications' },
            { label: tp('Tracking') },
          ]}
        />
        <ErrorState
          title={t('b.app.notFound')}
          message={error || 'The requested application record could not be found or you do not have permission to view it.'}
          onRetry={fetchApplicationDetails}
        />
      </div>
    );
  }

  const principalRupees = Number(application.requestedAmountPaise) / 100;
  const refNumber = application.referenceNumber || `LR-${application.id}`;

  // Determine active stage index
  // After approval the request's own status stops moving; the listing, agreement and payout records say how far it got.
  const getStageIndex = (status: string) => {
    if (journey?.paidOutAt) return LIFECYCLE_STAGES.length; // every step done
    if (journey?.agreementSignedAt) return 6; // signed, waiting for the payout
    if (journey?.agreementId || journey?.fullyFundedAt || listing?.status === 'FULLY_FUNDED') return 5; // agreement to sign
    switch (status) {
      case 'DRAFT': return 0;
      case 'SUBMITTED': return 1;
      case 'UNDERWRITING_REVIEW':
      case 'UNDER_OPERATIONS_REVIEW':
      case 'RESUBMITTED':
      case 'RETURNED_TO_BORROWER':
      case 'ADDITIONAL_INFORMATION_REQUIRED':
      case 'INFO_REQUESTED': return 2;
      // Approved but not live yet stays on "In review". Once lenders can see it, "Shown to lenders" is done and
      // funding is the step in progress.
      case 'APPROVED_FOR_NEXT_STAGE':
        return journey?.listedAt || (listing && ['ACTIVE', 'FUNDING_IN_PROGRESS', 'PAUSED'].includes(listing.status)) ? 4 : 2;
      case 'FUNDED': return 5;
      case 'AGREEMENT_EXECUTED': return 5;
      case 'DISBURSED': return 6;
      default: return 1;
    }
  };

  const currentStageIndex = getStageIndex(application.status);
  const isTerminal = ['REJECTED', 'WITHDRAWN', 'CANCELLED'].includes(application.status);
  const needsReply = application.status === 'ADDITIONAL_INFORMATION_REQUIRED' || application.status === 'RETURNED_TO_BORROWER';

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={t('b.app.titleRef', { ref: refNumber })}
        description={tpv('Created on {date}', { date: formatIndiaDate(application.createdAt) })}
        badge={<ApplicationStatusBadge status={journey?.paidOutAt ? 'DISBURSED' : application.status} />}
        breadcrumbs={[
          { label: tp('Applications'), href: '/borrower/applications' },
          { label: `#${refNumber}` },
        ]}
        actions={
          <div className="flex items-center gap-2">
            {application.status === 'DRAFT' && (
              // Submission needs the declarations, which the application form collects.
              <Link
                href="/borrower/apply"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white transition-colors shadow-xs"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{tp('Continue application')}</span>
              </Link>
            )}

            {(requestWithdrawable || listingWithdrawable) && (
              <button type="button"
                onClick={() => setShowWithdrawModal(true)}
                disabled={actionInProgress}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>{tp('Withdraw')}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Visual Timeline Progress Tracker */}
      {!isTerminal ? (
        <div className="p-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
          <h4 className="text-xs font-bold text-slate-500 mb-6">
            {tp('Progress')}
          </h4>
          <div className="relative">
            <div className="overflow-x-auto pb-4">
              <div className="min-w-[650px] flex items-start justify-between relative">
                {/* Connecting bar */}
                <div className="absolute top-4 left-6 right-6 h-0.5 bg-slate-200 dark:bg-slate-800 -z-0" />
                <div
                  className="absolute top-4 left-6 h-0.5 bg-[var(--bkc-primary)] transition-all duration-500 -z-0"
                  style={{
                    width: `${Math.min(
                      (currentStageIndex / (LIFECYCLE_STAGES.length - 1)) * 100,
                      100
                    )}%`,
                  }}
                />

                {LIFECYCLE_STAGES.map((stage, idx) => {
                  const isDone = idx < currentStageIndex;
                  const isCurrent = idx === currentStageIndex;
                  const stageDate = ({
                    SUBMITTED: journey?.submittedAt ?? application.submittedAt,
                    UNDERWRITING_REVIEW: journey?.reviewedAt,
                    LISTED: journey?.listedAt,
                    FUNDED: journey?.fullyFundedAt,
                    AGREEMENT_EXECUTED: journey?.agreementSignedAt,
                    DISBURSED: journey?.paidOutAt,
                  } as Record<string, string | null | undefined>)[stage.key];
                  const stageNote = isDone && stageDate
                    ? formatIndiaDate(stageDate)
                    : stage.key === 'FUNDED' && isCurrent && journey?.fundedPercent != null
                    ? tpv('{n}% funded', { n: journey.fundedPercent }) + (journey.fundingClosesAt ? ' · ' + tpv('closes {date}', { date: formatIndiaDate(journey.fundingClosesAt) }) : '')
                    : stage.key === 'AGREEMENT_EXECUTED' && isCurrent
                    ? tp('Waiting for signatures')
                    : '';

                  return (
                    <div key={stage.key} className="flex flex-col items-center text-center relative z-10 w-24">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                          isDone
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : isCurrent
                            ? 'bg-[var(--bkc-primary)] text-white ring-4 ring-blue-100 dark:ring-blue-950/60'
                            : 'bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        {isDone ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                      </div>
                      <span
                        className={`text-xs font-bold mt-2 leading-tight ${
                          isCurrent
                            ? 'text-[var(--bkc-primary)] dark:text-brand-400'
                            : isDone
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-400'
                        }`}
                      >
                        {tp(stage.label)}
                      </span>
                      {stageNote && <span className="text-[11px] text-slate-500 mt-0.5">{stageNote}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-slate-500 shrink-0" />
          <span>
            This application is in a terminal state (<strong>{statusLabel(application.status, lang)}</strong>). No further lifecycle transitions can occur.
          </span>
        </div>
      )}

      {/* Main Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Loan Summary & Risk Assessment */}
        <div className="lg:col-span-2 space-y-6">
          <LoanSummaryCard
            amountPaise={application.requestedAmountPaise}
            tenureMonths={application.requestedTenureMonths}
            purpose={application.loanPurpose}
            status={application.status}
            referenceNumber={refNumber}
            interestRateBps={listing?.interestRateBps}
          />

          {/* Institutional Underwriting Status */}
          <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs space-y-4">
            <h4 className="text-xs font-bold text-slate-500">
              {tp('Our assessment')}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-xs text-[var(--bkc-muted)] font-semibold block">{tp('Risk category')}</span>
                <span className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mt-0.5">
                  <Award className="w-4 h-4 text-purple-600" />
                  {application.riskGrade ? statusLabel(String(application.riskGrade).startsWith('GRADE_') ? application.riskGrade : `GRADE_${application.riskGrade}`, lang) : tp('Not assessed yet')}
                </span>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-xs text-[var(--bkc-muted)] font-semibold block">{tp('Credit score')}</span>
                <span className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mt-0.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  {application.cibilScore ? `${application.cibilScore}` : tp('Not checked yet')}
                </span>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-xs text-[var(--bkc-muted)] font-semibold block">{tp('Lender visibility')}</span>
                <span className="text-sm font-bold text-[var(--bkc-primary)] dark:text-brand-400 mt-0.5 block">
                  {listing?.status === 'ACTIVE' ? 'Open to lenders' : listing?.status === 'FULLY_FUNDED' ? 'Fully funded' : 'Not shown to lenders yet'}
                </span>
              </div>
            </div>

            {needsReply && (
              <div className="p-4 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 space-y-3">
                <div>
                  <span className="font-semibold text-sm text-amber-900 dark:text-amber-200 block">
                    {application.status === 'RETURNED_TO_BORROWER' ? 'Your application needs changes' : 'We need a little more information'}
                  </span>
                  {application.status === 'RETURNED_TO_BORROWER' && application.returnReason && (
                    <p className="text-sm text-amber-900 dark:text-amber-200 mt-1">{application.returnReason}</p>
                  )}
                  {application.status === 'ADDITIONAL_INFORMATION_REQUIRED' &&
                    (Array.isArray(application.informationRequestedItems) && application.informationRequestedItems.length > 0 ? (
                      <ul className="list-disc pl-5 text-sm text-amber-900 dark:text-amber-200 mt-1">
                        {application.informationRequestedItems.map((item, i) => (
                          <li key={i}>{String(item)}</li>
                        ))}
                      </ul>
                    ) : application.makerNotes ? (
                      <p className="text-sm text-amber-900 dark:text-amber-200 mt-1">{application.makerNotes}</p>
                    ) : null)}
                </div>
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  aria-label={tp('Your reply')}
                  placeholder={application.status === 'RETURNED_TO_BORROWER' ? 'Explain what you changed' : 'Your answer'}
                  className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <div className="flex justify-end">
                  <button type="button"
                    onClick={() => handleReply(application.status === 'RETURNED_TO_BORROWER' ? 'resubmit' : 'respond-info')}
                    disabled={actionInProgress || replyText.trim().length < 5}
                    className="px-4 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white disabled:opacity-50"
                  >
                    {actionInProgress ? 'Sending…' : application.status === 'RETURNED_TO_BORROWER' ? 'Send back for review' : 'Send reply'}
                  </button>
                </div>
              </div>
            )}

            {/* F65-27: identity-disclosure consent is required before the loan can be listed */}
            {application.status !== 'DRAFT' && <BorrowerIdentityConsentPanel context="application" />}

            {application.status === 'APPROVED_FOR_NEXT_STAGE' && !(listing && ['ACTIVE', 'FULLY_FUNDED'].includes(listing.status)) && (
              <div className="p-4 bg-paper dark:bg-slate-900/60 border border-rule dark:border-slate-800 rounded-lg text-sm text-ink-soft dark:text-slate-300">
                <span className="font-semibold text-ink dark:text-white block">{tp('Approved')}</span>
                {tp("Your loan has been approved. Our team is preparing the listing; you'll be told when lenders can see it.")}
              </div>
            )}

            {listing && ['ACTIVE', 'FULLY_FUNDED'].includes(listing.status) && (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                <div>
                  <span className="font-bold block">{listing.status === 'FULLY_FUNDED' ? tp('Fully funded') : tp('Lenders can now see your loan')}</span>
                  <span className="text-xs opacity-90">
                    {tpv('{done} of {target} committed so far. Each lender decides for themselves.', { done: formatInr(Number(listing.fundedPaise) / 100), target: formatInr(Number(listing.targetPaise) / 100) })}
                  </span>
                </div>
                <Link
                  href="/borrower/offers"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold text-xs hover:bg-emerald-700 transition-colors shrink-0"
                >
                  {tp("See lender commitments")}
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Audit Event Timeline */}
        <div className="space-y-6">
          <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
            <h4 className="text-xs font-bold text-slate-500 mb-4 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--bkc-primary)]" />
              <span>{tp("Audit Trail & Activity Log")}</span>
            </h4>

            {events.length === 0 ? (
              <div className="text-center py-6 text-xs text-[var(--bkc-muted)]">
                <span>{tp('No audit events recorded yet.')}</span>
              </div>
            ) : (
              <div className="space-y-4">
                {events.map((event, idx) => (
                  <div key={event.id || idx} className="flex gap-3 text-xs">
                    <div className="w-2 h-2 rounded-full bg-[var(--bkc-primary)] mt-1.5 shrink-0" />
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">
                        {event.eventType.replace(/_/g, ' ')}
                      </span>
                      <span className="text-xs text-[var(--bkc-muted)]">
                        {new Date(event.createdAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: 'short',
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Withdraw Modal */}
      {showWithdrawModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-md w-full shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t('b.app.withdraw')}</h3>
              <button type="button"
                onClick={() => setShowWithdrawModal(false)}
                aria-label={tp('Close')}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {tpv('Withdraw application {ref}? This can’t be undone. If lenders can see it, it is removed at once.', { ref: refNumber })}
            </p>
            <div>
              <label htmlFor="withdraw-reason" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp('Reason for Withdrawal')}
              </label>
              <SelectField
                id="withdraw-reason"
                value={withdrawReason}
                onChange={(e) => setWithdrawReason(e.target.value)}
              >
                <option value="Change of financial plans">{tp('Change of financial plans')}</option>
                <option value="Secured alternate financing">{tp('Secured alternate financing')}</option>
                <option value="Requested amount no longer needed">{tp('Requested amount no longer needed')}</option>
                <option value="Terms not acceptable">{tp('Terms not acceptable')}</option>
                <option value="Other">{tp('Other')}</option>
              </SelectField>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button"
                onClick={() => setShowWithdrawModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                {tp("Cancel")}
              </button>
              <button type="button"
                onClick={handleWithdraw}
                disabled={actionInProgress}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700"
              >
                {actionInProgress ? tp('Withdrawing…') : t('b.app.withdraw')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
