'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

import React, { useState } from 'react';
import { 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight, 
  ArrowLeft, 
  Building2, 
  CreditCard, 
  FileText, 
  User, 
  Lock,
  Clock
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { PageHeader } from '@/components/layout/PageHeader';
import Link from 'next/link';
import { IdentityVerificationStep, IdentityVerificationValue } from './IdentityVerificationStep';
import { KycOutcomePanel } from './KycOutcomePanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { checkDevice } from '@/lib/client/device-risk';
import { AgreeToTerms } from '@/components/ui/TermsConsent';
import { useOnboardingJourney, OnboardingProgress, IdentityGate, VerifiedIdentityFields, VerifiedBankSummary } from './OnboardingJourney';

export default function BorrowerOnboardingWizard() {
  const { tp } = useI18n();
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'MALE',
    occupationType: '', // chosen by the customer; never preselected
    sourceOfFunds: '',
    annualIncome: '',
    pan: '',
    bankAccount: '',
    bankIfsc: '',
    addressLine1: '',
    city: '',
    state: '',
    pincode: '',
    isPep: false,
    // DPDP Act 2023: consent requires a clear affirmative action, so nothing is pre-ticked.
    consents: {
      TERMS: false,
      PRIVACY: false,
      KYC: false,
      PAN: false,
      BANK: false,
      BUREAU: false,
      LISTING: false,
      MARKETING: false,
    }
  });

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
  const visibleSteps = wfMode ? [1, 2, ...(bankVerified ? [] : [3]), 5, 6] : [1, 2, 3, 4, 5, 6];

  const MANDATORY_CONSENTS = ['TERMS', 'PRIVACY', 'KYC', 'PAN', 'BANK', 'BUREAU', 'LISTING'] as const;
  const allConsentsGiven = MANDATORY_CONSENTS.every((k) => (formData.consents as any)[k] === true);

  const panValid = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(formData.pan);
  const ifscValid = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.bankIfsc);
  const canAdvance =
    step === 1
      ? Boolean(verified) || (formData.firstName.trim() !== '' && formData.lastName.trim() !== '' && formData.dateOfBirth !== '')
      : step === 2
      ? Number(formData.annualIncome) > 0 && formData.occupationType !== '' && formData.sourceOfFunds !== ''
      : step === 3
      ? (wfMode || panValid) && ifscValid && formData.bankAccount.trim().length >= 6
      : true;

  const handleNext = () => {
    setError(null);
    setStep((prev) => visibleSteps.find((n) => n > prev) ?? 6);
  };

  const handleBack = () => {
    setError(null);
    setStep((prev) => [...visibleSteps].reverse().find((n) => n < prev) ?? 1);
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    // Phase 67: Deepvue device check before identity details are submitted.
    const device = await checkDevice('BORROWER_ONBOARDING');
    if (device.action === 'BLOCK') {
      setError("We couldn't verify this device, so we can't continue onboarding here. Contact support from Help and complaints.");
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/v1/onboarding/borrower', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { ...csrfHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: verified ? verified.firstName : formData.firstName,
          lastName: verified ? verified.lastName : formData.lastName,
          dateOfBirth: verified ? verified.dateOfBirth : formData.dateOfBirth,
          gender: formData.gender,
          occupationType: formData.occupationType,
          sourceOfFunds: formData.sourceOfFunds,
          annualIncomePaise: (BigInt(formData.annualIncome) * 100n).toString(),
          pan: wfMode ? undefined : formData.pan,
          bankAccountNumber: bankVerified ? undefined : formData.bankAccount,
          bankIfsc: bankVerified ? undefined : formData.bankIfsc,
          addressLine1: formData.addressLine1,
          city: formData.city,
          state: formData.state,
          pincode: formData.pincode,
          isPoliticallyExposed: formData.isPep,
          aadhaarConsent: identity.aadhaarConsent,
          livePhotoCaptureRef: identity.livePhotoCaptureRef,
          consentsAccepted: allConsentsGiven,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data?.code === 'IDENTITY_IN_PROGRESS' || data?.code === 'IDENTITY_RETRY_REQUIRED') void reloadJourney();
        throw apiError(data, 'Onboarding submission failed.');
      }

      setResult(data.result);
      setStep(6);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const stepLabels = [
    'About you',
    'Income',
    wfMode ? 'Bank account' : 'Bank and PAN',
    'Verify identity',
    'Consents',
    'Result',
  ];

  if (identityGate && journey) {
    return (
      <div className="space-y-6 max-w-3xl mx-auto">
        <PageHeader title={tp('Verify your identity')} description={tp('A few details to confirm who you are. It takes about 5 minutes.')} />
        <OnboardingProgress journey={journey} showNextAction={false} />
        <IdentityGate journey={journey} onCheckAgain={() => void reloadJourney()} checking={journeyLoading} />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title={tp(wfMode ? 'Add your details' : 'Verify your identity')}
        description={tp(wfMode ? 'Your identity is verified. Add a few details we can’t get from DigiLocker.' : 'A few details to confirm who you are. It takes about 5 minutes.')}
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
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-mono font-bold text-xs ${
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
          {/* Step 1: Personal Identity */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tp("Personal Information (CIDR Match)")}</h3>
                <p className="text-xs text-slate-500">{tp('Provide official identity details as recorded in DigiLocker / Aadhaar.')}</p>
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
                  label={tp('Gender')}
                  value={formData.gender}
                  onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                >
                  <option value="MALE">{tp('Male')}</option>
                  <option value="FEMALE">{tp('Female')}</option>
                  <option value="OTHER">{tp('Other')}</option>
                </Select>
                <div className="sm:col-span-2">
                  <Input
                    label={tp('Current Residential Address')}
                    value={formData.addressLine1}
                    onChange={(e) => setFormData({ ...formData, addressLine1: e.target.value })}
                    required
                  />
                </div>
                <Input
                  label={tp('City')}
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  required
                />
                <Input
                  label={tp('State')}
                  value={formData.state}
                  onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                  required
                />
                <Input
                  label={tp('Pincode')}
                  value={formData.pincode}
                  onChange={(e) => setFormData({ ...formData, pincode: e.target.value })}
                  maxLength={6}
                  required
                />
              </div>
            </div>
          )}

          {/* Step 2: Financial Coordinates */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tp("Financial Profile & PEP Status")}</h3>
                <p className="text-xs text-slate-500">{tp("Declared income and regulatory Politically Exposed Person (PEP) check.")}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label={tp('Occupation Type')}
                  value={formData.occupationType}
                  onChange={(e) => setFormData({ ...formData, occupationType: e.target.value })}
                >
                  <option value="" disabled>{tp('Choose one')}</option>
                  <option value="SALARIED">{tp('Salaried Employee')}</option>
                  <option value="SELF_EMPLOYED_PROFESSIONAL">{tp('Self Employed Professional')}</option>
                  <option value="BUSINESS">{tp('Business / Trader')}</option>
                  <option value="RETIRED">{tp('Retired')}</option>
                </Select>

                <Select
                  label={tp('Primary Source of Funds')}
                  value={formData.sourceOfFunds}
                  onChange={(e) => setFormData({ ...formData, sourceOfFunds: e.target.value })}
                >
                  <option value="" disabled>{tp('Choose one')}</option>
                  <option value="SALARY">{tp('Salary / Wages')}</option>
                  <option value="BUSINESS_PROFITS">{tp('Business Revenue')}</option>
                  <option value="INVESTMENT_INCOME">{tp('Investment Income')}</option>
                </Select>

                <div className="sm:col-span-2">
                  <Input
                    label={tp('Declared Annual Income (₹)')}
                    type="number"
                    value={formData.annualIncome}
                    onChange={(e) => setFormData({ ...formData, annualIncome: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.isPep}
                    onChange={(e) => setFormData({ ...formData, isPep: e.target.checked })}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <div className="text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-semibold block">{tp("Politically Exposed Person (PEP) Declaration")}</span>
                    <span className="text-slate-500 block text-xs mt-0.5">
                      {tp('Tick if you or a close relative holds a prominent public office.')}
                    </span>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* Step 3: Banking & PAN */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tp("Banking & Direct Tax Coordinates")}</h3>
                <p className="text-xs text-slate-500">{tp('Linked bank account for penny-drop verification and eNACH mandate.')}</p>
              </div>

              {wfMode && (
                <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  {tp('Use the same bank account you verified during your identity check. It must be in your own name.')}
                  {journey?.bank.mustMatchLast4 ? ` ${tp('Account ending')} ${journey.bank.mustMatchLast4}.` : ''}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {!wfMode && (
                <div className="sm:col-span-2">
                  <Input
                    label={tp('Permanent Account Number (PAN)')}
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
                )}

                <Input
                  label={tp('Bank Account Number')}
                  value={formData.bankAccount}
                  onChange={(e) => setFormData({ ...formData, bankAccount: e.target.value })}
                  required
                />

                <Input
                  label={tp('Bank IFSC Code')}
                  value={formData.bankIfsc}
                  onChange={(e) => setFormData({ ...formData, bankIfsc: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  error={formData.bankIfsc.length === 11 && !ifscValid ? 'This is not a valid IFSC.' : undefined}
                  maxLength={11}
                  autoComplete="off"
                  required
                />
              </div>
            </div>
          )}

          {/* Step 4: Identity verification (PAN + Aadhaar via DigiLocker + live photo) */}
          {step === 4 && <IdentityVerificationStep value={identity} onChange={setIdentity} />}

          {/* Step 5: Consents & DPDP */}
          {step === 5 && bankVerified && journey && <div className="mb-4"><VerifiedBankSummary bank={journey.bank} /></div>}
          {step === 5 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-base font-semibold text-ink dark:text-slate-100">{tp('Your consents')}</h3>
                <p className="text-sm text-ink-muted">{tp('One tick covers the uses of your data listed in the consent. Open it to read each one.')}</p>
              </div>

              {/* One affirmative tick (never pre-ticked) accepts every mandatory consent; each purpose is listed in the popup. */}
              <AgreeToTerms
                checked={allConsentsGiven}
                onChange={(on) =>
                  setFormData({
                    ...formData,
                    consents: { ...formData.consents, ...Object.fromEntries(MANDATORY_CONSENTS.map((k) => [k, on])) },
                  })
                }
                prefix="I have read and agree to the"
                linkLabel="terms and data consents"
                title={tp('Terms and data consents')}
              >
                <p><LegalPhrase text={"By ticking the box you confirm each of the following (Digital Personal Data Protection Act, 2023):"} /></p>
                <ol>
                  <li><LegalPhrase text={"I accept the Terms of Service and how borrowing works on Bankscart (Model A)."} /></li>
                  <li><LegalPhrase text={'I have read the Privacy Notice and my rights under the DPDP Act, 2023.'} /></li>
                  <li><LegalPhrase text={"You may verify my identity, including a search of the Central KYC (CKYC) registry."} /></li>
                  <li><LegalPhrase text={"You may check my PAN and name with the Income Tax Department (via NSDL)."} /></li>
                  <li><LegalPhrase text={"You may confirm my bank account with a small test credit (IMPS penny drop) and a name match."} /></li>
                  <li><LegalPhrase text={"You may get my credit report from CIBIL or Experian (Credit Information Companies (Regulation) Act, 2005)."} /></li>
                  <li><LegalPhrase text={"You may show my loan request to lenders without my name (anonymised listing, Model A)."} /></li>
                </ol>
                <p><LegalPhrase text={"You can withdraw a consent later from Settings; some uses are needed to keep your account and loans running."} /></p>
              </AgreeToTerms>
            </div>
          )}

          {/* Step 6: KYC result */}
          {step === 6 && (
            <div className="space-y-4">
              {result ? <KycOutcomePanel outcome={result} /> : <p className="text-xs text-slate-500">{tp('No result yet.')}</p>}
            </div>
          )}
        </CardContent>

        <CardFooter>
          {step > 1 && step < 6 ? (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={handleBack}
            >
              {tp("Previous")}
            </Button>
          ) : (
            <div />
          )}

          {step < 5 && (
            <Button
              variant="primary"
              disabled={!canAdvance}
              size="sm"
              rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              onClick={handleNext}
            >
              {tp("Next Step")}
            </Button>
          )}

          {step === 5 && (
            <Button
              variant="brand"
              size="sm"
              isLoading={loading}
              disabled={!allConsentsGiven}
              onClick={handleSubmit}
              rightIcon={<ShieldCheck className="w-4 h-4" />}
            >
              {tp("Submit & Verify e-KYC")}
            </Button>
          )}

          {step === 6 && (
            <Link
              href="/borrower"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              {tp("Go to my borrower portal")}
            </Link>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
