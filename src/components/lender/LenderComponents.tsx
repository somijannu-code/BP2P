'use client';

// =============================================================================
// Bankscart Institutional Lender Portal UI Component System
// Phase 20: Complete Lender Portal Modernization
// Design System: Deep Navy, Institutional Indigo, Emerald Accents, Accessible Fintech UI
// =============================================================================

import React from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
  FileText,
  ChevronRight,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  Coins,
} from 'lucide-react';

export function getLenderCsrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const match =
    document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
    document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  return match ? { 'x-csrf-token': match[1] } : {};
}

// -----------------------------------------------------------------------------
// 1. Lender Page Header
// -----------------------------------------------------------------------------
export interface LenderPageHeaderProps {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
}

export function LenderPageHeader({
  title,
  description,
  badge,
  actions,
  breadcrumbs,
}: LenderPageHeaderProps) {
  return (
    <div className="mb-6 space-y-2 border-b border-slate-200/80 pb-5 dark:border-slate-800">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-500">
          <Link href="/lender" className="hover:text-indigo-600 transition-colors">
            Lender Portal
          </Link>
          {breadcrumbs.map((b, idx) => (
            <React.Fragment key={idx}>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              {b.href ? (
                <Link href={b.href} className="hover:text-indigo-600 transition-colors">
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
// 2. Lender Stat Card
// -----------------------------------------------------------------------------
export interface LenderStatCardProps {
  label: string;
  value: string;
  subtext?: string;
  icon: React.ReactNode;
  trend?: { value: string; positive?: boolean };
  highlight?: boolean;
}

export function LenderStatCard({
  label,
  value,
  subtext,
  icon,
  trend,
  highlight = false,
}: LenderStatCardProps) {
  return (
    <div
      className={`rounded-xl border p-5 transition-all shadow-2xs ${
        highlight
          ? 'bg-gradient-to-br from-indigo-50 to-white dark:from-indigo-950/40 dark:to-slate-900 border-indigo-200 dark:border-indigo-800/80'
          : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          {label}
        </span>
        <div
          className={`p-2.5 rounded-lg ${
            highlight
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {icon}
        </div>
      </div>
      <div className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
        {value}
      </div>
      {(subtext || trend) && (
        <div className="mt-2 flex items-center justify-between text-xs">
          {subtext && <span className="text-slate-500 dark:text-slate-400">{subtext}</span>}
          {trend && (
            <span
              className={`font-semibold ${
                trend.positive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {trend.value}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3. Commitment Status Badge
// -----------------------------------------------------------------------------
export function CommitmentStatusBadge({ status }: { status: string }) {
  switch (status) {
    case 'COMMITTED':
    case 'CONFIRMED_PENDING_MATCH':
    case 'ACCEPTED_ALLOCATED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300/50">
          <CheckCircle2 className="w-3 h-3" />
          Committed
        </span>
      );
    case 'CLOSED':
    case 'EXECUTED_SETTLED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-300/50">
          <ShieldCheck className="w-3 h-3" />
          {status === 'EXECUTED_SETTLED' ? 'Active Loan' : 'Closed'}
        </span>
      );
    case 'DRAFT':
    case 'PENDING_CONFIRMATION':
    case 'DRAFT_PENDING_CONFIRMATION':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300/50">
          <Clock className="w-3 h-3" />
          Pending Consent
        </span>
      );
    case 'WITHDRAWN':
    case 'WITHDRAWN_BY_LENDER':
    case 'CANCELLED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {status === 'CANCELLED' ? 'Cancelled' : 'Withdrawn'}
        </span>
      );
    case 'REJECTED_CAP_BREACH':
    case 'EXPIRED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300">
          <XCircle className="w-3 h-3" />
          {status === 'EXPIRED' ? 'Expired' : 'Rejected'}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {status.replace(/_/g, ' ')}
        </span>
      );
  }
}

// -----------------------------------------------------------------------------
// 4. Risk Grade Badge
// -----------------------------------------------------------------------------
export function RiskGradeBadge({ grade }: { grade: string }) {
  const normalized = grade?.toUpperCase().replace(/^GRADE_/, '');
  switch (normalized) {
    case 'A':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300/60">
          Grade A (Prime)
        </span>
      );
    case 'B':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-300/60">
          Grade B (Near-Prime)
        </span>
      );
    case 'C':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300/60">
          Grade C (Moderate Risk)
        </span>
      );
    case 'D':
    case 'E':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300/60">
          Grade {normalized} (High Yield)
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {grade || 'Not assessed'}
        </span>
      );
  }
}

// -----------------------------------------------------------------------------
// 5. KYC Status Indicator
// -----------------------------------------------------------------------------
export function KycStatusIndicator({ status }: { status: string }) {
  if (status === 'ACTIVE' || status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
        <ShieldCheck className="w-3.5 h-3.5" />
        KYC Verified
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
      <AlertTriangle className="w-3.5 h-3.5" />
      KYC Action Required
    </span>
  );
}

// -----------------------------------------------------------------------------
// 6. Model A Compliance Banner
// -----------------------------------------------------------------------------
export function ModelABanner() {
  return (
    <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 flex items-start gap-3">
      <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
      <div className="text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
        <p className="font-bold uppercase tracking-wider text-[11px] text-indigo-700 dark:text-indigo-300">
          Model A — Manual Marketplace & Explicit Individual Lender Selection
        </p>
        <p className="leading-relaxed">
          Bankscart strictly enforces RBI NBFC-P2P Directions 2025: zero algorithmic auto-matching, zero capital pooling, zero platform balance-sheet guarantees, and zero automated fund transfers. Every investment commitment requires explicit affirmative selection by the lender.
        </p>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 7. Statutory Exposure Meter
// -----------------------------------------------------------------------------
export interface StatutoryExposureMeterProps {
  utilizedPaise: string;
  maxCapPaise: string;
  hasCaCert: boolean;
}

export function StatutoryExposureMeter({
  utilizedPaise,
  maxCapPaise,
  hasCaCert,
}: StatutoryExposureMeterProps) {
  const utilized = BigInt(utilizedPaise || 0);
  const maxCap = BigInt(maxCapPaise || 100000000n);
  const pct = maxCap > 0n ? Number((utilized * 10000n) / maxCap) / 100 : 0;
  const utilizedLakhs = (Number(utilized) / 10000000).toFixed(2);
  const maxCapLakhs = (Number(maxCap) / 10000000).toFixed(0);

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
          <Coins className="w-3.5 h-3.5 text-indigo-600" />
          P2P Aggregate Exposure Headroom (RBI Para 26)
        </span>
        <span className="font-bold text-slate-900 dark:text-white">
          ₹{utilizedLakhs}L / ₹{maxCapLakhs}L ({pct.toFixed(1)}%)
        </span>
      </div>

      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
        <div
          className={`h-2 rounded-full transition-all duration-500 ${
            pct > 80
              ? 'bg-rose-600'
              : pct > 50
              ? 'bg-amber-500'
              : 'bg-indigo-600'
          }`}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          Single borrower cap: <strong>₹50,000</strong> (Para 28)
        </span>
        {hasCaCert ? (
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            ✓ CA Net Worth Certified (₹50 Lakh aggregate cap)
          </span>
        ) : (
          <Link href="/lender/limits" className="text-indigo-600 hover:underline">
            Standard ₹10L limit • Verify CA Net Worth Cert for ₹50L cap →
          </Link>
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 8. Lender Empty State
// -----------------------------------------------------------------------------
export interface LenderEmptyStateProps {
  title: string;
  description: string;
  actionText?: string;
  actionHref?: string;
  icon?: React.ReactNode;
}

export function LenderEmptyState({
  title,
  description,
  actionText,
  actionHref,
  icon,
}: LenderEmptyStateProps) {
  return (
    <div className="text-center py-12 px-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
      <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-3">
        {icon || <FileText className="w-6 h-6" />}
      </div>
      <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {actionText && actionHref && (
        <div className="mt-4">
          <Link
            href={actionHref}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs"
          >
            {actionText}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 9. Lender Error State
// -----------------------------------------------------------------------------
export function LenderErrorState({
  title = 'Failed to load data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200">
      <div className="flex items-center gap-2 mb-2 font-bold">
        <AlertCircle className="w-5 h-5 text-rose-600" />
        <span>{title}</span>
      </div>
      <p className="text-xs text-rose-700 dark:text-rose-300 mb-4">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}
