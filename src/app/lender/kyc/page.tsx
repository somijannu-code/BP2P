'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';
import { IdentityCheckIllustration } from '@/components/ui/Illustrations';

// =============================================================================
// Bankscart Institutional Lender KYC & Identity Verification Center
// Route: /lender/kyc
// Phase 20: Complete Lender Portal Modernization
// Displays live verification_cases states with transparent Pre-Registration Notice
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  ShieldCheck,
  CheckCircle2,
  Clock,
  Building,
  CreditCard,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode } from '@/lib/ui/format';
import { IdentityWorkflowPanel } from '@/components/onboarding/IdentityWorkflowPanel';
import { OnboardingProgress, useOnboardingJourney } from '@/components/onboarding/OnboardingJourney';
import KycRefreshCard from '@/components/account/KycRefreshCard';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';

/** Plain words for the service that ran a check (no internal provider codes on customer screens). */
function providerLabel(provider: string): string {
  const p = provider.toUpperCase();
  if (p.includes('SANDBOX') || p.includes('SIMULAT')) return 'Sandbox test service';
  if (p.includes('DEEPVUE')) return 'Deepvue (identity check provider)';
  if (p.includes('DIGILOCKER')) return 'DigiLocker';
  return humanizeCode(provider);
}

function StatusBadge({ status, isSimulated }: { status?: string; isSimulated?: boolean }) {
  const { tp } = useI18n();
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3" /> {isSimulated ? tp('Verified (sandbox test)') : tp('Verified')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
      <Clock className="w-3 h-3" aria-hidden="true" /> {humanizeCode(status || 'NOT_STARTED')}
    </span>
  );
}

export default function LenderKycPage() {
  const { tp } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [profile, setProfile] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchProfileRequest = () => {
    fetch('/api/v1/lender/profile', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load KYC state.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw apiError(data, "Couldn't load profile. Please try again.");
        setProfile(data.profile);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchProfile = () => {
    setLoading(true);
    setError(null);
    return fetchProfileRequest();
  };

  useEffect(() => {
    fetchProfileRequest();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-16 bkc-skeleton rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 bkc-skeleton rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <LenderErrorState
        title={tp('Couldn\'t load your identity check')}
        message={error || 'Unable to retrieve verification pillars.'}
        onRetry={fetchProfile}
      />
    );
  }

  const pillars = profile.verificationPillars || {};
  const panPillar = pillars.PAN || {};
  const aadhaarPillar = pillars.AADHAAR_OFFLINE || {};
  const bankPillar = pillars.BANK_ACCOUNT || {};
  const ckycPillar = pillars.CKYC || {};

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Identity check')}
        description={tp('We confirm your PAN, Aadhaar and bank account before you can lend.')}
        badge={<StatusBadge status={profile.kycStatus} isSimulated={true} />}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/lender/onboarding"
              className="px-4 py-2 rounded-xl text-sm font-semibold bkc-btn-gradient text-white"
            >
              {profile.kycStatus === 'VERIFIED' ? tp('Update my details') : tp('Start identity check')}
            </Link>
            <button type="button"
              onClick={fetchProfile}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={tp('Refresh')}
              aria-label={tp('Refresh')}
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        }
      />

      <div className="bkc-card flex flex-col sm:flex-row sm:items-center gap-4 p-4 sm:p-5">
        <IdentityCheckIllustration size={76} className="shrink-0" />
        <p className="text-sm text-[var(--bkc-body)] leading-relaxed">
          {tp('We confirm your PAN, Aadhaar and bank account before you can lend.')}
        </p>
      </div>

      <KycRefreshCard profileHref="/lender/profile" />
      <JourneyTracker />

      <IdentityWorkflowPanel />

      <RulesDisclosure title={tp('How these checks work')}>
        <h3>{tp('Pre-Registration Sandbox Notice')}</h3>
        <p>
          {tp('Bankscart is not yet registered with the RBI, so these checks run against test services, not the real Income Tax, UIDAI, CKYC or bank systems. Live checks stay switched off until we receive our RBI Certificate of Registration.')}
        </p>
        <p>{tp('RBI KYC rules require us to confirm your PAN, Aadhaar, bank account and CKYC record before you can lend.')}</p>
      </RulesDisclosure>

      {/* The four checks */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. PAN Verification */}
        <div className="bkc-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink dark:text-white">{tp('PAN')}</h3>
                <p className="text-sm text-ink-muted">{tp('Checked with the Income Tax Department')}</p>
              </div>
            </div>
            <StatusBadge status={panPillar.status} isSimulated={panPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('PAN')}</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {profile.panMasked || panPillar.maskedRef || tp('Not added yet')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('Checked by')}</span>
              <span className="text-ink-soft dark:text-slate-400">
                {panPillar.provider ? tp(providerLabel(panPillar.provider)) : tp('Not checked yet')}
              </span>
            </div>
          </div>
        </div>

        {/* 2. Aadhaar Offline XML Verification */}
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink dark:text-white">{tp('Aadhaar')}</h3>
                <p className="text-sm text-ink-muted">{tp('Checked through UIDAI paperless eKYC or DigiLocker')}</p>
              </div>
            </div>
            <StatusBadge status={aadhaarPillar.status} isSimulated={aadhaarPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('Aadhaar')}</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {profile.aadhaarLast4 ? `XXXX-XXXX-${profile.aadhaarLast4}` : tp('Not added yet')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('Your full Aadhaar number')}</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">{tp("Never stored (Aadhaar Act, section 29)")}</span>
            </div>
          </div>
        </div>

        {/* 3. Bank Penny-Drop Verification */}
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink dark:text-white">{tp('Bank account')}</h3>
                <p className="text-sm text-ink-muted">{tp('Checked with a small test deposit to confirm it is yours')}</p>
              </div>
            </div>
            <StatusBadge status={bankPillar.status} isSimulated={bankPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('Bank')}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {profile.bankAccount?.bankName || tp('Not added yet')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('Account')}</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {profile.bankAccount?.accountNumberMasked || tp('Not added yet')}
              </span>
            </div>
          </div>
        </div>

        {/* 4. CKYCR Search */}
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink dark:text-white">{tp('Central KYC record')}</h3>
                <p className="text-sm text-ink-muted">{tp("The national CKYC registry (CERSAI)")}</p>
              </div>
            </div>
            <StatusBadge status={ckycPillar.status} isSimulated={ckycPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('CKYC number')}</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {ckycPillar.maskedRef || tp('Not looked up yet')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">{tp('Checked by')}</span>
              <span className="text-ink-soft dark:text-slate-400">
                {ckycPillar.provider ? tp(providerLabel(ckycPillar.provider)) : tp('Not checked yet')}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Phase 82: one progress tracker for the whole onboarding, with the next step. */
function JourneyTracker() {
  const { journey } = useOnboardingJourney();
  return <OnboardingProgress journey={journey} />;
}
