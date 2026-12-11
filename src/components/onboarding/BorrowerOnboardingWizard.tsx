'use client';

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
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { PageHeader } from '@/components/layout/PageHeader';
import Link from 'next/link';
import { IdentityVerificationStep, IdentityVerificationValue } from './IdentityVerificationStep';
import { KycOutcomePanel } from './KycOutcomePanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function BorrowerOnboardingWizard() {
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'MALE',
    occupationType: 'SALARIED',
    sourceOfFunds: 'SALARY',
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


  const MANDATORY_CONSENTS = ['TERMS', 'PRIVACY', 'KYC', 'PAN', 'BANK', 'BUREAU', 'LISTING'] as const;
  const allConsentsGiven = MANDATORY_CONSENTS.every((k) => (formData.consents as any)[k] === true);

  const panValid = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(formData.pan);
  const ifscValid = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.bankIfsc);
  const canAdvance =
    step === 1
      ? formData.firstName.trim() !== '' && formData.lastName.trim() !== '' && formData.dateOfBirth !== ''
      : step === 2
      ? Number(formData.annualIncome) > 0
      : step === 3
      ? panValid && ifscValid && formData.bankAccount.trim().length >= 6
      : true;

  const handleNext = () => {
    setError(null);
    setStep(prev => Math.min(prev + 1, 6));
  };

  const handleBack = () => {
    setError(null);
    setStep(prev => Math.max(prev - 1, 1));
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/v1/onboarding/borrower', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: formData.firstName,
          lastName: formData.lastName,
          dateOfBirth: formData.dateOfBirth,
          gender: formData.gender,
          occupationType: formData.occupationType,
          sourceOfFunds: formData.sourceOfFunds,
          annualIncomePaise: (BigInt(formData.annualIncome) * 100n).toString(),
          pan: formData.pan,
          bankAccountNumber: formData.bankAccount,
          bankIfsc: formData.bankIfsc,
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
        throw new Error(data.error || 'Onboarding submission failed.');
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
    'Personal Identity',
    'Financial Coordinates',
    'Banking & PAN',
    'Verify identity',
    'Consents & DPDP',
    'KYC result',
  ];

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title="Borrower Customer Identification & e-KYC"
        description="RBI KYC Directions 2025 & DPDP Act 2023 purpose-specific consent verified onboarding."
        badge={
          <Badge variant="brand" size="sm">
            Model A Onboarding
          </Badge>
        }
      />

      {/* Progress Stepper */}
      <nav aria-label="Progress" className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <ol className="flex items-center justify-between gap-2 overflow-x-auto">
          {stepLabels.map((lbl, idx) => {
            const stepNum = idx + 1;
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
                  {isDone ? '✓' : stepNum}
                </div>
                <span className={`hidden sm:inline ${isActive ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}>
                  {lbl}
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
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Personal Information (CIDR Match)</h3>
                <p className="text-xs text-slate-500">Provide official identity details as recorded in DigiLocker / Aadhaar.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="First Name"
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  required
                />
                <Input
                  label="Last Name"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  required
                />
                <Input
                  label="Date of Birth"
                  type="date"
                  value={formData.dateOfBirth}
                  onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                  required
                />
                <Select
                  label="Gender"
                  value={formData.gender}
                  onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                >
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </Select>
                <div className="sm:col-span-2">
                  <Input
                    label="Current Residential Address"
                    value={formData.addressLine1}
                    onChange={(e) => setFormData({ ...formData, addressLine1: e.target.value })}
                    required
                  />
                </div>
                <Input
                  label="City"
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  required
                />
                <Input
                  label="State"
                  value={formData.state}
                  onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                  required
                />
                <Input
                  label="Pincode"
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
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Financial Profile & PEP Status</h3>
                <p className="text-xs text-slate-500">Declared income and regulatory Politically Exposed Person (PEP) check.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Occupation Type"
                  value={formData.occupationType}
                  onChange={(e) => setFormData({ ...formData, occupationType: e.target.value })}
                >
                  <option value="SALARIED">Salaried Employee</option>
                  <option value="SELF_EMPLOYED_PROFESSIONAL">Self Employed Professional</option>
                  <option value="BUSINESS">Business / Trader</option>
                  <option value="RETIRED">Retired</option>
                </Select>

                <Select
                  label="Primary Source of Funds"
                  value={formData.sourceOfFunds}
                  onChange={(e) => setFormData({ ...formData, sourceOfFunds: e.target.value })}
                >
                  <option value="SALARY">Salary / Wages</option>
                  <option value="BUSINESS_PROFITS">Business Revenue</option>
                  <option value="INVESTMENT_INCOME">Investment Income</option>
                </Select>

                <div className="sm:col-span-2">
                  <Input
                    label="Declared Annual Income (₹)"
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
                    <span className="font-semibold block">Politically Exposed Person (PEP) Declaration</span>
                    <span className="text-slate-500 block text-[11px] mt-0.5">
                      Check this box if you or any close relative holds a prominent public function (RBI Master Direction on KYC).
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
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Banking & Direct Tax Coordinates</h3>
                <p className="text-xs text-slate-500">Linked bank account for penny-drop verification and eNACH mandate.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <Input
                    label="Permanent Account Number (PAN)"
                    value={formData.pan}
                    onChange={(e) => setFormData({ ...formData, pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    helperText="Your personal PAN: 5 letters, 4 digits, 1 letter"
                    error={formData.pan.length === 10 && !panValid ? 'This is not a valid PAN format.' : undefined}
                    maxLength={10}
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                </div>

                <Input
                  label="Bank Account Number"
                  value={formData.bankAccount}
                  onChange={(e) => setFormData({ ...formData, bankAccount: e.target.value })}
                  required
                />

                <Input
                  label="Bank IFSC Code"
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
          {step === 5 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Digital Personal Data Protection (DPDP) Consents</h3>
                <p className="text-xs text-slate-500">Statutory notice and itemized purpose consent pursuant to DPDP Act, 2023.</p>
              </div>

              <div className="space-y-3 text-xs">
                {[
                  { key: 'TERMS', label: 'Platform Terms of Service & Model A Borrowing Guidelines' },
                  { key: 'PRIVACY', label: 'DPDP Privacy Notice & Data Principal Rights' },
                  { key: 'KYC', label: 'Customer Due Diligence & C-KYC Registry Search' },
                  { key: 'PAN', label: 'NSDL / Income Tax PAN Name & Authenticity Verification' },
                  { key: 'BANK', label: 'IMPS Penny-Drop Verification & Name Match Validation' },
                  { key: 'BUREAU', label: 'CIBIL / Experian Credit Bureau Score Pull (CICRA Act, 2005)' },
                  { key: 'LISTING', label: 'Anonymized Listing on Manual P2P Marketplace (Model A)' },
                ].map((item) => (
                  <label key={item.key} className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={(formData.consents as any)[item.key]}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          consents: { ...formData.consents, [item.key]: e.target.checked },
                        })
                      }
                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Step 6: KYC result */}
          {step === 6 && (
            <div className="space-y-4">
              {result ? <KycOutcomePanel outcome={result} /> : <p className="text-xs text-slate-500">No result yet.</p>}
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
              Previous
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
              Next Step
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
              Submit & Verify e-KYC
            </Button>
          )}

          {step === 6 && (
            <Link
              href="/borrower"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              Go to my borrower portal
            </Link>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
