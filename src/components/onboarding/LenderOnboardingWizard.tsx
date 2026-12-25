'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

import React, { useState } from 'react';
import { 
  ShieldCheck, 
  AlertCircle, 
  ArrowRight, 
  ArrowLeft, 
  TrendingUp, 
  CreditCard, 
  FileCheck, 
  Lock,
  CheckCircle2
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatRupees } from '@/lib/utils';
import Link from 'next/link';
import { IdentityVerificationStep, IdentityVerificationValue } from './IdentityVerificationStep';
import { KycOutcomePanel } from './KycOutcomePanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { checkDevice } from '@/lib/client/device-risk';
import { AgreeToTerms } from '@/components/ui/TermsConsent';
import { useOnboardingJourney, OnboardingProgress, IdentityGate, VerifiedIdentityFields, VerifiedBankSummary } from './OnboardingJourney';

export default function LenderOnboardingWizard() {
  const { tp } = useI18n();
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    occupationType: '', // chosen by the customer; never preselected
    sourceOfFunds: '',
    publicOffice: '', // '' until answered
    pan: '',
    bankAccount: '',
    bankIfsc: '',
    plannedExposure: '',
    outsideExposure: '0',
    hasCaCertificate: false,
    caUdin: '',
    caMembershipNumber: '',
    caCertifiedNetWorth: '',
    caCertIssueDate: '',
    nomineeName: '',
    nomineeRelationship: '',
    nomineeContact: '',
    riskAcknowledged: false,
  });
  // DPDP Act 2023: itemised purposes, shown in the popup; one never-pre-ticked box accepts them all (all are required).
  const LENDER_CONSENTS = [
    { key: 'TERMS', label: 'Platform terms of service and Model A lending rules' },
    { key: 'PRIVACY', label: 'Privacy notice and my data principal rights' },
    { key: 'KYC', label: tp('KYC processing, including PAN, DigiLocker and CKYC checks') },
    { key: 'BANK', label: 'Bank account verification (penny drop)' },
    { key: 'COMMUNICATION', label: tp('Service messages about my account by email and SMS') },
  ] as const;
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const allConsentsGiven = LENDER_CONSENTS.every((c) => consents[c.key] === true);

  const [identity, setIdentity] = useState<IdentityVerificationValue>({ aadhaarConsent: false });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  // Phase 82: one journey — identity comes from the DigiLocker identity check; ask only what it can't give.
  const { journey, loading: journeyLoading, reload: reloadJourney } = useOnboardingJourney();
  const wfMode = journey?.mode === 'WORKFLOW';
  const verified = wfMode ? journey?.identity.verified ?? null : null;
  const bankVerified = wfMode && journey?.bank.status === 'VERIFIED';
  const identityGate = wfMode && (journey?.next === 'VERIFY_IDENTITY' || journey?.next === 'RETRY_IDENTITY');
  const visibleSteps = wfMode ? [1, 3, 4, 5] : [1, 2, 3, 4, 5];
  const goNext = () => setStep((prev) => visibleSteps.find((n) => n > prev) ?? 5);
  const goBack = () => setStep((prev) => [...visibleSteps].reverse().find((n) => n < prev) ?? 1);

  const totalDeclaredExposure = (Number(formData.plannedExposure) || 0) + (Number(formData.outsideExposure) || 0);
  const requiresCaCert = totalDeclaredExposure > 1000000; // > ₹10 Lakhs
  const panValid = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(formData.pan);
  const ifscValid = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.bankIfsc);
  const step1Complete =
    (Boolean(verified) || (formData.firstName.trim() !== '' && formData.lastName.trim() !== '' && formData.dateOfBirth !== '')) &&
    (wfMode || panValid) && (bankVerified || (formData.bankAccount.trim().length >= 6 && ifscValid)) &&
    formData.occupationType !== '' && formData.sourceOfFunds !== '' && formData.publicOffice !== '';
  const exposureComplete = Number(formData.plannedExposure) > 0;
  const canAdvance = step === 1 ? step1Complete : step === 3 ? exposureComplete : true;

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    // Phase 67: Deepvue device check before identity details are submitted.
    const device = await checkDevice('LENDER_ONBOARDING');
    if (device.action === 'BLOCK') {
      setError("We couldn't verify this device, so we can't continue onboarding here. Contact support from Help and complaints.");
      setLoading(false);
      return;
    }

    try {
      if (totalDeclaredExposure > 5000000) {
        throw new Error("Your total P2P lending across all platforms cannot be more than ₹50,00,000.");
      }

      if (requiresCaCert && !formData.hasCaCertificate) {
        throw new Error("To lend more than ₹10,00,000 in total, add your CA net-worth certificate details.");
      }

      // The certified net worth is the figure on the CA's certificate; it is never assumed.
      if (formData.hasCaCertificate && !/^\d+$/.test(String(formData.caCertifiedNetWorth).trim())) {
        throw new Error("Enter the net worth shown on your CA certificate, in whole rupees.");
      }
      if (formData.hasCaCertificate && BigInt(String(formData.caCertifiedNetWorth).trim()) <= 0n) {
        throw new Error("Enter the net worth shown on your CA certificate, in whole rupees.");
      }

      const res = await fetch('/api/v1/onboarding/lender', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { ...csrfHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: verified ? verified.firstName : formData.firstName,
          lastName: verified ? verified.lastName : formData.lastName,
          dateOfBirth: verified ? verified.dateOfBirth : formData.dateOfBirth,
          occupationType: formData.occupationType,
          sourceOfFunds: formData.sourceOfFunds,
          isPoliticallyExposed: formData.publicOffice === 'YES',
          pan: wfMode ? undefined : formData.pan,
          bankAccountNumber: bankVerified ? undefined : formData.bankAccount,
          bankIfsc: bankVerified ? undefined : formData.bankIfsc,
          plannedP2pExposurePaise: (BigInt(formData.plannedExposure) * 100n).toString(),
          declaredOutsideP2pExposurePaise: (BigInt(formData.outsideExposure) * 100n).toString(),
          hasCaNetWorthCert: formData.hasCaCertificate,
          caCertificate: formData.hasCaCertificate ? {
            caMembershipNumber: formData.caMembershipNumber,
            caUdin: formData.caUdin,
            certifiedNetWorthPaise: (BigInt(String(formData.caCertifiedNetWorth).trim()) * 100n).toString(),
            issueDate: formData.caCertIssueDate,
          } : undefined,
          nomineeName: formData.nomineeName,
          nomineeRelationship: formData.nomineeRelationship,
          nomineeContact: formData.nomineeContact,
          aadhaarConsent: identity.aadhaarConsent,
          livePhotoCaptureRef: identity.livePhotoCaptureRef,
          consentsAccepted: allConsentsGiven && formData.riskAcknowledged,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data?.code === 'IDENTITY_IN_PROGRESS' || data?.code === 'IDENTITY_RETRY_REQUIRED') void reloadJourney();
        throw apiError(data, 'Lender onboarding failed.');
      }

      setResult(data.result);
      setStep(5);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const stepLabels = [
    'Investor Identity',
    'Verify identity',
    'Exposure & CA Net Worth',
    'Nominee & Risk Declaration',
    'KYC result',
  ];

  if (identityGate && journey) {
    return (
      <div className="space-y-6 max-w-3xl mx-auto">
        <PageHeader title={tp('Set up your lender account')} description={tp('First, verify your identity')} />
        <OnboardingProgress journey={journey} showNextAction={false} />
        <IdentityGate journey={journey} onCheckAgain={() => void reloadJourney()} checking={journeyLoading} />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title={tp('Set up your lender account')}
        description={tp('Confirm your identity and bank account, tell us how much you plan to lend, and add a nominee. It takes about five minutes.')}
        badge={
          <Badge variant="brand" size="sm">
            {tp('You choose every loan')}
          </Badge>
        }
      />

      <OnboardingProgress journey={journey} showNextAction={false} />

      {/* Progress Stepper */}
      <nav aria-label={tp('Progress')} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <ol className="flex items-center justify-between gap-2 overflow-x-auto">
          {visibleSteps.map((stepNum, idx) => {
            const lbl = stepLabels[stepNum - 1];
            const isActive = step === stepNum;
            const isDone = step > stepNum;
            return (
              <li
                key={stepNum}
                aria-current={isActive ? 'step' : undefined}
                className="flex items-center gap-2 shrink-0 text-xs"
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-semibold text-xs ${
                    isDone
                      ? 'bg-emerald-600 text-white'
                      : isActive
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {isDone ? '✓' : idx + 1}
                </div>
                <span className={`hidden sm:inline ${isActive ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}>
                  {tp(lbl)}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card>
        <CardContent className="p-6">
          {/* Step 1: Investor Identity */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tp('About you')}</h3>
                <p className="text-xs text-slate-500">{tp(verified ? 'Your name and date of birth come from your verified identity.' : 'Enter your name exactly as it appears on your PAN.')}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {verified ? (
                  <VerifiedIdentityFields verified={verified} />
                ) : (
                  <>
                <Input
                  label={tp('First Name')}
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  required
                />
                <Input
                  label={tp('Last Name')}
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  required
                />
                <Input
                  label={tp('Date of Birth')}
                  type="date"
                  value={formData.dateOfBirth}
                  onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                  required
                />
                  </>
                )}
                <Select
                  label={tp('Occupation')}
                  value={formData.occupationType}
                  onChange={(e) => setFormData({ ...formData, occupationType: e.target.value })}
                >
                  <option value="" disabled>{tp('Choose one')}</option>
                  <option value="BUSINESS">{tp('Business Enterprise')}</option>
                  <option value="SALARIED">{tp('Salaried Corporate')}</option>
                  <option value="PROFESSIONAL">{tp('Self-employed professional')}</option>
                  <option value="INSTITUTIONAL">{tp('Family office or company')}</option>
                </Select>
                <Select
                  label={tp('Main source of the money you\'ll lend')}
                  value={formData.sourceOfFunds}
                  onChange={(e) => setFormData({ ...formData, sourceOfFunds: e.target.value })}
                >
                  <option value="" disabled>{tp('Choose one')}</option>
                  <option value="SALARY">{tp('Salary')}</option>
                  <option value="BUSINESS_PROFITS">{tp('Business income')}</option>
                  <option value="INVESTMENT_INCOME">{tp('Investments or savings')}</option>
                </Select>
                <Select
                  label={tp('Do you or a close relative hold, or used to hold, a prominent public office?')}
                  value={formData.publicOffice}
                  onChange={(e) => setFormData({ ...formData, publicOffice: e.target.value })}
                >
                  <option value="" disabled>{tp('Choose one')}</option>
                  <option value="NO">{tp('No')}</option>
                  <option value="YES">{tp('Yes')}</option>
                </Select>
                {!wfMode && (
                  <>
                <div className="sm:col-span-2">
                  <Input
                    label={tp('PAN')}
                    value={formData.pan}
                    onChange={(e) => setFormData({ ...formData, pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    helperText={tp('Your personal PAN: 5 letters, 4 digits, 1 letter')}
                    error={formData.pan.length === 10 && !panValid ? 'This is not a valid PAN format.' : undefined}
                    maxLength={10}
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                </div>
                  </>
                )}
                {bankVerified && journey ? (
                  <div className="sm:col-span-2"><VerifiedBankSummary bank={journey.bank} /></div>
                ) : (
                  <>
                {wfMode && (
                  <p className="sm:col-span-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    {tp('Use the same bank account you verified during your identity check. It must be in your own name.')}
                    {journey?.bank.mustMatchLast4 ? ` ${tp('Account ending')} ${journey.bank.mustMatchLast4}.` : ''}
                  </p>
                )}
                <Input
                  label={tp('Bank account number')}
                  value={formData.bankAccount}
                  onChange={(e) => setFormData({ ...formData, bankAccount: e.target.value })}
                  required
                />
                <Input
                  label={tp('IFSC')}
                  value={formData.bankIfsc}
                  onChange={(e) => setFormData({ ...formData, bankIfsc: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  error={formData.bankIfsc.length === 11 && !ifscValid ? 'This is not a valid IFSC.' : undefined}
                  maxLength={11}
                  autoComplete="off"
                  required
                />
                  </>
                )}
              </div>
            </div>
          )}

          {/* Step 2: Identity verification (PAN + Aadhaar via DigiLocker + live photo) */}
          {step === 2 && <IdentityVerificationStep value={identity} onChange={setIdentity} />}

          {/* Step 2: Statutory Exposure Limits & CA Net-Worth */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {tp('How much you plan to lend')}
                </h3>
                <p className="text-xs text-slate-500">
                  Up to ₹50 lakh across all P2P platforms; above ₹10 lakh you need a CA certificate.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label={tp('Planned Investment on Bankscart (₹)')}
                  type="number"
                  value={formData.plannedExposure}
                  onChange={(e) => setFormData({ ...formData, plannedExposure: e.target.value })}
                  required
                />
                <Input
                  label={tp('Already lent on other P2P platforms (₹)')}
                  type="number"
                  value={formData.outsideExposure}
                  onChange={(e) => setFormData({ ...formData, outsideExposure: e.target.value })}
                  required
                />
              </div>

              {/* Exposure Calculation Box */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-ink-muted block">{tp('Your total P2P lending across all platforms')}</span>
                  <strong className="money text-lg text-slate-900 dark:text-slate-100">
                    ₹{formatRupees(totalDeclaredExposure, false)}
                  </strong>
                </div>
                <Badge variant={totalDeclaredExposure > 5000000 ? 'danger' : requiresCaCert ? 'warning' : 'success'} size="sm" dot>
                  {totalDeclaredExposure > 5000000
                    ? 'Above the ₹50 lakh limit'
                    : requiresCaCert
                    ? 'Over ₹10 lakh: CA certificate needed'
                    : 'Within the ₹10 lakh standard limit'}
                </Badge>
              </div>

              {/* CA Certificate Section */}
              {requiresCaCert && (
                <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                        {tp('You need a CA net-worth certificate')}
                      </h4>
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        {tp('A practising Chartered Accountant must certify a net worth of at least ₹50,00,000.')}
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={formData.hasCaCertificate}
                      onChange={(e) => setFormData({ ...formData, hasCaCertificate: e.target.checked })}
                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span><LegalPhrase text={'I have a valid CA net-worth certificate showing at least ₹50,00,000'} /></span>
                  </label>

                  {formData.hasCaCertificate && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-amber-200 dark:border-amber-900/60">
                      <Input
                        label={tp('UDIN on the certificate')}
                        value={formData.caUdin}
                        onChange={(e) => setFormData({ ...formData, caUdin: e.target.value })}
                        required
                      />
                      <Input
                        label={tp('CA membership number')}
                        value={formData.caMembershipNumber}
                        onChange={(e) => setFormData({ ...formData, caMembershipNumber: e.target.value })}
                        required
                      />
                      <Input
                        label={tp('Net worth on the certificate (₹)')}
                        type="number"
                        value={formData.caCertifiedNetWorth}
                        onChange={(e) => setFormData({ ...formData, caCertifiedNetWorth: e.target.value })}
                        required
                      />
                      <Input
                        label={tp('Date on the certificate')}
                        type="date"
                        value={formData.caCertIssueDate}
                        onChange={(e) => setFormData({ ...formData, caCertIssueDate: e.target.value })}
                        required
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step 3: Nominee & Risk Declaration */}
          {step === 4 && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {tp('Nominee and risk declaration')}
                </h3>
                <p className="text-xs text-slate-500">
                  {tp('Who should receive your money if something happens to you.')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Input
                  label={tp('Nominee\'s full name')}
                  value={formData.nomineeName}
                  onChange={(e) => setFormData({ ...formData, nomineeName: e.target.value })}
                  required
                />
                <Input
                  label={tp('Relationship')}
                  value={formData.nomineeRelationship}
                  onChange={(e) => setFormData({ ...formData, nomineeRelationship: e.target.value })}
                  required
                />
                <Input
                  label={tp('Nominee\'s phone')}
                  value={formData.nomineeContact}
                  onChange={(e) => setFormData({ ...formData, nomineeContact: e.target.value })}
                  required
                />
              </div>

              <AgreeToTerms
                checked={formData.riskAcknowledged}
                onChange={(v) => setFormData({ ...formData, riskAcknowledged: v })}
                linkLabel="risk declaration"
                title={tp('Risk declaration')}
              >
                <p><LegalPhrase text={'I understand that peer-to-peer lending involves unsecured lending transactions. Bankscart does not assure the return of principal or payment of interest.'} /></p>
                <p><LegalPhrase text={'If a borrower defaults, I may lose my entire principal. Bankscart does not provide any assurance or guarantee for loan recovery and does not promote P2P lending as an assured-return product.'} /></p>
                <p><LegalPhrase text={'This declaration is required under paragraph 46 of the RBI NBFC-P2P Directions, 2025.'} /></p>
              </AgreeToTerms>

              <AgreeToTerms
                checked={allConsentsGiven}
                onChange={(v) => setConsents(Object.fromEntries(LENDER_CONSENTS.map((c) => [c.key, v])))}
                linkLabel="terms and data consents"
                title={tp('Terms and data consents')}
              >
                <p>{tp('By ticking the box, you give each of these consents. All of them are needed to open a lender account.')}</p>
                <ul>
                  {LENDER_CONSENTS.map((c) => (
                    <li key={c.key}>{c.label}</li>
                  ))}
                </ul>
                <p><LegalPhrase text={"You can withdraw a consent later from Settings; some are needed to keep your account and loans running."} /></p>
              </AgreeToTerms>
            </div>
          )}

          {/* Step 4: Verification Summary */}
          {step === 5 && (
            <div className="space-y-4">
              {result ? (
                <KycOutcomePanel outcome={result} />
              ) : (
                <p className="text-xs text-slate-500">{tp('No result yet.')}</p>
              )}
              {result?.status === 'KYC_VERIFIED' && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {tp('Investment limit you declared:')} <span className="font-semibold text-slate-900 dark:text-slate-100">₹{formatRupees(totalDeclaredExposure, false)}</span>.
                  {tp("You choose each loan yourself; Bankscart never invests automatically.")}
                </p>
              )}
            </div>
          )}
        </CardContent>

        <CardFooter>
          {step > 1 && step < 5 ? (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={goBack}
            >
              {tp("Previous")}
            </Button>
          ) : (
            <div />
          )}

          {step < 4 && (
            <Button
              variant="primary"
              size="sm"
              disabled={!canAdvance}
              rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              onClick={goNext}
            >
              {tp("Next Step")}
            </Button>
          )}

          {step === 4 && (
            <Button
              variant="brand"
              size="sm"
              isLoading={loading}
              disabled={!formData.riskAcknowledged || !allConsentsGiven}
              onClick={handleSubmit}
              rightIcon={<ShieldCheck className="w-4 h-4" />}
            >
              {tp("Complete Registration & Accept Terms")}
            </Button>
          )}

          {step === 5 && (
            <Link
              href="/lender"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              {tp("Go to my lender portal")}
            </Link>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
