'use client';

// =============================================================================
// Shared Admin UI Components & CSRF Helper
// Phase 21: Admin, Operations & Compliance Portal
// Institutional control-centre UI primitives (no fake metrics, no unnecessary motion)
// =============================================================================

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, ChevronRight, Lock, RefreshCw, ShieldAlert } from 'lucide-react';

export function getAdminCsrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const match =
    document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
    document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  if (!match) return {};
  return { 'x-csrf-token': decodeURIComponent(match[1]) };
}

export function AdminPageHeader({
  title,
  description,
  badge,
  actions,
  breadcrumbs,
}: {
  title: string;
  description: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: Array<{ label: string; href?: string }>;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
      <div className="space-y-1">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="flex items-center gap-1.5 text-xs text-slate-500">
            <Link href="/admin" className="hover:text-slate-800 dark:hover:text-slate-200">
              Admin Control Centre
            </Link>
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={i}>
                <ChevronRight className="w-3 h-3" />
                {b.href ? (
                  <Link href={b.href} className="hover:text-slate-800 dark:hover:text-slate-200">
                    {b.label}
                  </Link>
                ) : (
                  <span className="font-medium text-slate-700 dark:text-slate-300">{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          {badge}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-3xl leading-relaxed">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function AdminSandboxBanner() {
  return (
    <div className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-900/80 bg-amber-50/80 dark:bg-amber-950/30 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
      <div>
        <span className="font-bold uppercase tracking-wider text-[11px]">
          Pre-Registration Sandbox Control Plane — Model A Only
        </span>
        <p className="mt-0.5 leading-relaxed">
          Escrow settlement rails, live bank disbursements, UIDAI/NSDL KYC TSPs, KMS/WORM storage, and regulated Aadhaar eSign remain <span className="font-mono font-semibold">NOT_INTEGRATED</span>. Automatic matching and capital pooling are strictly disabled.
        </p>
      </div>
    </div>
  );
}

export function AdminStatCard({
  label,
  value,
  subtext,
  href,
  highlight = false,
}: {
  label: string;
  value: string | number;
  subtext?: string;
  href?: string;
  highlight?: boolean;
}) {
  const inner = (
    <div
      className={`p-4 rounded-xl border transition-colors ${
        highlight
          ? 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20'
          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
      }`}
    >
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{value}</div>
      {subtext && <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{subtext}</div>}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block hover:opacity-90">
        {inner}
      </Link>
    );
  }
  return inner;
}

export function AdminStatusBadge({ status }: { status: string }) {
  const s = String(status || 'UNKNOWN').toUpperCase();
  let cls = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  if (
    ['VERIFIED', 'APPROVED', 'ACTIVE', 'COMMITTED', 'COMPLETED', 'RESOLVED', 'CLOSED', 'FORMALLY_APPROVED', 'PRE_DISBURSEMENT_READY', 'ALL_PARTIES_ACCEPTED'].includes(s)
  ) {
    cls = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300';
  } else if (
    ['PENDING', 'PENDING_CONFIRMATION', 'MANUAL_REVIEW', 'MAKER_RECOMMENDED', 'UNDER_REVIEW', 'SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'IN_PROGRESS', 'PENDING_APPROVAL'].includes(s)
  ) {
    cls = 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300';
  } else if (
    ['REJECTED', 'FAILED', 'BLOCKED', 'SUSPENDED', 'OVERDUE', 'PRODUCTION_BLOCKED', 'ESCALATED_TO_GRO', 'ESCALATED_OMBUDSMAN', 'WITHDRAWN'].includes(s)
  ) {
    cls = 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300';
  }

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${cls}`}>
      {s}
    </span>
  );
}

export function AdminErrorState({
  title,
  message,
  onRetry,
  forbidden = false,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
  forbidden?: boolean;
}) {
  return (
    <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 space-y-3">
      <div className="flex items-start gap-3">
        {forbidden ? (
          <Lock className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
        ) : (
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
        )}
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200">{title}</h3>
          <p className="text-xs text-rose-800 dark:text-rose-300">{message}</p>
        </div>
      </div>
      {onRetry && !forbidden && (
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry Request
        </button>
      )}
    </div>
  );
}

export function AdminEmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-1">
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{description}</p>
    </div>
  );
}

export function AdminLoadingSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-14 rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
        ))}
      </div>
      <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}
