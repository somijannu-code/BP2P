'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart borrower portal components
// Phase 19, restyled in Phase 66 ("the open ledger"): ink text, Bankscart blue actions,
// thin rules instead of shadows, plain-language labels.
// =============================================================================

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
  FileText,
  UploadCloud,
  ChevronRight,
  ShieldCheck,
  ArrowRight,
  Info,
  Calendar,
  TrendingUp,
  Percent,
  X,
  AlertCircle,
  Download,
  ExternalLink,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr } from '@/lib/ui/format';
import { csrfHeaders } from '@/lib/client/csrf-headers';

// -----------------------------------------------------------------------------
// 1. Borrower Page Header
// -----------------------------------------------------------------------------
export interface BorrowerPageHeaderProps {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
}

export function BorrowerPageHeader({
  title,
  description,
  badge,
  actions,
  breadcrumbs,
}: BorrowerPageHeaderProps) {
  const { tp } = useI18n();
  return (
    <div className="mb-6 space-y-2 border-b border-rule pb-5 dark:border-slate-800">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label={tp('Breadcrumb')} className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Link href="/borrower" className="hover:text-brand-700 transition-colors">
            {tp('Home')}
          </Link>
          {breadcrumbs.map((b, idx) => (
            <React.Fragment key={idx}>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              {b.href ? (
                <Link href={b.href} className="hover:text-brand-700 transition-colors">
                  {b.label}
                </Link>
              ) : (
                <span aria-current="page" className="font-medium text-ink dark:text-slate-200">{b.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-ink dark:text-white">
              {title}
            </h1>
            {badge}
          </div>
          {description && (
            <p className="mt-1 text-sm text-ink-muted dark:text-slate-400 max-w-2xl leading-relaxed">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0 max-w-full">{actions}</div>}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 2. Borrower Stat Card
// -----------------------------------------------------------------------------
export interface BorrowerStatCardProps {
  label: string;
  value: string;
  subtext?: string;
  icon: React.ReactNode;
  trend?: { value: string; positive?: boolean };
  highlight?: boolean;
}

export function BorrowerStatCard({
  label,
  value,
  subtext,
  icon,
  trend,
  highlight = false,
}: BorrowerStatCardProps) {
  return (
    <div
      className={`p-5 rounded-2xl border shadow-[var(--bkc-shadow-sm)] ${
        highlight
          ? 'bkc-kpi-highlight'
          : 'bg-[var(--bkc-surface)] border-[var(--bkc-rule)]'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm text-ink-muted">{label}</span>
        <div className="text-ink-muted [&>svg]:text-current" aria-hidden="true">
          {icon}
        </div>
      </div>
      <div className="mt-3">
        <div className="money text-2xl text-ink dark:text-white">{value}</div>
        {subtext && <p className="mt-1 text-xs text-ink-muted dark:text-slate-400">{subtext}</p>}
        {trend && (
          <div className="mt-2 flex items-center gap-1 text-xs font-medium">
            <span className={trend.positive ? 'text-emerald-600' : 'text-slate-500'}>{trend.value}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3. Application Status Badge
// -----------------------------------------------------------------------------
export function ApplicationStatusBadge({ status }: { status: string }) {
  const { tp } = useI18n();
  const map: Record<string, { label: string; bg: string; text: string; icon: React.ReactNode }> = {
    DRAFT: {
      label: tp('Draft'),
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-700 dark:text-slate-300',
      icon: <Clock className="w-3 h-3" />,
    },
    DISBURSED: {
      label: tp('Paid out'),
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-600" />,
    },
    SUBMITTED: {
      label: tp('Submitted'),
      bg: 'bg-blue-100 dark:bg-blue-950/60',
      text: 'text-[var(--bkc-primary)] dark:text-blue-300',
      icon: <Clock className="w-3 h-3 text-[var(--bkc-primary)]" />,
    },
    UNDERWRITING_REVIEW: {
      label: tp('In review'),
      bg: 'bg-amber-100 dark:bg-amber-950/60',
      text: 'text-amber-700 dark:text-amber-300',
      icon: <Clock className="w-3 h-3 text-amber-500" />,
    },
    INFO_REQUESTED: {
      label: tp('More information needed'),
      bg: 'bg-purple-100 dark:bg-purple-950/60',
      text: 'text-purple-700 dark:text-purple-300',
      icon: <AlertTriangle className="w-3 h-3 text-purple-500" />,
    },
    APPROVED_FOR_NEXT_STAGE: {
      label: tp('Approved'),
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-500" />,
    },
    REJECTED: {
      label: tp('Not approved'),
      bg: 'bg-rose-100 dark:bg-rose-950/60',
      text: 'text-rose-700 dark:text-rose-300',
      icon: <XCircle className="w-3 h-3 text-rose-500" />,
    },
    // Phase 94: steps after approval (src/lib/borrower/request-progress.ts).
    REVIEW: {
      label: tp('In review'),
      bg: 'bg-blue-100 dark:bg-blue-950/60',
      text: 'text-[var(--bkc-primary)] dark:text-blue-300',
      icon: <Clock className="w-3 h-3 text-[var(--bkc-primary)]" />,
    },
    APPROVED: {
      label: tp('Approved'),
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-500" />,
    },
    OPEN_TO_LENDERS: {
      label: tp('Open to lenders'),
      bg: 'bg-blue-100 dark:bg-blue-950/60',
      text: 'text-[var(--bkc-primary)] dark:text-blue-300',
      icon: <Clock className="w-3 h-3 text-[var(--bkc-primary)]" />,
    },
    FULLY_FUNDED: {
      label: tp('Fully funded'),
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-500" />,
    },
    AGREEMENT: {
      label: tp('Agreement stage'),
      bg: 'bg-blue-100 dark:bg-blue-950/60',
      text: 'text-[var(--bkc-primary)] dark:text-blue-300',
      icon: <Clock className="w-3 h-3 text-[var(--bkc-primary)]" />,
    },
    PAID_OUT: {
      label: tp('Paid out'),
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-500" />,
    },
    REPAID: {
      label: tp('Repaid and closed'),
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-500" />,
    },
    NOT_FUNDED: {
      label: tp('Not fully funded in time'),
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-600 dark:text-slate-400',
      icon: <X className="w-3 h-3" />,
    },
    NOT_APPROVED: {
      label: tp('Not approved'),
      bg: 'bg-rose-100 dark:bg-rose-950/60',
      text: 'text-rose-700 dark:text-rose-300',
      icon: <XCircle className="w-3 h-3 text-rose-500" />,
    },
    WITHDRAWN: {
      label: tp('Withdrawn'),
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-600 dark:text-slate-400',
      icon: <X className="w-3 h-3" />,
    },
  };

  const item = map[status] || {
    label: tp(humanizeCode(status)),
    bg: 'bg-slate-100 dark:bg-slate-800',
    text: 'text-slate-700 dark:text-slate-300',
    icon: <Info className="w-3 h-3" />,
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${item.bg} ${item.text}`}
    >
      {item.icon}
      {item.label}
    </span>
  );
}

// -----------------------------------------------------------------------------
// 4. KYC Status Indicator
// -----------------------------------------------------------------------------
export function KycStatusIndicator({ status }: { status: string }) {
  const { tp } = useI18n();
  const isVerified = status === 'VERIFIED';
  // PENDING means verification hasn't been completed (often not started): ask the borrower to verify.
  // Only a submitted check under review counts as in progress.
  const isPending = status === 'IN_REVIEW' || status === 'IN_PROGRESS';

  return (
    <div className="flex items-center gap-2 text-xs font-semibold">
      {isVerified ? (
        <span className="flex items-center gap-1.5 text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-900/50">
          <ShieldCheck className="w-3.5 h-3.5" />
          {tp('Identity verified')}
        </span>
      ) : isPending ? (
        <span className="flex items-center gap-1.5 text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-full border border-amber-200 dark:border-amber-900/50">
          <Clock className="w-3.5 h-3.5" />
          {tp('Verification in progress')}
        </span>
      ) : (
        <span className="flex items-center gap-1.5 text-slate-600 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700">
          <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
          {tp('Verify your identity')}
        </span>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 5. Loan Application Stepper
// -----------------------------------------------------------------------------
export interface StepItem {
  number: number;
  title: string;
  description?: string;
}

export function LoanApplicationStepper({
  steps,
  currentStep,
}: {
  steps: StepItem[];
  currentStep: number;
}) {
  const { tp, tpv } = useI18n();
  const activeStepRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    const el = activeStepRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentStep]);

  return (
    <nav aria-label={tp('Progress')} className="mb-8">
      <p className="sm:hidden text-xs font-medium text-ink-muted mb-1.5">
        {tpv('Step {n} of {total}', { n: currentStep, total: steps.length })}
      </p>
      <ol
        className={
          steps.length <= 3
            ? 'grid grid-cols-3 gap-1.5 sm:gap-2'
            : 'flex items-stretch gap-1 overflow-x-auto pb-1.5 -mx-1 px-1 xl:gap-2'
        }
      >
        {steps.map((step) => {
          const isDone = step.number < currentStep;
          const isCurrent = step.number === currentStep;
          const compactThree = steps.length <= 3;

          return (
            <li
              key={step.number}
              ref={isCurrent ? activeStepRef : null}
              aria-current={isCurrent ? 'step' : undefined}
              className={`${compactThree ? 'min-w-0' : 'shrink-0 xl:flex-1'} px-2 py-2 sm:px-2.5 sm:py-2 rounded-lg border transition-all ${
                isCurrent
                  ? 'border-brand-600 bg-brand-50/60 dark:border-brand-500 dark:bg-brand-950/20'
                  : isDone
                  ? 'border-credit/30 bg-credit-soft/60 dark:border-emerald-900/40 dark:bg-emerald-950/10'
                  : 'border-rule bg-white dark:border-slate-800 dark:bg-slate-900/50 text-ink-muted'
              }`}
            >
              <div
                className={
                  compactThree
                    ? 'flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 sm:gap-2 text-center sm:text-left'
                    : 'flex items-center justify-start gap-1 xl:gap-1.5 whitespace-nowrap'
                }
              >
                <span
                  className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] xl:text-xs font-semibold ${
                    isCurrent
                      ? 'bg-brand-600 text-white'
                      : isDone
                      ? 'bg-credit text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isDone ? '✓' : step.number}
                </span>
                <span
                  className={`${compactThree ? 'text-[11px] sm:text-xs leading-tight break-words' : 'text-[11px] xl:text-xs leading-snug'} font-medium ${
                    isCurrent
                      ? 'text-brand-800 dark:text-brand-200'
                      : isDone
                      ? 'text-credit dark:text-emerald-200'
                      : 'text-ink-muted'
                  }`}
                >
                  {tp(step.title)}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// -----------------------------------------------------------------------------
// 6. Form Section Container
// -----------------------------------------------------------------------------
export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bkc-card p-5 sm:p-6 space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-ink dark:text-white">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-ink-muted dark:text-slate-400">{description}</p>
        )}
      </div>
      <div className="pt-2">{children}</div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 7. Document Upload Field
// -----------------------------------------------------------------------------
export interface DocumentUploadFieldProps {
  label: string;
  documentType: string;
  description?: string;
  onUploadSuccess?: () => void;
}

export function DocumentUploadField({
  label,
  documentType,
  description,
  onUploadSuccess,
}: DocumentUploadFieldProps) {
  const { tp } = useI18n();
  const [uploading, setUploading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);
    setSuccess(false);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('documentType', documentType);

      const res = await fetch('/api/v1/borrower/documents', {
        method: 'POST', headers: { ...csrfHeaders() },
        body: formData,
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to upload document.');
      }
      setSuccess(true);
      if (onUploadSuccess) onUploadSuccess();
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-bold text-slate-900 dark:text-white block">{label}</span>
          {description && <span className="text-xs text-slate-500 block mt-0.5">{description}</span>}
        </div>

        <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors shrink-0">
          <UploadCloud className="w-3.5 h-3.5 text-brand-600" />
          <span>{uploading ? 'Uploading…' : success ? 'Replace file' : 'Choose file'}</span>
          <input
            type="file"
            accept=".pdf,.png,.jpeg,.jpg"
            onChange={handleFileChange}
            disabled={uploading}
            className="hidden"
          />
        </label>
      </div>

      {success && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-emerald-600 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{tp('Uploaded. Your document is stored encrypted.')}</span>
        </div>
      )}
      {error && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-rose-600 font-medium">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 8. Loan Summary Card
// -----------------------------------------------------------------------------
export function LoanSummaryCard({
  amountPaise,
  tenureMonths,
  interestRateBps,
  purpose,
  status,
  referenceNumber,
}: {
  amountPaise: string | bigint;
  tenureMonths: number;
  interestRateBps?: number;
  purpose: string;
  status: string;
  referenceNumber: string;
}) {
  const { tp } = useI18n();
  const principalRupees = Number(amountPaise) / 100;
  // No invented rate: the rate is set when the loan is approved and listed.
  const hasRate = typeof interestRateBps === 'number' && interestRateBps > 0;
  const annualRate = hasRate ? interestRateBps / 100 : 0;
  const monthlyRate = annualRate / 12 / 100;
  const emiRupees = hasRate
    ? Math.round(
        (principalRupees * monthlyRate * Math.pow(1 + monthlyRate, tenureMonths)) /
          (Math.pow(1 + monthlyRate, tenureMonths) - 1)
      )
    : null;

  return (
    <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <span className="text-xs text-ink-muted">{tp('Ref.')} {referenceNumber}</span>
          <h3 className="text-base font-semibold text-ink dark:text-white mt-0.5">{purpose}</h3>
        </div>
        <ApplicationStatusBadge status={status} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 text-xs">
        <div>
          <span className="text-slate-500 block">{tp('Principal')}</span>
          <span className="font-bold text-slate-900 dark:text-white text-sm">
            {formatInr(principalRupees)}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">{tp('Tenure')}</span>
          <span className="font-semibold text-ink dark:text-white text-sm">{tenureMonths} {tp('months')}</span>
        </div>
        <div>
          <span className="text-ink-muted block">{tp('Interest rate')}</span>
          <span className="font-bold text-slate-900 dark:text-white text-sm">
            {hasRate ? `${annualRate}% p.a.` : 'Set when approved'}
          </span>
        </div>
        <div>
          <span className="text-ink-muted block">{tp('EMI')}</span>
          <span className="money text-brand-700 dark:text-brand-300 text-sm">
            {emiRupees !== null ? `${formatInr(emiRupees)}/mo` : 'After approval'}
          </span>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 9. Error State Component
// -----------------------------------------------------------------------------
export function ErrorState({
  title = "We couldn't load this",
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  const { tp } = useI18n();
  return (
    <div role="alert" className="p-6 bg-debit-soft dark:bg-rose-950/20 border border-debit/20 dark:border-rose-900/50 rounded-xl my-4">
      <AlertTriangle className="w-6 h-6 text-debit mb-2" aria-hidden="true" />
      <h2 className="text-base font-semibold text-ink dark:text-rose-200">{tp(title)}</h2>
      {message && <p className="text-sm text-ink-soft dark:text-rose-300 mt-1 max-w-md">{message}</p>}
      {onRetry && (
        <button
          onClick={onRetry}
          type="button"
          className="mt-4 px-4 py-2 rounded-lg text-sm font-semibold bg-white dark:bg-slate-800 text-ink dark:text-white border border-rule dark:border-slate-600 hover:bg-slate-50 transition-colors"
        >
          {tp("Try again")}
        </button>
      )}
    </div>
  );
}
