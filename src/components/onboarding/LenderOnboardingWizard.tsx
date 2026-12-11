'use client';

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
  DollarSign,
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

export default function LenderOnboardingWizard() {
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    occupationType: 'SALARIED',
    sourceOfFunds: 'SALARY',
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
  // DPDP Act 2023: itemised purpose consents, none pre-ticked.
  const LENDER_CONSENTS = [
    { key: 'TERMS', label: 'Platform terms of service and Model A lending rules' },
    { key: 'PRIVACY', label: 'Privacy notice and my data principal rights' },
    { key: 'KYC', label: 'KYC processing, including PAN, DigiLocker and CKYC checks' },
    { key: 'BANK', label: 'Bank account verification (penny drop)' },
    { key: 'COMMUNICATION', label: 'Service messages about my account by email and SMS' },
  ] as const;
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const allConsentsGiven = LENDER_CONSENTS.every((c) => consents[c.key] === true);

  const [identity, setIdentity] = useState<IdentityVerificationValue>({ aadhaarConsent: false });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const totalDeclaredExposure = (Number(formData.plannedExposure) || 0) + (Number(formData.outsideExposure) || 0);
  const requiresCaCert = totalDeclaredExposure > 1000000; // > ₹10 Lakhs
  const panValid = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(formData.pan);
  const ifscValid = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.bankIfsc);
  const step1Complete =
    formData.firstName.trim() !== '' && formData.lastName.trim() !== '' && formData.dateOfBirth !== '' &&
    panValid && formData.bankAccount.trim().length >= 6 && ifscValid;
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
        throw new Error("Statutory Limit Breach: Aggregate P2P investment cannot exceed ₹50,00,000 across all platforms (RBI Paragraph 26).");
      }

      if (requiresCaCert && !formData.hasCaCertificate) {
        throw new Error("CA Net-Worth Certificate is mandatory for investments exceeding ₹10,00,000 (RBI Paragraph 26).");
      }

      const res = await fetch('/api/v1/onboarding/lender', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { ...csrfHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: formData.firstName,
          lastName: formData.lastName,
          dateOfBirth: formData.dateOfBirth,
          occupationType: formData.occupationType,
          sourceOfFunds: formData.sourceOfFunds,
          pan: formData.pan,
          bankAccountNumber: formData.bankAccount,
          bankIfsc: formData.bankIfsc,
          plannedP2pExposurePaise: (BigInt(formData.plannedExposure) * 100n).toString(),
          declaredOutsideP2pExposurePaise: (BigInt(formData.outsideExposure) * 100n).toString(),
          hasCaNetWorthCert: formData.hasCaCertificate,
          caCertificate: formData.hasCaCertificate ? {
            caMembershipNumber: formData.caMembershipNumber,
            caUdin: formData.caUdin,
            certifiedNetWorthPaise: (BigInt(formData.caCertifiedNetWorth || 5000000) * 100n).toString(),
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
        throw new Error(data.error || 'Lender onboarding failed.');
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

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title="Set up your lender account"
        description="Confirm your identity and bank account, tell us how much you plan to lend, and add a nominee. It takes about five minutes."
        badge={
          <Badge variant="brand" size="sm">
            You choose every loan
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
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-semibold text-xs ${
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
          {/* Step 1: Investor Identity */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">About you</h3>
                <p className="text-xs text-slate-500">Enter your name exactly as it appears on your PAN.</p>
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
                  label="Occupation"
                  value={formData.occupationType}
                  onChange={(e) => setFormData({ ...formData, occupationType: e.target.value })}
                >
                  <option value="BUSINESS">Business Enterprise</option>
                  <option value="SALARIED">Salaried Corporate</option>
                  <option value="PROFESSIONAL">Self-employed professional</option>
                  <option value="INSTITUTIONAL">Family office or company</option>
                </Select>
                <div className="sm:col-span-2">
                  <Input
                    label="PAN"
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
                  label="Bank account number"
                  value={formData.bankAccount}
                  onChange={(e) => setFormData({ ...formData, bankAccount: e.target.value })}
                  required
                />
                <Input
                  label="IFSC"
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

          {/* Step 2: Identity verification (PAN + Aadhaar via DigiLocker + live photo) */}
          {step === 2 && <IdentityVerificationStep value={identity} onChange={setIdentity} />}

          {/* Step 2: Statutory Exposure Limits & CA Net-Worth */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Prudential Limits & Net Worth Suitability (RBI Paragraph 26)
                </h3>
                <p className="text-xs text-slate-500">
                  Aggregate P2P lending is capped at ₹50 Lakhs across all platforms. Lending over ₹10 Lakhs mandates a practicing CA certificate.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Planned Investment on Bankscart (₹)"
                  type="number"
                  value={formData.plannedExposure}
                  onChange={(e) => setFormData({ ...formData, plannedExposure: e.target.value })}
                  required
                />
                <Input
                  label="Already lent on other P2P platforms (₹)"
                  type="number"
                  value={formData.outsideExposure}
                  onChange={(e) => setFormData({ ...formData, outsideExposure: e.target.value })}
                  required
                />
              </div>

              {/* Exposure Calculation Box */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-ink-muted block">Your total P2P lending across all platforms</span>
                  <strong className="money text-lg text-slate-900 dark:text-slate-100">
                    ₹{formatRupees(totalDeclaredExposure, false)}
                  </strong>
                  <span className="text-xs text-slate-400 block mt-0.5">
                    RBI limit: ₹50,00,000 across all P2P platforms (para 26)
                  </span>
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
                        You need a CA net-worth certificate
                      </h4>
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        To lend more than ₹10 lakh across P2P platforms, RBI rules (para 26) require a practising Chartered Accountant to certify a net worth of at least ₹50,00,000.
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
                    <span>I have a valid CA net-worth certificate showing at least ₹50,00,000</span>
                  </label>

                  {formData.hasCaCertificate && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-amber-200 dark:border-amber-900/60">
                      <Input
                        label="UDIN on the certificate"
                        value={formData.caUdin}
                        onChange={(e) => setFormData({ ...formData, caUdin: e.target.value })}
                        required
                      />
                      <Input
                        label="CA membership number"
                        value={formData.caMembershipNumber}
                        onChange={(e) => setFormData({ ...formData, caMembershipNumber: e.target.value })}
                        required
                      />
                      <Input
                        label="Net worth on the certificate (₹)"
                        type="number"
                        value={formData.caCertifiedNetWorth}
                        onChange={(e) => setFormData({ ...formData, caCertifiedNetWorth: e.target.value })}
                        required
                      />
                      <Input
                        label="Date on the certificate"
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
                  Nominee and risk declaration
                </h3>
                <p className="text-xs text-slate-500">
                  Who should receive your money if something happens to you, and your acceptance of the risks of P2P lending.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Input
                  label="Nominee's full name"
                  value={formData.nomineeName}
                  onChange={(e) => setFormData({ ...formData, nomineeName: e.target.value })}
                  required
                />
                <Input
                  label="Relationship"
                  value={formData.nomineeRelationship}
                  onChange={(e) => setFormData({ ...formData, nomineeRelationship: e.target.value })}
                  required
                />
                <Input
                  label="Nominee's phone"
                  value={formData.nomineeContact}
                  onChange={(e) => setFormData({ ...formData, nomineeContact: e.target.value })}
                  required
                />
              </div>

              {/* Statutory Risk Notice under Paragraph 46 */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Risk declaration (RBI para 46)
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  I understand that peer-to-peer lending involves unsecured lending transactions. Bankscart does not assure the return of principal or payment of interest. In case of default by a borrower, there exists a likelihood of loss of entire principal. I acknowledge that Bankscart does not provide any assurance or guarantee for loan recovery and does not promote P2P lending as an assured-return product.
                </p>
                <label className="flex items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 cursor-pointer text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={formData.riskAcknowledged}
                    onChange={(e) => setFormData({ ...formData, riskAcknowledged: e.target.checked })}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>I explicitly confirm and accept the statutory risk declaration under Paragraph 46.</span>
                </label>
              </div>

              <fieldset className="space-y-2.5">
                <legend className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">Your consents (all required)</legend>
                {LENDER_CONSENTS.map((c) => (
                  <label key={c.key} className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      name={`consent-${c.key}`}
                      checked={consents[c.key] === true}
                      onChange={(e) => setConsents({ ...consents, [c.key]: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500"
                    />
                    <span>{c.label}</span>
                  </label>
                ))}
              </fieldset>
            </div>
          )}

          {/* Step 4: Verification Summary */}
          {step === 5 && (
            <div className="space-y-4">
              {result ? (
                <KycOutcomePanel outcome={result} />
              ) : (
                <p className="text-xs text-slate-500">No result yet.</p>
              )}
              {result?.status === 'KYC_VERIFIED' && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Investment limit you declared: <span className="font-semibold text-slate-900 dark:text-slate-100">₹{formatRupees(totalDeclaredExposure, false)}</span>.
                  You choose each loan yourself; Bankscart never invests automatically.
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
              onClick={() => setStep(step - 1)}
            >
              Previous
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
              onClick={() => setStep(step + 1)}
            >
              Next Step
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
              Complete Registration & Accept Terms
            </Button>
          )}

          {step === 5 && (
            <Link
              href="/lender"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              Go to my lender portal
            </Link>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
