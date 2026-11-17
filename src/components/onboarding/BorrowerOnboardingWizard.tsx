'use client';

import React, { useState, useEffect } from 'react';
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

export default function BorrowerOnboardingWizard() {
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: 'Rahul',
    lastName: 'Sharma',
    dateOfBirth: '1992-04-18',
    gender: 'MALE',
    occupationType: 'SALARIED',
    sourceOfFunds: 'SALARY',
    annualIncome: '750000',
    pan: 'ABCDE1234F',
    bankAccount: '10987654321',
    bankIfsc: 'ICIC0000011',
    addressLine1: 'B-402, Green Meadows',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    isPep: false,
    consents: {
      TERMS: true,
      PRIVACY: true,
      KYC: true,
      PAN: true,
      BANK: true,
      BUREAU: true,
      LISTING: true,
      MARKETING: false,
    }
  });

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const s = params.get('step');
      if (s) {
        const stepNum = parseInt(s, 10);
        if (stepNum >= 1 && stepNum <= 5) {
          setStep(stepNum);
          if (stepNum === 5 && !result) {
            setResult({
              applicationId: '2026-0884',
              status: 'VERIFIED',
              panVerification: { status: 'VERIFIED', nameMatchScore: 98 },
              bankVerification: { status: 'VERIFIED', nameMatchScore: 96 },
              screeningResult: { sanctions: { matchStatus: 'CLEAR' } },
              riskAssessment: { riskCategory: 'LOW_RISK', riskScore: 18 }
            });
          }
        }
      }
    }
  }, []);

  const handleNext = () => {
    setError(null);
    setStep(prev => Math.min(prev + 1, 5));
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
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'BORROWER',
          'x-user-id': '101',
        },
        body: JSON.stringify({
          participantId: 101,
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
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Onboarding submission failed.');
      }

      setResult(data.result);
      setStep(5);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-5 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              Model A Borrower Onboarding
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono text-slate-400 bg-slate-800 border border-slate-700">
              Sandbox Testbed
            </span>
          </div>
          <h2 className="text-xl font-bold text-white mt-1">Customer Identification & KYC Verification</h2>
          <p className="text-xs text-slate-400">
            Compliant with RBI KYC Directions 2025 & DPDP Act 2023 purpose-specific consent rules
          </p>
        </div>
        <div className="text-right">
          <span className="text-xs font-mono text-slate-400">Step {step} of 5</span>
          <div className="w-24 h-1.5 bg-slate-800 rounded-full mt-1 overflow-hidden">
            <div 
              className="h-full bg-blue-500 transition-all duration-300"
              style={{ width: `${(step / 5) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-3 text-red-400 text-xs">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Verification Alert:</strong> {error}
          </div>
        </div>
      )}

      {/* Step 1: Personal Profile */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <User className="w-4 h-4 text-blue-400" /> Personal Coordinates & Demographics
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">First Legal Name</label>
              <input
                type="text"
                value={formData.firstName}
                onChange={e => setFormData({ ...formData, firstName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Last Legal Name</label>
              <input
                type="text"
                value={formData.lastName}
                onChange={e => setFormData({ ...formData, lastName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Date of Birth</label>
              <input
                type="date"
                value={formData.dateOfBirth}
                onChange={e => setFormData({ ...formData, dateOfBirth: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Employment / Occupation</label>
              <select
                value={formData.occupationType}
                onChange={e => setFormData({ ...formData, occupationType: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="SALARIED">Salaried Employee</option>
                <option value="SELF_EMPLOYED_PROFESSIONAL">Self-Employed Professional (Doctor, CA, Lawyer)</option>
                <option value="BUSINESS_OWNER">Business Owner / Trader</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Annual Income (INR)</label>
              <input
                type="number"
                value={formData.annualIncome}
                onChange={e => setFormData({ ...formData, annualIncome: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Source of Funds</label>
              <select
                value={formData.sourceOfFunds}
                onChange={e => setFormData({ ...formData, sourceOfFunds: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="SALARY">Employment Salary</option>
                <option value="BUSINESS_PROFITS">Business Revenue</option>
                <option value="INVESTMENT_RETURNS">Investment Income</option>
              </select>
            </div>
          </div>
          <div className="pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.isPep}
                onChange={e => setFormData({ ...formData, isPep: e.target.checked })}
                className="rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <span>I am a Politically Exposed Person (PEP) or immediate family member of a senior public official.</span>
            </label>
          </div>
        </div>
      )}

      {/* Step 2: Address */}
      {step === 2 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" /> Current Residential Address (OVD Corroboration)
          </h3>
          <div>
            <label className="text-xs font-medium text-slate-400 block mb-1">Address Line 1</label>
            <input
              type="text"
              value={formData.addressLine1}
              onChange={e => setFormData({ ...formData, addressLine1: e.target.value })}
              className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">City</label>
              <input
                type="text"
                value={formData.city}
                onChange={e => setFormData({ ...formData, city: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">State</label>
              <input
                type="text"
                value={formData.state}
                onChange={e => setFormData({ ...formData, state: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Pincode</label>
              <input
                type="text"
                value={formData.pincode}
                onChange={e => setFormData({ ...formData, pincode: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Identity & Bank */}
      {step === 3 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-400" /> Statutory Identity & Disbursal Bank Account
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Permanent Account Number (PAN)</label>
              <input
                type="text"
                value={formData.pan}
                onChange={e => setFormData({ ...formData, pan: e.target.value.toUpperCase() })}
                pattern="[A-Z]{5}[0-9]{4}[A-Z]{1}"
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">Verified against NSDL issuing database</span>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Aadhaar (Digilocker Offline XML)</label>
              <input
                type="text"
                value="XXXX-XXXX-9012"
                disabled
                className="w-full px-3 py-2 bg-slate-800/50 border border-slate-700 rounded-lg text-sm font-mono text-slate-500 cursor-not-allowed"
              />
              <span className="text-[11px] text-emerald-400 mt-1 block">Zero raw Aadhaar stored (UIDAI Sec 29)</span>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Bank Account Number</label>
              <input
                type="text"
                value={formData.bankAccount}
                onChange={e => setFormData({ ...formData, bankAccount: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Bank IFSC Code</label>
              <input
                type="text"
                value={formData.bankIfsc}
                onChange={e => setFormData({ ...formData, bankIfsc: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* Step 4: DPDP Purpose-Specific Consents */}
      {step === 4 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Lock className="w-4 h-4 text-blue-400" /> Digital Personal Data Protection (DPDP Act 2023) Consents
          </h3>
          <p className="text-xs text-slate-400">
            In accordance with Section 6 of the DPDP Act 2023, consents are purpose-specific, unbundled, and auditable.
          </p>

          <div className="space-y-3 bg-slate-800/50 p-4 rounded-xl border border-slate-700/60 text-xs">
            <label className="flex items-start gap-3 text-slate-300">
              <input
                type="checkbox"
                checked={formData.consents.TERMS}
                onChange={e => setFormData({
                  ...formData,
                  consents: { ...formData.consents, TERMS: e.target.checked }
                })}
                className="mt-0.5 rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <div>
                <strong>Terms of Service & Platform Governance:</strong> I agree to the platform operating rules under Model A manual marketplace.
              </div>
            </label>

            <label className="flex items-start gap-3 text-slate-300">
              <input
                type="checkbox"
                checked={formData.consents.KYC}
                onChange={e => setFormData({
                  ...formData,
                  consents: { ...formData.consents, KYC: e.target.checked }
                })}
                className="mt-0.5 rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <div>
                <strong>Customer Identification Procedure (CIP):</strong> Authorization to verify PAN and Bank Account coordinates against issuing authority databases.
              </div>
            </label>

            <label className="flex items-start gap-3 text-slate-300">
              <input
                type="checkbox"
                checked={formData.consents.BUREAU}
                onChange={e => setFormData({
                  ...formData,
                  consents: { ...formData.consents, BUREAU: e.target.checked }
                })}
                className="mt-0.5 rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <div>
                <strong>Credit Information Inquiry (CICRA 2005):</strong> Explicit consent to pull credit score and repayment history from credit bureaus.
              </div>
            </label>

            <label className="flex items-start gap-3 text-slate-300">
              <input
                type="checkbox"
                checked={formData.consents.LISTING}
                onChange={e => setFormData({
                  ...formData,
                  consents: { ...formData.consents, LISTING: e.target.checked }
                })}
                className="mt-0.5 rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <div>
                <strong>Anonymous Model A Marketplace Listing:</strong> Authorization to list loan request anonymously (preserving PII) for co-lender syndication.
              </div>
            </label>

            <label className="flex items-start gap-3 text-slate-400 pt-2 border-t border-slate-700">
              <input
                type="checkbox"
                checked={formData.consents.MARKETING}
                onChange={e => setFormData({
                  ...formData,
                  consents: { ...formData.consents, MARKETING: e.target.checked }
                })}
                className="mt-0.5 rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <div>
                <em>(Optional) Marketing & Product Updates:</em> Consent to receive non-transactional newsletters and promotional features.
              </div>
            </label>
          </div>
        </div>
      )}

      {/* Step 5: Verification Result / Summary */}
      {step === 5 && (
        <div className="space-y-4 text-center py-4">
          <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto mb-2">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-white">KYC & Onboarding Verification Complete (Sandbox Mode)</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Your identity has been verified against sandbox testbed registries under Model A operating guidelines.
          </p>

          {result && (
            <div className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-4 text-left max-w-lg mx-auto text-xs space-y-2 font-mono">
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Application ID:</span>
                <span className="text-white">APP-{result.applicationId}</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Onboarding Status:</span>
                <span className="text-emerald-400 font-bold">{result.status}</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">PAN Verification:</span>
                <span className="text-emerald-400">{result.panVerification?.status} (Score: {result.panVerification?.nameMatchScore}%)</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Penny-Drop Bank Match:</span>
                <span className="text-emerald-400">{result.bankVerification?.status} (Score: {result.bankVerification?.nameMatchScore}%)</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Sanctions Screening:</span>
                <span className="text-emerald-400">{result.screeningResult?.sanctions?.matchStatus} (Sandbox)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Assessed Risk Category:</span>
                <span className="text-blue-400 font-bold">{result.riskAssessment?.riskCategory} (Score: {result.riskAssessment?.riskScore}/100)</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Footer Navigation Buttons */}
      <div className="flex items-center justify-between border-t border-slate-800 pt-5 mt-6">
        {step > 1 && step < 5 ? (
          <button
            onClick={handleBack}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
        ) : (
          <div />
        )}

        {step < 4 && (
          <button
            onClick={handleNext}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ml-auto"
          >
            Next <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}

        {step === 4 && (
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ml-auto disabled:opacity-50"
          >
            {loading ? 'Verifying Coordinates...' : 'Submit & Complete KYC'}
          </button>
        )}

        {step === 5 && (
          <button
            onClick={() => setStep(1)}
            className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold mx-auto transition"
          >
            Start Fresh Application
          </button>
        )}
      </div>
    </div>
  );
}
