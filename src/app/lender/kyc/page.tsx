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
  ModelABanner,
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

function StatusBadge({ status, isSimulated }: { status?: string; isSimulated?: boolean }) {
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3" /> {isSimulated ? 'Verified (Simulated Sandbox)' : 'Verified'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
      <Clock className="w-3 h-3" /> {(status || 'NOT_STARTED').replace(/_/g, ' ')}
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
        if (!data.success) throw new Error(data.error || 'Failed to load profile');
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
        title="Failed to load KYC verification status"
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
        title="KYC & Identity Verification Center"
        description="Inspect individual or institutional lender statutory PAN validation, Aadhaar offline eKYC, bank penny-drop confirmation, and CKYCR registry records under RBI Master Directions."
        badge={<StatusBadge status={profile.kycStatus} isSimulated={true} />}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/lender/onboarding"
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors"
            >
              Run Verification Flow →
            </Link>
            <button
              onClick={fetchProfile}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh KYC Status"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        }
        breadcrumbs={[{ label: 'KYC & Verification' }]}
      />

      {/* Pre-Registration Sandbox Notice Banner */}
      <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold uppercase tracking-wider text-[11px] text-amber-800 dark:text-amber-300">
            Pre-Registration Sandbox Notice
          </p>
          <p className="leading-relaxed">
            Identity verification, banking penny-drop, and CKYCR queries run against simulated sandbox verification providers. Live statutory gateway integrations (NSDL, UIDAI, CERSAI, IMPS banking partner) fail closed in production until formally configured upon grant of Certificate of Registration (CoR) from the Reserve Bank of India.
          </p>
        </div>
      </div>

      <ModelABanner />

      {/* Four Statutory Verification Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. PAN Verification */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">PAN Verification</h3>
                <p className="text-[11px] text-slate-500">Income Tax Department NSDL Gateway</p>
              </div>
            </div>
            <StatusBadge status={panPillar.status} isSimulated={panPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-slate-500">PAN Number (Masked)</span>
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                {profile.panMasked || panPillar.maskedRef || 'Not Submitted'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Provider Adapter</span>
              <span className="text-slate-600 dark:text-slate-400">
                {panPillar.provider || 'Not Executed'}
              </span>
            </div>
          </div>
        </div>

        {/* 2. Aadhaar Offline XML Verification */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Aadhaar Offline eKYC</h3>
                <p className="text-[11px] text-slate-500">UIDAI Paperless XML / DigiLocker</p>
              </div>
            </div>
            <StatusBadge status={aadhaarPillar.status} isSimulated={aadhaarPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-slate-500">Aadhaar Last 4 Digits</span>
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                {profile.aadhaarLast4 ? `XXXX-XXXX-${profile.aadhaarLast4}` : 'Not Submitted'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Raw Aadhaar Storage</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Strictly Prohibited (UIDAI §29)</span>
            </div>
          </div>
        </div>

        {/* 3. Bank Penny-Drop Verification */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Bank Account Penny-Drop</h3>
                <p className="text-[11px] text-slate-500">NPCI / IMPS Ownership Check</p>
              </div>
            </div>
            <StatusBadge status={bankPillar.status} isSimulated={bankPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-slate-500">Bank Name</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {profile.bankAccount?.bankName || 'Not Linked'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Account Number (Masked)</span>
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                {profile.bankAccount?.accountNumberMasked || 'Not Linked'}
              </span>
            </div>
          </div>
        </div>

        {/* 4. CKYCR Search */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">CKYCR Registry Access</h3>
                <p className="text-[11px] text-slate-500">CERSAI Central KYC Records Registry</p>
              </div>
            </div>
            <StatusBadge status={ckycPillar.status} isSimulated={ckycPillar.isSimulated} />
          </div>

          <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-slate-500">KIN / Masked Reference</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {ckycPillar.maskedRef || 'Pending CKYCR Lookup'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Provider Adapter</span>
              <span className="text-slate-600 dark:text-slate-400">
                {ckycPillar.provider || 'CERSAI Gateway (Not Executed)'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
