'use client';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart borrower identity check — Route: /borrower/kyc
// Friendly illustrated 4-step journey (PAN → DigiLocker → Selfie → Bank)
// with clear Verified / Under review / Try again states from the server API.
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  KycStatusIndicator,
  DocumentUploadField,
  FormSection,
} from '@/components/borrower/BorrowerComponents';
import { CheckCircle2, CircleDashed, Clock, AlertCircle, CreditCard, ShieldCheck, Camera, Landmark, ArrowRight } from 'lucide-react';
import KycRefreshCard from '@/components/account/KycRefreshCard';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { IdentityCheckIllustration } from '@/components/ui/Illustrations';
import { IdentityWorkflowPanel } from '@/components/onboarding/IdentityWorkflowPanel';
import { OnboardingProgress, useOnboardingJourney } from '@/components/onboarding/OnboardingJourney';

const STEPS = [
  { key: 'PAN', step: 1, title: 'PAN', what: 'Confirms your PAN is valid and matches your name.', icon: CreditCard },
  { key: 'DIGILOCKER', step: 2, title: 'DigiLocker', what: 'Shares your Aadhaar name, birth date and address with your consent.', icon: ShieldCheck },
  { key: 'SELFIE', step: 3, title: 'Selfie', what: 'Confirms you are applying in person.', icon: Camera },
  { key: 'BANK', step: 4, title: 'Bank account', what: 'Confirms the account your loan is paid into is in your name.', icon: Landmark },
];

export default function BorrowerKycPage() {
  const { tp, tpv } = useI18n();
  const [loading, setLoading] = useState(true);
  const [kycStatus, setKycStatus] = useState('PENDING');

  useEffect(() => {
    fetch('/api/v1/borrower/profile', { credentials: 'same-origin' })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (ok && data.success && data.profile) setKycStatus(data.profile.kycStatus || 'PENDING');
      })
      .catch(() => {
        // Status stays "needs action"; the link to verification is always shown.
      })
      .finally(() => setLoading(false));
  }, []);

  const verified = kycStatus === 'VERIFIED';
  const underReview = kycStatus === 'IN_REVIEW' || kycStatus === 'IN_PROGRESS';
  const tryAgain = kycStatus === 'REJECTED' || kycStatus === 'FAILED';

  const statusChip = (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        verified
          ? 'bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]'
          : underReview
          ? 'bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]'
          : tryAgain
          ? 'bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]'
          : 'bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]'
      }`}
    >
      {verified ? (
        <>
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          {tp('Verified')}
        </>
      ) : underReview ? (
        <>
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          {tp('Under review')}
        </>
      ) : tryAgain ? (
        <>
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          {tp('Try again')}
        </>
      ) : (
        <>
          <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
          {tp('Needs action')}
        </>
      )}
    </span>
  );

  return (
    <div className="max-w-3xl space-y-6">
      <BorrowerPageHeader
        title={tp('Identity check')}
        description={tp('We need to confirm who you are before your loan request can be shown to lenders.')}
        badge={loading ? undefined : <KycStatusIndicator status={kycStatus} />}
        actions={
          verified ? undefined : (
            <Link
              href="/borrower/onboarding"
              className="px-4 py-2 rounded-xl text-sm font-semibold bkc-btn-gradient text-white"
            >
              {tp('Complete identity verification')}
            </Link>
          )
        }
      />

      <KycRefreshCard profileHref="/borrower/profile" />

      {/* Illustrated Banner */}
      <div className="bkc-card flex flex-col sm:flex-row sm:items-center gap-4 p-4 sm:p-5">
        <IdentityCheckIllustration size={92} className="shrink-0 mx-auto sm:mx-0" />
        <div className="space-y-1.5 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">
              {tp('4 quick checks, once')}
            </h2>
            {!loading && statusChip}
          </div>
          <p className="text-sm text-[var(--bkc-body)] leading-relaxed">
            {tp('We confirm your PAN, Aadhaar and bank account once — then reuse them whenever you apply for a loan.')}
          </p>
        </div>
      </div>

      {/* Visual Journey Strip: PAN → DigiLocker → Selfie → Bank */}
      <ol className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label={tp('Verification steps')}>
        {STEPS.map((c, idx) => {
          const Icon = c.icon;
          return (
            <li
              key={c.key}
              className={`bkc-card p-3.5 flex flex-col justify-between gap-3 relative ${
                verified ? 'border-[var(--bkc-credit)]/35 bg-[var(--bkc-credit-soft)]/35' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                    verified
                      ? 'bg-[var(--bkc-credit)] text-white'
                      : 'bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {idx < STEPS.length - 1 && (
                  <ArrowRight className="hidden sm:block h-3.5 w-3.5 text-[var(--bkc-muted)]" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-[var(--bkc-muted)]">
                  {tpv('Step {n}', { n: c.step })}
                </p>
                <p className="text-sm font-bold text-[var(--bkc-ink)]">{tp(c.title)}</p>
                <p className="text-xs text-[var(--bkc-muted)] leading-snug">{tp(c.what)}</p>
              </div>
              <div className="pt-1">
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                    verified ? 'text-[var(--bkc-credit)]' : underReview ? 'text-[var(--bkc-primary)]' : tryAgain ? 'text-[var(--bkc-danger)]' : 'text-[var(--bkc-caution)]'
                  }`}
                >
                  {loading
                    ? '…'
                    : verified
                    ? tp('Validated (Sandbox)')
                    : underReview
                    ? tp('Under review')
                    : tryAgain
                    ? tp('Try again')
                    : tp('Pending')}
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Already verified: no fresh verification to start. */}
      <JourneyTracker />

      {!loading && !verified && <IdentityWorkflowPanel />}

      <RulesDisclosure title={tp('How these checks work')}>
        <p>
          {tp('Under the RBI KYC Master Direction, we must complete customer due diligence before your loan request is listed or any money is paid out.')}
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>{tp("PAN is checked against the Income Tax Department's records (via NSDL / Protean).")}</li>
          <li>{tp('Aadhaar details come from your DigiLocker e-Aadhaar, only with your consent. We never store your full Aadhaar number.')}</li>
          <li>{tp("Your bank account is confirmed with a small test credit (penny drop) that checks the account holder's name.")}</li>
          <li>{tp("The Central KYC Registry (CKYCR, run by CERSAI) is searched for an existing KYC record.")}</li>
        </ul>
        <p>
          <strong className="font-semibold">{tp('Pre-Registration Notice — Simulated (Sandbox):')}</strong> {tp('Bankscart is not yet registered with the RBI. These checks are simulated and no real government, registry or bank system is contacted. Connecting the live services is a tracked release blocker.')}
        </p>
      </RulesDisclosure>

      {!verified && (
        <FormSection
          title={tp("Can't verify online?")}
          description={tp('Upload a signed, self-attested copy of an officially valid document and our team will review it.')}
        >
          <DocumentUploadField
            label={tp('Signed KYC form with an officially valid document')}
            documentType="KYC_OVD_FORM"
            description={tp('Passport, driving licence, voter ID card or NREGA job card. PDF, PNG or JPG.')}
          />
        </FormSection>
      )}
    </div>
  );
}

/** Phase 82: one progress tracker for the whole onboarding, with the next step. */
function JourneyTracker() {
  const { journey } = useOnboardingJourney();
  return <OnboardingProgress journey={journey} />;
}
