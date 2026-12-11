'use client';

// =============================================================================
// Bankscart Institutional Borrower Portal UI Component System
// Phase 19: Complete Borrower Portal Modernization
// Design System: Deep Navy, Vibrant Blue, Emerald Accents, Accessible Fintech UI
// =============================================================================

import React, { useState } from 'react';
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
  DollarSign,
  TrendingUp,
  Percent,
  X,
  AlertCircle,
  Download,
  ExternalLink,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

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
  return (
    <div className="mb-6 space-y-2 border-b border-slate-200/80 pb-5 dark:border-slate-800">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-500">
          <Link href="/borrower" className="hover:text-blue-600 transition-colors">
            Borrower Portal
          </Link>
          {breadcrumbs.map((b, idx) => (
            <React.Fragment key={idx}>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              {b.href ? (
                <Link href={b.href} className="hover:text-blue-600 transition-colors">
                  {b.label}
                </Link>
              ) : (
                <span className="font-semibold text-slate-800 dark:text-slate-200">{b.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h1>
            {badge}
          </div>
          {description && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2.5 shrink-0">{actions}</div>}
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
      className={`p-5 rounded-xl border transition-all shadow-xs ${
        highlight
          ? 'bg-blue-50/70 border-blue-200 dark:bg-blue-950/20 dark:border-blue-900/50'
          : 'bg-white border-slate-200 dark:bg-[#111827] dark:border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{label}</span>
        <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
          {icon}
        </div>
      </div>
      <div className="mt-3">
        <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{value}</div>
        {subtext && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtext}</p>}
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
  const map: Record<string, { label: string; bg: string; text: string; icon: React.ReactNode }> = {
    DRAFT: {
      label: 'Draft',
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-700 dark:text-slate-300',
      icon: <Clock className="w-3 h-3" />,
    },
    SUBMITTED: {
      label: 'Submitted',
      bg: 'bg-blue-100 dark:bg-blue-950/60',
      text: 'text-blue-700 dark:text-blue-300',
      icon: <Clock className="w-3 h-3 text-blue-500" />,
    },
    UNDERWRITING_REVIEW: {
      label: 'Underwriting Review',
      bg: 'bg-amber-100 dark:bg-amber-950/60',
      text: 'text-amber-700 dark:text-amber-300',
      icon: <Clock className="w-3 h-3 text-amber-500" />,
    },
    INFO_REQUESTED: {
      label: 'Info Requested',
      bg: 'bg-purple-100 dark:bg-purple-950/60',
      text: 'text-purple-700 dark:text-purple-300',
      icon: <AlertTriangle className="w-3 h-3 text-purple-500" />,
    },
    APPROVED_FOR_NEXT_STAGE: {
      label: 'Approved & Listed',
      bg: 'bg-emerald-100 dark:bg-emerald-950/60',
      text: 'text-emerald-700 dark:text-emerald-300',
      icon: <CheckCircle2 className="w-3 h-3 text-emerald-500" />,
    },
    REJECTED: {
      label: 'Rejected',
      bg: 'bg-rose-100 dark:bg-rose-950/60',
      text: 'text-rose-700 dark:text-rose-300',
      icon: <XCircle className="w-3 h-3 text-rose-500" />,
    },
    WITHDRAWN: {
      label: 'Withdrawn',
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-600 dark:text-slate-400',
      icon: <X className="w-3 h-3" />,
    },
  };

  const item = map[status] || {
    label: status.replace(/_/g, ' '),
    bg: 'bg-slate-100 dark:bg-slate-800',
    text: 'text-slate-700 dark:text-slate-300',
    icon: <Info className="w-3 h-3" />,
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${item.bg} ${item.text}`}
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
  const isVerified = status === 'VERIFIED';
  const isPending = status === 'PENDING' || status === 'IN_PROGRESS';

  return (
    <div className="flex items-center gap-2 text-xs font-semibold">
      {isVerified ? (
        <span className="flex items-center gap-1.5 text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-900/50">
          <ShieldCheck className="w-3.5 h-3.5" />
          KYC Verified
        </span>
      ) : isPending ? (
        <span className="flex items-center gap-1.5 text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-full border border-amber-200 dark:border-amber-900/50">
          <Clock className="w-3.5 h-3.5" />
          Verification Pending
        </span>
      ) : (
        <span className="flex items-center gap-1.5 text-slate-600 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700">
          <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
          KYC Required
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
  return (
    <nav aria-label="Progress" className="mb-8">
      <ol className="grid grid-cols-2 md:grid-cols-6 gap-2">
        {steps.map((step) => {
          const isDone = step.number < currentStep;
          const isCurrent = step.number === currentStep;

          return (
            <li
              key={step.number}
              className={`p-3 rounded-lg border text-left transition-all ${
                isCurrent
                  ? 'border-blue-600 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/20'
                  : isDone
                  ? 'border-emerald-300 bg-emerald-50/30 dark:border-emerald-900/40 dark:bg-emerald-950/10'
                  : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50 opacity-60'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    isCurrent
                      ? 'bg-blue-600 text-white'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isDone ? '✓' : step.number}
                </span>
                <span
                  className={`text-xs font-semibold truncate ${
                    isCurrent
                      ? 'text-blue-900 dark:text-blue-200'
                      : isDone
                      ? 'text-emerald-900 dark:text-emerald-200'
                      : 'text-slate-500'
                  }`}
                >
                  {step.title}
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
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-xs space-y-5">
      <div>
        <h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3>
        {description && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>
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
        method: 'POST',
        body: formData,
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to upload document.');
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
          {description && <span className="text-[11px] text-slate-500 block mt-0.5">{description}</span>}
        </div>

        <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors shrink-0">
          <UploadCloud className="w-3.5 h-3.5 text-blue-600" />
          <span>{uploading ? 'Encrypting...' : success ? 'Replace File' : 'Choose File'}</span>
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
          <span>Document securely encrypted & vaulted with AES-256-GCM.</span>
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
  interestRateBps = 1350,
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
  const principalRupees = Number(amountPaise) / 100;
  const annualRate = interestRateBps / 100;
  const monthlyRate = annualRate / 12 / 100;
  const emiRupees = Math.round(
    (principalRupees * monthlyRate * Math.pow(1 + monthlyRate, tenureMonths)) /
      (Math.pow(1 + monthlyRate, tenureMonths) - 1)
  );

  return (
    <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <span className="text-[11px] font-mono font-semibold text-slate-500">#{referenceNumber}</span>
          <h4 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{purpose}</h4>
        </div>
        <ApplicationStatusBadge status={status} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 text-xs">
        <div>
          <span className="text-slate-500 block">Principal</span>
          <span className="font-bold text-slate-900 dark:text-white text-sm">
            ₹{principalRupees.toLocaleString('en-IN')}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Tenure</span>
          <span className="font-bold text-slate-900 dark:text-white text-sm">{tenureMonths} Months</span>
        </div>
        <div>
          <span className="text-slate-500 block">Est. Interest Rate</span>
          <span className="font-bold text-slate-900 dark:text-white text-sm">{annualRate}% p.a.</span>
        </div>
        <div>
          <span className="text-slate-500 block">Est. Monthly EMI</span>
          <span className="font-bold text-blue-600 dark:text-blue-400 text-sm">
            ₹{emiRupees.toLocaleString('en-IN')}/mo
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
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="p-8 text-center bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 rounded-xl my-4">
      <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
      <h4 className="text-sm font-bold text-rose-900 dark:text-rose-200">{title}</h4>
      {message && <p className="text-xs text-rose-700 dark:text-rose-300 mt-1 max-w-md mx-auto">{message}</p>}
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-4 px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-800 dark:text-white border border-slate-300 dark:border-slate-600 hover:bg-slate-50 transition-colors shadow-xs"
        >
          Try Again
        </button>
      )}
    </div>
  );
}
