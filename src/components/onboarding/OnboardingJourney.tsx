'use client';
// =============================================================================
// Phase 82: one onboarding journey for borrowers and lenders — Account → Identity → Details → Done.
// Reads GET /api/v1/onboarding/journey. Identity comes from the DigiLocker identity check; the details
// wizard only asks what that check cannot give. No PAN, Aadhaar or full account number is shown here.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeCheck, CheckCircle2, Circle, Clock, AlertTriangle, Loader2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n/client';
import { formatIndiaDate } from '@/lib/ui/format';
import { IdentityWorkflowPanel } from './IdentityWorkflowPanel';

export type JourneyStepKey = 'ACCOUNT' | 'IDENTITY' | 'DETAILS' | 'DONE';
export type JourneyStepState = 'DONE' | 'CURRENT' | 'WAITING' | 'ACTION_NEEDED' | 'UPCOMING';
export interface OnboardingJourney {
  role: 'BORROWER' | 'LENDER';
  mode: 'WORKFLOW' | 'LEGACY';
  steps: { key: JourneyStepKey; state: JourneyStepState }[];
  next: 'VERIFY_IDENTITY' | 'RETRY_IDENTITY' | 'ENTER_DETAILS' | 'WAIT_FOR_REVIEW' | 'DONE';
  identity: { state: string; verified: { firstName: string; lastName: string; dateOfBirth: string; source: string } | null };
  bank: { status: 'VERIFIED' | 'NEEDED'; maskedAccount: string | null; ifsc: string | null; fromIdentityCheck: boolean; mustMatchLast4: string | null };
  detailsSubmitted: boolean;
}

/** Loads the signed-in customer's journey; `journey` stays null when it can't be loaded (wizards then behave as before). */
export function useOnboardingJourney() {
  const [journey, setJourney] = useState<OnboardingJourney | null>(null);
  const [loading, setLoading] = useState(true);
  const fetchJourney = useCallback(
    () =>
      fetch('/api/v1/onboarding/journey', { credentials: 'same-origin', cache: 'no-store' })
        .then(async (res) => {
          const json = await res.json().catch(() => ({}));
          return res.ok && json.success ? (json.journey as OnboardingJourney) : null;
        })
        .catch(() => null),
    []
  );
  const reload = useCallback(async () => {
    setLoading(true);
    setJourney(await fetchJourney());
    setLoading(false);
  }, [fetchJourney]);
  useEffect(() => {
    let cancelled = false;
    fetchJourney().then((j) => {
      if (cancelled) return;
      setJourney(j);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchJourney]);
  return { journey, loading, reload };
}

const STEP_LABEL: Record<JourneyStepKey, string> = { ACCOUNT: 'Account', IDENTITY: 'Identity', DETAILS: 'Details', DONE: 'Done' };
const STATE_LABEL: Record<JourneyStepState, string> = {
  DONE: 'Completed',
  CURRENT: 'In progress',
  WAITING: 'Waiting for review',
  ACTION_NEEDED: 'Action needed',
  UPCOMING: 'Not started',
};

function StepIcon({ state }: { state: JourneyStepState }) {
  if (state === 'DONE') return <CheckCircle2 className="h-5 w-5 text-[var(--bkc-credit,#059669)]" aria-hidden="true" />;
  if (state === 'WAITING') return <Clock className="h-5 w-5 text-[var(--bkc-primary,#2563eb)]" aria-hidden="true" />;
  if (state === 'ACTION_NEEDED') return <AlertTriangle className="h-5 w-5 text-[var(--bkc-danger,#dc2626)]" aria-hidden="true" />;
  if (state === 'CURRENT') return <Circle className="h-5 w-5 fill-current text-slate-900 dark:text-white" aria-hidden="true" />;
  return <Circle className="h-5 w-5 text-slate-300 dark:text-slate-600" aria-hidden="true" />;
}

/**
 * The single progress tracker shown on the account, identity and details screens.
 * Pass `steps` to show a fixed state (e.g. while the account is being created, before sign-in).
 */
export function OnboardingProgress({
  journey,
  steps,
  showNextAction = true,
}: {
  journey?: OnboardingJourney | null;
  steps?: { key: JourneyStepKey; state: JourneyStepState }[];
  showNextAction?: boolean;
}) {
  const { tp } = useI18n();
  const list = steps || journey?.steps;
  if (!list) return null;
  const base = journey?.role === 'LENDER' ? '/lender' : '/borrower';
  const next = journey && showNextAction ? nextAction(journey.next, base) : null;
  return (
    <nav aria-label={tp('Your onboarding')} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
      <ol className="grid grid-cols-4 gap-2">
        {list.map((s, i) => (
          <li key={s.key} aria-current={s.state === 'CURRENT' || s.state === 'ACTION_NEEDED' ? 'step' : undefined} className="flex min-w-0 flex-col items-center gap-1 text-center">
            <div className="flex w-full items-center">
              <span className={`h-px flex-1 ${i === 0 ? 'opacity-0' : 'bg-slate-200 dark:bg-slate-700'}`} />
              <StepIcon state={s.state} />
              <span className={`h-px flex-1 ${i === list.length - 1 ? 'opacity-0' : 'bg-slate-200 dark:bg-slate-700'}`} />
            </div>
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tp(STEP_LABEL[s.key])}</span>
            <span className="text-[11px] leading-tight text-slate-500">{tp(STATE_LABEL[s.state])}</span>
          </li>
        ))}
      </ol>
      {next && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
          <span className="text-slate-700 dark:text-slate-300">{tp(next.text)}</span>
          {next.href && (
            <Link href={next.href} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-white dark:text-slate-900">
              {tp(next.cta || '')}
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}

function nextAction(next: OnboardingJourney['next'], base: string): { text: string; href?: string; cta?: string } {
  switch (next) {
    case 'VERIFY_IDENTITY':
      return { text: 'Next: verify your identity with DigiLocker and a selfie.', href: `${base}/kyc`, cta: 'Verify identity' };
    case 'RETRY_IDENTITY':
      return { text: 'Your identity check did not go through. Please try it again.', href: `${base}/kyc`, cta: 'Try again' };
    case 'ENTER_DETAILS':
      return { text: 'Next: add a few details we can’t get from DigiLocker.', href: `${base}/onboarding`, cta: 'Add your details' };
    case 'WAIT_FOR_REVIEW':
      return { text: 'We are checking your application. We will let you know the outcome.' };
    default:
      return { text: 'You are all set.' };
  }
}

export function VerifiedBadge({ source }: { source?: string }) {
  const { tp } = useI18n();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
      {tp(source === 'PAN_ONLY' ? 'Verified with PAN' : 'Verified with DigiLocker')}
    </span>
  );
}

/** Name and date of birth from the verified identity — shown, never editable. */
export function VerifiedIdentityFields({ verified }: { verified: NonNullable<OnboardingJourney['identity']['verified']> }) {
  const { tp } = useI18n();
  const name = `${verified.firstName} ${verified.lastName}`.trim();
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 sm:col-span-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tp('Your verified details')}</span>
        <VerifiedBadge source={verified.source} />
      </div>
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">{tp('Name')}</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100" data-testid="verified-name">{name}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{tp('Date of birth')}</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100">{formatIndiaDate(verified.dateOfBirth)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-slate-500">{tp('These come from your verified identity and can’t be changed here.')}</p>
    </div>
  );
}

/** Payout / repayment account already confirmed by the identity check's penny drop. */
export function VerifiedBankSummary({ bank }: { bank: OnboardingJourney['bank'] }) {
  const { tp } = useI18n();
  return (
    <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tp('Bank account for payouts and repayments')}</span>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {tp(bank.fromIdentityCheck ? 'Verified during your identity check' : 'Verified')}
        </span>
      </div>
      <p className="mt-1 font-mono text-slate-800 dark:text-slate-200">
        {bank.maskedAccount}
        {bank.ifsc ? ` · ${bank.ifsc}` : ''}
      </p>
    </div>
  );
}

/** Shown in place of the details wizard until the identity check allows details. */
export function IdentityGate({ journey, onCheckAgain, checking }: { journey: OnboardingJourney; onCheckAgain: () => void; checking?: boolean }) {
  const { tp } = useI18n();
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{tp('First, verify your identity')}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {tp('We fill in your name and date of birth from DigiLocker, so afterwards you only add what we can’t get from it.')}
        </p>
      </div>
      <IdentityWorkflowPanel />
      <button
        type="button"
        onClick={onCheckAgain}
        disabled={checking}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
        {tp(journey.next === 'RETRY_IDENTITY' ? 'I have started again — check now' : 'I have finished — check now')}
      </button>
    </div>
  );
}
