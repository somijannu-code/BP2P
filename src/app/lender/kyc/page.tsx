'use client';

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
  ShieldAlert,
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

function StatusBadge({ status, isSimulated }: { status?: string; isSimulated?: boolean }) {
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3" /> {isSimulated ? 'Verified (Simulated Sandbox)' : 'Verified'}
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
        if (!data.success) throw new Error(data.error || "Couldn't load profile. Please try again.");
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
      <div className="space-y-6 animate-pulse">
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <LenderErrorState
        title="Couldn't load your identity check"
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
        title="Identity check"
        description="We confirm your PAN, Aadhaar and bank account before you can lend, as RBI KYC rules require."
        badge={<StatusBadge status={profile.kycStatus} isSimulated={true} />}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/lender/onboarding"
              className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700"
            >
              {profile.kycStatus === 'VERIFIED' ? 'Update my details' : 'Start identity check'}
            </Link>
            <button
              onClick={fetchProfile}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh"
              aria-label="Refresh"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        }
        breadcrumbs={[{ label: 'Identity check' }]}
      />

      <IdentityWorkflowPanel />

      {/* Pre-Registration Sandbox Notice Banner */}
      <div role="note" className="flex items-start gap-3 rounded-xl border border-caution/30 bg-caution-soft p-4 text-sm text-ink dark:text-amber-200">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-caution" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-caution">Pre-Registration Sandbox Notice</p>
          <p className="leading-relaxed">
            Bankscart is not yet registered with the RBI, so these checks run against test services, not the real Income Tax,
            UIDAI, CKYC or bank systems. Live checks stay switched off until we receive our RBI Certificate of Registration.
          </p>
        </div>
      </div>


      {/* The four checks RBI KYC rules require */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. PAN Verification */}
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink dark:text-white">PAN</h3>
                <p className="text-sm text-ink-muted">Checked with the Income Tax Department</p>
              </div>
            </div>
            <StatusBadge status={panPillar.status} isSimulated={panPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">PAN</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {profile.panMasked || panPillar.maskedRef || 'Not added yet'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Checked by</span>
              <span className="text-ink-soft dark:text-slate-400">
                {panPillar.provider || 'Not checked yet'}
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
                <h3 className="text-base font-semibold text-ink dark:text-white">Aadhaar</h3>
                <p className="text-sm text-ink-muted">Checked through UIDAI paperless eKYC or DigiLocker</p>
              </div>
            </div>
            <StatusBadge status={aadhaarPillar.status} isSimulated={aadhaarPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">Aadhaar</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {profile.aadhaarLast4 ? `XXXX-XXXX-${profile.aadhaarLast4}` : 'Not added yet'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Your full Aadhaar number</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Never stored (Aadhaar Act, section 29)</span>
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
                <h3 className="text-base font-semibold text-ink dark:text-white">Bank account</h3>
                <p className="text-sm text-ink-muted">Checked with a small test deposit to confirm it is yours</p>
              </div>
            </div>
            <StatusBadge status={bankPillar.status} isSimulated={bankPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">Bank</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {profile.bankAccount?.bankName || 'Not added yet'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Account</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {profile.bankAccount?.accountNumberMasked || 'Not added yet'}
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
                <h3 className="text-base font-semibold text-ink dark:text-white">Central KYC record</h3>
                <p className="text-sm text-ink-muted">The national CKYC registry (CERSAI)</p>
              </div>
            </div>
            <StatusBadge status={ckycPillar.status} isSimulated={ckycPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-sm pt-2 border-t border-rule dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-ink-muted">CKYC number</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {ckycPillar.maskedRef || 'Not looked up yet'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Checked by</span>
              <span className="text-ink-soft dark:text-slate-400">
                {ckycPillar.provider || 'Not checked yet'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
