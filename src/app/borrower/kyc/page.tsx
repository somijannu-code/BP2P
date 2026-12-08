'use client';

// =============================================================================
// Bankscart Borrower KYC Verification Center
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  KycStatusIndicator,
  DocumentUploadField,
  FormSection,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  UploadCloud,
  Check,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';

export default function BorrowerKycPage() {
  const [loading, setLoading] = useState(true);
  const [kycStatus, setKycStatus] = useState('PENDING');
  const [panVerified, setPanVerified] = useState(false);
  const [aadhaarVerified, setAadhaarVerified] = useState(false);
  const [bankVerified, setBankVerified] = useState(false);
  const [ckycVerified, setCkycVerified] = useState(false);
  const [verifyingStep, setVerifyingStep] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const fetchKycOverviewRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/borrower/profile', { credentials: 'same-origin' });
      const data = await res.json();
      if (res.ok && data.success && data.profile) {
        setKycStatus(data.profile.kycStatus || 'PENDING');
        if (data.profile.kycStatus === 'VERIFIED') {
          setPanVerified(true);
          setAadhaarVerified(true);
          setBankVerified(true);
          setCkycVerified(true);
        }
      }
    })
      .catch(() => {
      // Fallback
    })
      .finally(() => {
      setLoading(false);
    });
  };
  const fetchKycOverview = () => {
    setLoading(true);
    return fetchKycOverviewRequest();
  };

  useEffect(() => {
    fetchKycOverviewRequest();
  }, []);

  const handleSimulateVerify = async (step: string) => {
    setVerifyingStep(step);
    setMessage(null);
    try {
      // Simulated instant verification for pre-registration development sandbox
      await new Promise((resolve) => setTimeout(resolve, 800));
      if (step === 'PAN') setPanVerified(true);
      if (step === 'AADHAAR') setAadhaarVerified(true);
      if (step === 'BANK') setBankVerified(true);
      if (step === 'CKYC') setCkycVerified(true);
      setMessage(`[SANDBOX SIMULATION] Completed simulated verification for ${step}. Live institutional gateway calls are disabled in development mode.`);
    } finally {
      setVerifyingStep(null);
    }
  };

  const allVerified = panVerified && aadhaarVerified && bankVerified && ckycVerified;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="KYC & Identity Verification Center"
        description="RBI Master Directions require complete customer due diligence (CDD) before loan listing or disbursement."
        breadcrumbs={[{ label: 'KYC Center' }]}
        badge={<KycStatusIndicator status={allVerified ? 'VERIFIED' : kycStatus} />}
        actions={
          allVerified ? undefined : (
            <Link
              href="/borrower/onboarding"
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            >
              Complete identity verification
            </Link>
          )
        }
      />

      {message && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{message}</span>
        </div>
      )}

      {/* KYC Progress Banner */}
      <div className="p-5 bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-xl shadow-md space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-bold">
                {allVerified ? 'Customer Due Diligence Completed (Sandbox Simulation)' : 'KYC Verification in Progress (Sandbox Simulation)'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-blue-200 max-w-xl leading-relaxed">
              {allVerified
                ? 'All four institutional verification pillars have completed successfully in this sandbox test environment.'
                : 'Complete the four institutional checks below to simulate borrowing eligibility in the sandbox.'}
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-2xl font-bold">
              {[panVerified, aadhaarVerified, bankVerified, ckycVerified].filter(Boolean).length}/4
            </span>
            <span className="text-xs text-blue-200 block uppercase font-medium">Checks Complete</span>
          </div>
        </div>

        <div className="text-[11px] text-amber-200/90 border-t border-blue-800/80 pt-2 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span><strong>Pre-Registration Notice:</strong> External production gateways (NSDL, UIDAI, banking partner IMPS, CERSAI CKYCR) are simulated in this sandbox environment. Production credential integration is a tracked release blocker.</span>
        </div>
      </div>

      {/* 4 Pillars of KYC Verification */}
      <div className="space-y-4">
        {/* 1. PAN Card Verification */}
        <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-lg mt-0.5 ${
                panVerified
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  1. PAN Verification & NSDL Match
                </h4>
                {panVerified && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    Simulated (Sandbox)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Verifies permanent account number format, name matching, and active tax status (Sandbox Simulation).
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {panVerified ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                <Check className="w-4 h-4" />
                Validated (Sandbox)
              </span>
            ) : (
              <button
                onClick={() => handleSimulateVerify('PAN')}
                disabled={verifyingStep === 'PAN'}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                {verifyingStep === 'PAN' ? 'Verifying...' : 'Verify PAN'}
              </button>
            )}
          </div>
        </div>

        {/* 2. Aadhaar e-KYC */}
        <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-lg mt-0.5 ${
                aadhaarVerified
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. Aadhaar e-KYC / Digilocker
                </h4>
                {aadhaarVerified && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    Simulated (Sandbox)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Paperless digital verification of residential address via UIDAI / DigiLocker XML (Sandbox Simulation).
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {aadhaarVerified ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                <Check className="w-4 h-4" />
                Validated (Sandbox)
              </span>
            ) : (
              <button
                onClick={() => handleSimulateVerify('AADHAAR')}
                disabled={verifyingStep === 'AADHAAR'}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                {verifyingStep === 'AADHAAR' ? 'Connecting...' : 'Verify Aadhaar'}
              </button>
            )}
          </div>
        </div>

        {/* 3. Bank Account Penny-Drop */}
        <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-lg mt-0.5 ${
                bankVerified
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  3. Bank Penny-Drop & Account Validation
                </h4>
                {bankVerified && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    Simulated (Sandbox)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Simulated ₹1 IMPS credit to authenticate registered account holder name match (Sandbox Simulation).
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {bankVerified ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                <Check className="w-4 h-4" />
                Validated (Sandbox)
              </span>
            ) : (
              <button
                onClick={() => handleSimulateVerify('BANK')}
                disabled={verifyingStep === 'BANK'}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                {verifyingStep === 'BANK' ? 'Depositing ₹1...' : 'Run Penny-Drop'}
              </button>
            )}
          </div>
        </div>

        {/* 4. Central KYC (CKYC) Registry Check */}
        <div className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-lg mt-0.5 ${
                ckycVerified
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  4. Central KYC (CKYCR) Registry Check
                </h4>
                {ckycVerified && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    Simulated (Sandbox)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                CERSAI database search for 14-digit CKYC Identifier to verify unified compliance history (Sandbox Simulation).
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {ckycVerified ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                <Check className="w-4 h-4" />
                Validated (Sandbox)
              </span>
            ) : (
              <button
                onClick={() => handleSimulateVerify('CKYC')}
                disabled={verifyingStep === 'CKYC'}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                {verifyingStep === 'CKYC' ? 'Querying...' : 'Query CERSAI'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Offline Document Upload Fallback */}
      <FormSection
        title="Offline / Physical Verification Fallback"
        description="If online e-KYC or penny-drop fails, you may upload scanned certified copies of your documents for manual compliance officer review."
      >
        <div className="space-y-3">
          <DocumentUploadField
            label="Upload Signed KYC OVD Form (Officially Valid Document)"
            documentType="KYC_OVD_FORM"
            description="Signed copy of passport, driving licence, voter ID card, or NREGA job card."
          />
        </div>
      </FormSection>
    </div>
  );
}
