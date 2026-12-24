'use client';

// =============================================================================
// Shared Admin UI Components & CSRF Helper
// Phase 21: Admin, Operations & Compliance Portal
// Institutional control-centre UI primitives (no fake metrics, no unnecessary motion)
// =============================================================================

import React from 'react';
import Link from 'next/link';
import { EmptyState } from '@/components/ui/EmptyState';
import { AlertTriangle, ChevronRight, Lock, RefreshCw } from 'lucide-react';
import { statusLabel } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';

// Phase 66: plain words for the system codes staff see most. Anything not listed falls back
// to humanizeCode ("UNDERWRITING_REVIEW" → "Underwriting review"). Display only — codes sent
// to the server are unchanged.
const ADMIN_LABELS: Record<string, string> = {
  SIMULATED_SANDBOX_PROVIDER: 'Simulated provider (sandbox)',
  SANDBOX_PENNY_DROP_MOCK: 'Simulated bank check (sandbox)',
  IDENTITY_SERVICE_SANDBOX: 'Simulated identity service (sandbox)',
  SANDBOX: 'Sandbox',
  SIMULATED: 'Simulated',
  LIVE: 'Live',
  MANUAL: 'Manual review',
  PAN: 'PAN check',
  AADHAAR: 'Aadhaar check',
  BANK_ACCOUNT: 'Bank account check',
  SMS_CONTACT_CHANGE_CODE: 'Code to confirm a mobile number', CONTACT_CHANGE_CODE: 'Code to confirm a new email',
  SMS_CONTACT_CHANGED_OLD: 'Warning to the old mobile number', CONTACT_CHANGED_OLD: 'Warning to the old email',
  CKYC: 'CKYC record check',
  FACE_MATCH: 'Face match',
  PENDING: 'Pending',
  MANUAL_REVIEW: 'Needs manual review',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
  FAILED: 'Failed',
  MAKER_RECOMMENDED: 'Maker recommended',
  PENDING_APPROVAL: 'Waiting for checker',
  PRODUCTION_BLOCKED: 'Blocked for live use',
  ESCALATED_TO_GRO: 'Escalated to grievance officer',
  ESCALATED_OMBUDSMAN: 'Escalated to RBI Ombudsman',
  LOCAL_SANDBOX_PRE_REGISTRATION: 'Sandbox (before RBI registration)',
  NOT_INTEGRATED: 'Not connected',
  BORROWER: 'Borrower',
  LENDER: 'Lender',
  INDIVIDUAL_LENDER: 'Individual lender',
  INSTITUTIONAL_LENDER: 'Institutional lender',
  ADMIN: 'Admin',
  SYSTEM: 'System',
  // Loan formation and underwriting checks (staff see the label; the code stays in the tooltip / mono line)
  FUNDING_TARGET_MATCH: 'Commitments match the loan amount',
  BORROWER_STATUS_ACTIVE: 'Borrower account active',
  BORROWER_STATUTORY_CAP: 'Borrower within the RBI borrowing cap',
  LENDER_STATUTORY_CAPS: 'Lenders within the RBI lending caps',
  SINGLE_BORROWER_CAP: 'Within the ₹50,000 per-borrower cap',
  STATUTORY_LENDER_AGGREGATE_CAP_EXCEEDED: 'A lender would exceed the RBI aggregate cap',
  CONSENT_INTEGRITY: 'Consents recorded and intact',
  TERMS_COMPATIBILITY: 'Loan terms match the listing',
  MARKETPLACE_LISTING_STATE: 'Listing in the right state',
  VERIFICATION_PREREQUISITE: 'Identity checks complete',
  STATUTORY_REQUIREMENT: 'RBI requirement',
  OPERATIONAL_CONTROL: 'Operational control',
  PLATFORM_SECURITY: 'Platform security',
  ALL_GATES_PASSED: 'All checks passed',
  GATES_FAILED: 'Some checks failed',
  FORMATION_READY: 'Ready to form the loan',
  FORMATION_BLOCKED: 'Loan formation blocked',
  FULLY_COMMITTED: 'Fully committed',
  PARTIALLY_COMMITTED: 'Partly committed',
  OVER_COMMITTED: 'Over-committed',
  NO_COMMITMENTS: 'No commitments yet',
  NO_LISTING: 'No listing',
  COMMITMENTS_INVALID: 'Some commitments are no longer valid',
  COMMITMENTS_REQUIRE_REVALIDATION: 'Commitments need re-checking',
  READINESS_INVALIDATED: 'Readiness no longer valid',
  READINESS_REVOKED: 'Readiness withdrawn',
  ELIGIBILITY_SERVICE_ERROR: 'Eligibility check could not run',
  RECOMMEND_FORMATION: 'Recommended: form the loan',
  RECOMMEND_BLOCK: 'Recommended: block',
  APPROVE_FOR_NEXT_STAGE: 'Approve for next stage',
  APPROVED_FOR_NEXT_STAGE: 'Approved for next stage',
  APPROVE_RECOMMENDATION: 'Recommended: approve',
  DECLINE_RECOMMENDATION: 'Recommended: decline',
  REQUEST_MORE_INFORMATION: 'Ask for more information',
  ADDITIONAL_INFORMATION_REQUIRED: 'More information needed',
  RETURN_TO_BORROWER: 'Return to borrower',
  RETURNED_TO_BORROWER: 'Returned to borrower',
  INSUFFICIENT_EVIDENCE: 'Not enough evidence',
  INTERNAL_UNDERWRITING: 'Internal credit review',
  UNDER_OPERATIONS_REVIEW: 'Under operations review',
  READY_FOR_SUBMISSION: 'Ready to submit',
  MAKER_REVIEW_SUBMITTED: 'Maker review submitted',
  CHECKER_DECISION_RECORDED: 'Checker decision recorded',
  EVALUATION_COMPLETED: 'Check completed',
  WRITTEN_OFF: 'Written off',
  DISBURSED: 'Paid out',
  OPERATIONS_MAKER: 'Operations (maker)',
  OPERATIONS_CHECKER: 'Operations (checker)',
};

/** Replaces system codes inside free text (e.g. "FUNDING_TARGET_MATCH failed") with staff labels; stored data is unchanged. */
export function plainCodesInText(text?: string | null): string {
  return String(text ?? '').replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (code) => adminLabel(code));
}

/** A staff label with its system code underneath, for screens where staff may need the code (audit, support). */
export function StaffCode({ code, className = '' }: { code?: string | null; className?: string }) {
  const c = String(code ?? '').trim();
  if (!c) return <span className={className}>—</span>;
  const label = adminLabel(c);
  return (
    <span className={`inline-flex flex-col ${className}`}>
      <span>{label}</span>
      {label !== c && <span className="font-mono text-[11px] text-[var(--bkc-muted)]">{c}</span>}
    </span>
  );
}

/** Plain-language label for a system code (display only). */
export function adminLabel(code?: string | null): string {
  const c = String(code ?? '').trim();
  if (!c) return '—';
  return ADMIN_LABELS[c.toUpperCase()] || statusLabel(c);
}

export const getAdminCsrfHeaders = csrfHeaders;

export function AdminPageHeader({
  title,
  description,
  badge,
  actions,
  breadcrumbs,
}: {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: Array<{ label: string; href?: string }>;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-[var(--bkc-rule)]">
      <div className="space-y-1 min-w-0">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--bkc-muted)]">
            <Link href="/admin" className="hover:text-[var(--bkc-ink)]">
              Staff console
            </Link>
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={i}>
                <ChevronRight className="w-3 h-3 shrink-0" />
                {b.href ? (
                  <Link href={b.href} className="hover:text-[var(--bkc-ink)]">
                    {b.label}
                  </Link>
                ) : (
                  <span className="font-medium text-[var(--bkc-body)]">{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--bkc-ink)]">{title}</h1>
          {badge}
        </div>
        {description && <p className="text-sm text-[var(--bkc-muted)] max-w-3xl leading-relaxed">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">{actions}</div>}
    </div>
  );
}

/**
 * Phase 66: the sandbox status is shown once, in the portal shell's ribbon. This banner is kept
 * as a no-op so existing imports compile; it no longer repeats the notice on every page.
 */
export function AdminSandboxBanner() {
  return null;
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
      className={`p-4 sm:p-5 rounded-2xl border transition-all shadow-[var(--bkc-shadow-sm)] ${
        highlight
          ? 'bkc-kpi-highlight'
          : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)]'
      }`}
    >
      <div className="text-xs font-semibold text-[var(--bkc-muted)]">
        {label}
      </div>
      <div className="bkc-money mt-1.5 text-2xl text-[var(--bkc-ink)]">{value}</div>
      {subtext && <div className="mt-1 text-xs text-[var(--bkc-muted)]">{subtext}</div>}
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
    ['VERIFIED', 'APPROVED', 'ACTIVE', 'COMMITTED', 'COMPLETED', 'RESOLVED', 'CLOSED', 'FORMALLY_APPROVED', 'PRE_DISBURSEMENT_READY', 'ALL_PARTIES_ACCEPTED',
      'KYC_VERIFIED', 'DISBURSED', 'PAID', 'SETTLED', 'FULLY_FUNDED', 'FUNDED', 'CONSUMED', 'APPROVED_FOR_NEXT_STAGE', 'APPROVED_FOR_LISTING', 'FORMATION_READY'].includes(s)
  ) {
    cls = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300';
  } else if (
    ['PENDING', 'PENDING_CONFIRMATION', 'MANUAL_REVIEW', 'MAKER_RECOMMENDED', 'UNDER_REVIEW', 'SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'IN_PROGRESS', 'PENDING_APPROVAL',
      'KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS', 'PENDING_REVIEW', 'PENDING_LISTING_REVIEW', 'PENDING_VERIFICATION', 'RESUBMITTED', 'UNDER_OPERATIONS_REVIEW',
      'ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER', 'INFO_REQUESTED', 'IN_REVIEW', 'AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE', 'PARTIALLY_PAID', 'DUE',
      'PAUSED', 'REQUESTED', 'WATCHLIST', 'REOPENED'].includes(s)
  ) {
    cls = 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300';
  } else if (
    ['REJECTED', 'FAILED', 'BLOCKED', 'SUSPENDED', 'OVERDUE', 'PRODUCTION_BLOCKED', 'ESCALATED_TO_GRO', 'ESCALATED_OMBUDSMAN', 'WITHDRAWN',
      'KYC_REJECTED', 'WRITTEN_OFF', 'IN_DEFAULT', 'FORMATION_BLOCKED', 'INVALIDATED', 'REVOKED', 'DELINQUENT_ACTIVE', 'ESCALATED', 'ESCALATED_TO_OMBUDSMAN'].includes(s)
  ) {
    cls = 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300';
  }

  return (
    <span className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-semibold ${cls}`} title={s}>
      {adminLabel(s)}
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
          <p className="text-sm text-rose-800 dark:text-rose-300">
            {forbidden ? "Your role doesn't include this screen. Ask an admin if you need access." : friendlyErrorMessage(message, "This screen couldn't load. Try again.")}
          </p>
        </div>
      </div>
      {onRetry && !forbidden && (
        <button type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Try again
        </button>
      )}
    </div>
  );
}

export function AdminEmptyState({ title, description }: { title: string; description: string }) {
  return (
    <EmptyState title={title} description={description} />
  );
}

export function AdminLoadingSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <div className="h-14 rounded-2xl bkc-skeleton" />
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 rounded-2xl bkc-skeleton" />
        ))}
      </div>
      <div className="h-64 rounded-2xl bkc-skeleton" />
    </div>
  );
}
