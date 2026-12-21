'use client';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart borrower identity check — Route: /borrower/kyc
// Phase 19; Phase 66: status comes only from the server (no client-side "simulate" buttons that
// pretended a check had run). Plain status per check; provider detail lives in "Rules that apply".
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  KycStatusIndicator,
  DocumentUploadField,
  FormSection,
} from '@/components/borrower/BorrowerComponents';
import { CheckCircle2, CircleDashed } from 'lucide-react';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { IdentityWorkflowPanel } from '@/components/onboarding/IdentityWorkflowPanel';

const CHECKS = [
  { key: 'PAN', title: 'PAN', what: 'Confirms your PAN is valid and matches your name.' },
  { key: 'AADHAAR', title: 'Aadhaar via DigiLocker', what: 'Confirms your name, date of birth and address from your Aadhaar.' },
  { key: 'BANK', title: 'Bank account', what: 'Confirms the account your loan is paid into is in your name.' },
  { key: 'CKYC', title: 'Central KYC record', what: 'Checks the national KYC registry for an existing record.' },
];

export default function BorrowerKycPage() {
  const { tp } = useI18n();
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

  return (
    <div className="max-w-3xl space-y-6">
      <BorrowerPageHeader
        title={tp('Identity check')}
        description={tp('We need to confirm who you are before your loan request can be shown to lenders.')}
        breadcrumbs={[{ label: tp('Identity check') }]}
        badge={loading ? undefined : <KycStatusIndicator status={kycStatus} />}
        actions={
          verified ? undefined : (
            <Link
              href="/borrower/onboarding"
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 transition-colors"
            >
              {tp("Complete identity verification")}
            </Link>
          )
        }
      />

      {/* Already verified: no fresh verification to start. */}
      {!loading && !verified && <IdentityWorkflowPanel />}

      <ul className="divide-y divide-rule dark:divide-slate-800 rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827]" aria-busy={loading}>
        {CHECKS.map((c) => (
          <li key={c.key} className="flex items-start justify-between gap-4 p-4">
            <div className="flex items-start gap-3">
              {verified ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-credit" aria-hidden="true" />
              ) : (
                <CircleDashed className="mt-0.5 h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
              )}
              <div>
                <p className="text-sm font-semibold text-ink dark:text-white">{c.title}</p>
                <p className="text-sm text-ink-muted">{c.what}</p>
              </div>
            </div>
            <span className={`shrink-0 text-sm font-medium ${verified ? 'text-credit' : 'text-caution'}`}>
              {loading ? '…' : verified ? tp('Validated (Sandbox)') : tp('Needs action')}
            </span>
          </li>
        ))}
      </ul>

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
          <strong className="font-semibold">{tp("Pre-Registration Notice — Simulated (Sandbox):")}</strong> {tp('Bankscart is not yet registered with the RBI. These checks are simulated and no real government, registry or bank system is contacted. Connecting the live services is a tracked release blocker.')}
        </p>
      </RulesDisclosure>

      {!verified && (
      <FormSection
        title={tp('Can\'t verify online?')}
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
