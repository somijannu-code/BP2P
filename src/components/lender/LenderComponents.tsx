'use client';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

// =============================================================================
// Bankscart lender portal components
// Phase 20, restyled in Phase 66 ("the open ledger": plain language, one action colour).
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
  AlertCircle,
  Coins,
} from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { humanizeCode } from '@/lib/ui/format';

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
  const { tp } = useI18n();
  return (
    <div className="mb-6 space-y-2 border-b border-rule pb-5 dark:border-slate-800">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label={tp('Breadcrumb')} className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Link href="/lender" className="hover:text-brand-700 transition-colors">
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
                <span aria-current="page" className="font-semibold text-ink dark:text-slate-200">{b.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-ink dark:text-white">
              {title}
            </h1>
            {badge}
          </div>
          {description && (
            <p className="mt-1 text-sm text-ink-soft dark:text-slate-400 max-w-2xl leading-relaxed">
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
      className={`rounded-xl border p-5 ${
        highlight
          ? 'bg-brand-50 dark:bg-brand-950/40 border-brand-200 dark:border-brand-800/80'
          : 'bg-white dark:bg-slate-900/90 border-rule dark:border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-medium text-ink-muted dark:text-slate-400">
          {label}
        </span>
        <div
          aria-hidden="true"
          className={`p-2 rounded-lg ${
            highlight
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-ink-muted dark:text-slate-300'
          }`}
        >
          {icon}
        </div>
      </div>
      <div className="money text-2xl text-ink dark:text-white">
        {value}
      </div>
      {(subtext || trend) && (
        <div className="mt-2 flex items-center justify-between text-xs">
          {subtext && <span className="text-ink-muted dark:text-slate-400">{subtext}</span>}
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
  const { tp } = useI18n();
  switch (status) {
    case 'COMMITTED':
    case 'CONFIRMED_PENDING_MATCH':
    case 'ACCEPTED_ALLOCATED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300/50">
          <CheckCircle2 className="w-3 h-3" />
          {tp('Committed')}
        </span>
      );
    case 'CLOSED':
    case 'EXECUTED_SETTLED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-300/50">
          <ShieldCheck className="w-3 h-3" />
          {status === 'EXECUTED_SETTLED' ? 'Active loan' : 'Closed'}
        </span>
      );
    case 'DRAFT':
    case 'PENDING_CONFIRMATION':
    case 'DRAFT_PENDING_CONFIRMATION':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300/50">
          <Clock className="w-3 h-3" />
          {tp('Waiting for your confirmation')}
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
          {humanizeCode(status)}
        </span>
      );
  }
}

// -----------------------------------------------------------------------------
// 4. Risk Grade Badge
// -----------------------------------------------------------------------------
export function RiskGradeBadge({ grade, compact = false }: { grade: string; compact?: boolean }) {
  const { tp, tpv } = useI18n();
  const normalized = grade?.toUpperCase().replace(/^GRADE_/, '');
  const base = 'inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-bold border';
  switch (normalized) {
    case 'A':
      return (
        <span className={`${base} bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-300/60`}>
          {compact ? tp('Grade A') : tp('Grade A (lowest risk)')}
        </span>
      );
    case 'B':
      return (
        <span className={`${base} bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary-hover)] dark:text-[#56ccf2] border-[var(--bkc-primary)]/30`}>
          {compact ? tp('Grade B') : tp('Grade B (low risk)')}
        </span>
      );
    case 'C':
      return (
        <span className={`${base} bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300/60`}>
          {compact ? tp('Grade C') : tp('Grade C (moderate risk)')}
        </span>
      );
    case 'D':
    case 'E':
      return (
        <span className={`${base} bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300 border-rose-300/60`}>
          {compact ? tpv('Grade {g}', { g: normalized }) : tpv('Grade {g} (higher risk)', { g: normalized })}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {grade || 'Not assessed'}
        </span>
      );
  }
}

// -----------------------------------------------------------------------------
// 5. KYC Status Indicator
// -----------------------------------------------------------------------------
export function KycStatusIndicator({ status }: { status: string }) {
  const { tp } = useI18n();
  if (status === 'ACTIVE' || status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
        <ShieldCheck className="w-3.5 h-3.5" />
        {tp('Identity verified')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
      <AlertTriangle className="w-3.5 h-3.5" />
      {tp('Identity check needed')}
    </span>
  );
}

// -----------------------------------------------------------------------------
// 6. Model A Compliance Banner
// -----------------------------------------------------------------------------
export function ModelABanner() {
  const { tp } = useI18n();
  // Shown where a lender commits (Model A, RBI NBFC-P2P Directions): every commitment is the lender's own choice.
  return (
    <div className="flex items-start gap-3 rounded-xl border border-rule bg-white p-4 text-sm text-ink-soft dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
      <p>
        <strong className="font-semibold text-ink dark:text-white">{tp('You choose this loan yourself.')}</strong> <LegalPhrase text={'Nothing is invested automatically, money is never pooled, and Bankscart does not guarantee repayment. Your principal is at risk.'} />
      </p>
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
  const { tp, tpv } = useI18n();
  const utilized = BigInt(utilizedPaise || 0);
  const maxCap = BigInt(maxCapPaise || 100000000n);
  const pct = maxCap > 0n ? Number((utilized * 10000n) / maxCap) / 100 : 0;
  const utilizedLakhs = (Number(utilized) / 10000000).toFixed(2);
  const maxCapLakhs = (Number(maxCap) / 10000000).toFixed(0);

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
          <Coins className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
          {tp('Your P2P lending limit')}
        </span>
        <span className="font-bold text-slate-900 dark:text-white">
          {tpv('₹{used} lakh of ₹{cap} lakh used ({pct}%)', { used: utilizedLakhs, cap: maxCapLakhs, pct: pct.toFixed(1) })}
        </span>
      </div>

      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
        <div
          className={`h-2 rounded-full transition-all duration-500 ${
            pct > 80
              ? 'bg-rose-600'
              : pct > 50
              ? 'bg-amber-500'
              : 'bg-brand-600'
          }`}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>
          {tp('Up to')} <strong>₹50,000</strong> {tp('per borrower')}
        </span>
        {hasCaCert ? (
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            {tp('Net-worth certificate verified: limit ₹50 lakh')}
          </span>
        ) : (
          <Link href="/lender/limits" className="text-brand-700 underline underline-offset-2 hover:no-underline">
            {tp('Limit ₹10 lakh. Add a CA net-worth certificate to raise it to ₹50 lakh')}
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
  illustration?: 'portfolio' | 'loans' | 'error' | 'identity' | 'success' | 'welcome';
}

export function LenderEmptyState({
  title,
  description,
  actionText,
  actionHref,
  icon,
  illustration,
}: LenderEmptyStateProps) {
  return (
    <EmptyState
      title={title}
      description={description}
      illustration={illustration}
      icon={!illustration ? (icon || <FileText className="w-6 h-6" />) : undefined}
      action={actionText && actionHref ? { label: actionText, href: actionHref } : undefined}
    />
  );
}

// -----------------------------------------------------------------------------
// 9. Lender Error State
// -----------------------------------------------------------------------------
export function LenderErrorState({
  title = "Couldn't load this page",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  const { tp } = useI18n();
  return (
    <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200">
      <div className="flex items-center gap-2 mb-2 font-bold">
        <AlertCircle className="w-5 h-5 text-rose-600" />
        <span>{tp(title)}</span>
      </div>
      <p className="text-sm text-rose-700 dark:text-rose-300 mb-4">{message}</p>
      {onRetry && (
        <button type="button"
          onClick={onRetry}
          className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors"
        >
          {tp("Try again")}
        </button>
      )}
    </div>
  );
}
