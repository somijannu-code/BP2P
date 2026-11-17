'use client';

import React, { useState, useMemo } from 'react';
import { 
  FileText, ShieldCheck, CheckCircle2, AlertTriangle, ArrowRight, ArrowLeft, 
  Save, Landmark, Info, Calculator, UserCheck, AlertCircle, RefreshCw
} from 'lucide-react';

interface WizardProps {
  onApplicationCompleted?: (applicationId: string) => void;
  onCancel?: () => void;
}

export default function LoanApplicationWizard({ onApplicationCompleted, onCancel }: WizardProps) {
  // Step 1: Loan Requirement
  const [requestedAmount, setRequestedAmount] = useState<number>(30000);
  const [tenureMonths, setTenureMonths] = useState<number>(12);
  const [purpose, setPurpose] = useState<string>('Medical Emergency');

  // Step 2: Financial & Employment Profile
  const [employmentType, setEmploymentType] = useState<string>('SALARIED');
  const [employerName, setEmployerName] = useState<string>('Tata Consultancy Services Ltd');
  const [monthlyIncome, setMonthlyIncome] = useState<number>(45000);
  const [existingEmis, setExistingEmis] = useState<number>(8000);
  const [cityTier, setCityTier] = useState<string>('TIER_1');

  // Step 3: Identity & Regulatory Disclosures
  const [pan, setPan] = useState<string>('ABCDE1234F');
  const [aadhaarLast4, setAadhaarLast4] = useState<string>('9012');
  const [bankAccount, setBankAccount] = useState<string>('987654321098');
  const [bankIfsc, setBankIfsc] = useState<string>('ICIC0000011');
  const [capConsent, setCapConsent] = useState<boolean>(false);
  const [bureauConsent, setBureauConsent] = useState<boolean>(false);
  const [p2pRiskConsent, setP2pRiskConsent] = useState<boolean>(false);

  // Wizard Navigation
  const [step, setStep] = useState<number>(1);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submissionResult, setSubmissionResult] = useState<any | null>(null);

  // Real-time Pricing & KFS Calculations (Standard reducing balance)
  const pricing = useMemo(() => {
    const annualRate = 14.0; // Benchmark rate
    const r = annualRate / 12 / 100;
    const emi = (requestedAmount * r * Math.pow(1 + r, tenureMonths)) / (Math.pow(1 + r, tenureMonths) - 1);
    const totalRepayment = emi * tenureMonths;
    const totalInterest = totalRepayment - requestedAmount;
    const processingFee = Math.round(requestedAmount * 0.02 * 1.18); // 2% + 18% GST
    const netDisbursal = requestedAmount - processingFee;
    const totalBorrowingCost = totalInterest + processingFee;
    const apr = Number(((totalBorrowingCost / requestedAmount) * (12 / tenureMonths) * 100).toFixed(2));
    
    // FOIR estimation
    const estimatedNewFoir = monthlyIncome > 0 
      ? Number((((existingEmis + emi) / monthlyIncome) * 100).toFixed(1))
      : 0;

    return {
      annualRate,
      monthlyEmi: Math.round(emi),
      totalRepayment: Math.round(totalRepayment),
      totalInterest: Math.round(totalInterest),
      processingFee,
      netDisbursal,
      apr,
      estimatedNewFoir,
    };
  }, [requestedAmount, tenureMonths, monthlyIncome, existingEmis]);

  // Save Draft Handler
  const handleSaveDraft = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/borrower/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          borrowerId: '1',
          requestedAmountPaise: requestedAmount * 100,
          tenureMonths,
          purpose,
          employmentType,
          employerName,
          monthlyIncomePaise: monthlyIncome * 100,
          existingEmisPaise: existingEmis * 100,
          cityTier,
          pan,
          aadhaarLast4,
          bankAccount,
          bankIfsc,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save draft application');
      }

      setApplicationId(data.application.id);
      setSuccessMsg(`Draft application saved successfully (ID: APP-${data.application.id})`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  // Submit for Underwriting Handler
  const handleSubmitApplication = async () => {
    if (!capConsent || !bureauConsent || !p2pRiskConsent) {
      setErrorMsg('Please review and check all statutory RBI declarations before submitting.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      // 1. Ensure draft is saved
      let currentAppId = applicationId;
      if (!currentAppId) {
        const draftRes = await fetch('/api/v1/borrower/applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            borrowerId: '1',
            requestedAmountPaise: requestedAmount * 100,
            tenureMonths,
            purpose,
            employmentType,
            employerName,
            monthlyIncomePaise: monthlyIncome * 100,
            existingEmisPaise: existingEmis * 100,
            cityTier,
            pan,
            aadhaarLast4,
            bankAccount,
            bankIfsc,
          }),
        });
        const draftData = await draftRes.json();
        if (!draftRes.ok || !draftData.success) {
          throw new Error(draftData.error || 'Failed to initialize application record');
        }
        currentAppId = draftData.application.id;
        setApplicationId(currentAppId);
      }

      // 2. Submit application for instant server-side underwriting evaluation
      const submitRes = await fetch(`/api/v1/borrower/applications/${currentAppId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const submitData = await submitRes.json();
      if (!submitRes.ok || !submitData.success) {
        throw new Error(submitData.error || 'Submission failed');
      }

      setSubmissionResult(submitData);
      if (onApplicationCompleted && currentAppId) {
        onApplicationCompleted(currentAppId);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // If application has been submitted, show decision result card
  if (submissionResult) {
    const isApproved = submissionResult.evaluation?.recommendation === 'APPROVE' || submissionResult.newStatus === 'APPROVED';
    const isManual = submissionResult.evaluation?.recommendation === 'MANUAL_REVIEW' || submissionResult.newStatus === 'IN_UNDERWRITING';
    const isRejected = submissionResult.evaluation?.recommendation === 'REJECT' || submissionResult.newStatus === 'REJECTED';

    return (
      <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-xl max-w-3xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          {isApproved ? (
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-10 h-10" />
            </div>
          ) : isManual ? (
            <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center">
              <RefreshCw className="w-10 h-10 animate-spin" />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
              <AlertTriangle className="w-10 h-10" />
            </div>
          )}

          <h2 className="text-2xl font-black text-slate-900 dark:text-white">
            {isApproved ? 'Loan Application Approved' : isManual ? 'Application in Manual Review' : 'Loan Application Rejected'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Application ID: <strong className="text-slate-800 dark:text-slate-200">APP-{applicationId}</strong> • Timestamp: {new Date().toLocaleString('en-IN')}
          </p>
        </div>

        {/* Scorecard Summary */}
        <div className="bg-slate-50 dark:bg-navy-950/60 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase">Underwriting Score</span>
            <p className="text-xl font-black text-brand-600 dark:text-brand-400">{submissionResult.evaluation?.score || 720} / 1000</p>
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase">Assigned Risk Grade</span>
            <p className="text-xl font-black text-slate-900 dark:text-white">Grade {submissionResult.evaluation?.riskGrade || 'B'}</p>
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase">Approved Principal</span>
            <p className="text-xl font-black text-emerald-600 dark:text-emerald-400">₹{requestedAmount.toLocaleString('en-IN')}</p>
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase">Monthly EMI</span>
            <p className="text-xl font-black text-slate-900 dark:text-white">₹{pricing.monthlyEmi.toLocaleString('en-IN')}</p>
          </div>
        </div>

        {/* Informative Body */}
        {isApproved && (
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 p-4 rounded-2xl text-xs space-y-2 text-emerald-900 dark:text-emerald-300">
            <div className="flex items-center gap-2 font-bold">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Eligible for Operations Marketplace Listing
            </div>
            <p className="text-[11px] leading-relaxed">
              Your application has met all automated institutional underwriting criteria. It has been registered in the platform core ledger with loan status <strong className="font-mono">APPROVED_FOR_LISTING</strong>. Operations personnel will verify listing anonymization (BL-XXXX) and publish the opportunity to verified peer lenders.
            </p>
          </div>
        )}

        {isManual && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-4 rounded-2xl text-xs space-y-2 text-amber-900 dark:text-amber-300">
            <div className="flex items-center gap-2 font-bold">
              <Info className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              Assigned to Credit Operations Committee
            </div>
            <p className="text-[11px] leading-relaxed">
              Your application score falls within the operational maker-checker band. A manual review task has been generated for platform credit analysts. You will be notified once operations completes verification.
            </p>
          </div>
        )}

        {isRejected && (
          <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 p-4 rounded-2xl text-xs space-y-2 text-rose-900 dark:text-rose-300">
            <div className="flex items-center gap-2 font-bold">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              Adverse Action Reasons (Explainable Underwriting)
            </div>
            <ul className="list-disc pl-5 space-y-1 text-[11px]">
              {(submissionResult.evaluation?.adverseReasons || ['KO-LEV-001: Leverage or FOIR exceeds maximum permissible risk threshold']).map((r: string, i: number) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <p className="text-[11px] text-rose-700 dark:text-rose-400 pt-1">
              Statutory Cooling-Off: Under RBI fair practices guidelines, you may reapply after 90 days.
            </p>
          </div>
        )}

        <div className="pt-4 flex justify-center">
          <button
            onClick={() => {
              setSubmissionResult(null);
              setStep(1);
              if (onCancel) onCancel();
            }}
            className="px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 transition-all shadow-md"
          >
            Return to Borrower Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-w-4xl mx-auto">
      {/* Wizard Header & Stepper */}
      <div className="border-b border-slate-200 dark:border-slate-800 p-6 bg-slate-50/50 dark:bg-navy-950/40">
        <div className="flex items-center justify-between mb-4">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-brand-600 dark:text-brand-400">
              Institutional Origination • Model A (Sandbox Testbed)
            </span>
            <h2 className="text-xl font-black text-slate-900 dark:text-white">Borrower Loan Application (Sandbox)</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSaveDraft}
              disabled={isSaving}
              className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-all"
            >
              <Save className="w-3.5 h-3.5" />
              {isSaving ? 'Saving...' : 'Save Draft'}
            </button>
            {onCancel && (
              <button
                onClick={onCancel}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 font-semibold"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-4 gap-2">
          {[
            { num: 1, label: 'Loan Requirement' },
            { num: 2, label: 'Financial Profile' },
            { num: 3, label: 'KYC & Compliance' },
            { num: 4, label: 'KFS & Submit' },
          ].map((s) => (
            <div
              key={s.num}
              onClick={() => s.num < step && setStep(s.num)}
              className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                step === s.num
                  ? 'bg-brand-500/10 border-brand-500 text-brand-600 dark:text-brand-400'
                  : step > s.num
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                  : 'bg-white dark:bg-navy-900 border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black ${
                  step === s.num
                    ? 'bg-brand-500 text-white'
                    : step > s.num
                    ? 'bg-emerald-500 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}>
                  {step > s.num ? '✓' : s.num}
                </span>
                <span className="text-xs font-bold truncate">{s.label}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Notifications */}
      {errorMsg && (
        <div className="mx-6 mt-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2 font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="mx-6 mt-4 p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      {/* Step Content */}
      <div className="p-6">
        {/* STEP 1: LOAN REQUIREMENT */}
        {step === 1 && (
          <div className="space-y-6">
            <div className="flex items-center gap-2 p-3 rounded-2xl bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 text-brand-800 dark:text-brand-300 text-xs">
              <Info className="w-4 h-4 shrink-0 text-brand-600 dark:text-brand-400" />
              <span>
                <strong>RBI Master Directions Limit:</strong> Under statutory NBFC-P2P norms, a borrower can borrow a maximum aggregate of ₹10,00,000 (₹10 Lakh) across all P2P platforms at any given point in time (co-funded by individual peer lenders contributing up to ₹50,000 each).
              </span>
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase">
                  Requested Principal Amount (₹)
                </label>
                <span className="text-lg font-black text-brand-600 dark:text-brand-400">
                  ₹{requestedAmount.toLocaleString('en-IN')}
                </span>
              </div>
              <input
                type="range"
                min="5000"
                max="1000000"
                step="5000"
                value={requestedAmount}
                onChange={(e) => setRequestedAmount(Number(e.target.value))}
                className="w-full accent-brand-500 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-slate-400 font-semibold mt-1">
                <span>Min: ₹5,000</span>
                <span>Max: ₹10,00,000 (Statutory Cap)</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                Repayment Tenure (Months)
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[3, 6, 9, 12, 18, 24, 36].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTenureMonths(m)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      tenureMonths === m
                        ? 'bg-brand-500 text-white border-brand-500 shadow-sm'
                        : 'bg-white dark:bg-navy-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                    }`}
                  >
                    {m} Months
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                Loan Purpose
              </label>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="Medical Emergency">Medical Emergency & Healthcare</option>
                <option value="Working Capital / Micro-business">Working Capital & Micro-business Expansion</option>
                <option value="Debt Consolidation">Debt Consolidation & Credit Refinancing</option>
                <option value="Education & Skill Courses">Education & Professional Certification</option>
                <option value="Household Renovation">Home Improvement & Solar Setup</option>
                <option value="Vehicle Purchase / Repair">Two-Wheeler / Electric Vehicle Purchase</option>
              </select>
            </div>

            {/* Live Pricing Summary Box */}
            <div className="bg-slate-50 dark:bg-navy-950/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">Est. Monthly EMI</span>
                <p className="text-base font-black text-slate-900 dark:text-white">₹{pricing.monthlyEmi.toLocaleString('en-IN')}</p>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">Benchmark APR</span>
                <p className="text-base font-black text-brand-600 dark:text-brand-400">{pricing.apr}%</p>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">Total Interest</span>
                <p className="text-base font-black text-slate-700 dark:text-slate-300">₹{pricing.totalInterest.toLocaleString('en-IN')}</p>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">Net Disbursal</span>
                <p className="text-base font-black text-emerald-600 dark:text-emerald-400">₹{pricing.netDisbursal.toLocaleString('en-IN')}</p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: FINANCIAL & EMPLOYMENT PROFILE */}
        {step === 2 && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Employment Status
                </label>
                <select
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="SALARIED">Salaried (Full-time Employee)</option>
                  <option value="SELF_EMPLOYED">Self-Employed / Business Owner</option>
                  <option value="PROFESSIONAL">Independent Professional (Doctor, CA, Consultant)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Employer / Business Entity Name
                </label>
                <input
                  type="text"
                  value={employerName}
                  onChange={(e) => setEmployerName(e.target.value)}
                  placeholder="e.g. Infosys, Reliance, Self-Store"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Monthly Net In-Hand Income (₹)
                </label>
                <input
                  type="number"
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(Number(e.target.value))}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Existing Monthly EMIs / Obligations (₹)
                </label>
                <input
                  type="number"
                  value={existingEmis}
                  onChange={(e) => setExistingEmis(Number(e.target.value))}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Location Tier
                </label>
                <select
                  value={cityTier}
                  onChange={(e) => setCityTier(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="TIER_1">Tier 1 (Mumbai, Delhi-NCR, Bengaluru, Hyderabad, Chennai, Pune)</option>
                  <option value="TIER_2">Tier 2 (Jaipur, Lucknow, Ahmedabad, Chandigarh, Kochi)</option>
                  <option value="TIER_3">Tier 3 & Rural</option>
                </select>
              </div>

              {/* FOIR Gauge */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-navy-950/60 border border-slate-200 dark:border-slate-800 flex flex-col justify-center">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[11px] font-bold text-slate-500 uppercase">Estimated Post-Loan FOIR</span>
                  <span className={`text-sm font-black ${
                    pricing.estimatedNewFoir > 55 ? 'text-rose-500' : pricing.estimatedNewFoir > 45 ? 'text-amber-500' : 'text-emerald-500'
                  }`}>
                    {pricing.estimatedNewFoir}%
                  </span>
                </div>
                <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${
                      pricing.estimatedNewFoir > 55 ? 'bg-rose-500' : pricing.estimatedNewFoir > 45 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(pricing.estimatedNewFoir, 100)}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-400 mt-1">
                  Institutional Rule: FOIR &gt; 55% triggers adverse knock-out (KO-LEV-001).
                </span>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: KYC & COMPLIANCE */}
        {step === 3 && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Permanent Account Number (PAN)
                </label>
                <input
                  type="text"
                  value={pan}
                  onChange={(e) => setPan(e.target.value.toUpperCase())}
                  maxLength={10}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold tracking-wider font-mono text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Aadhaar (Last 4 Digits / Virtual ID)
                </label>
                <input
                  type="text"
                  value={aadhaarLast4}
                  onChange={(e) => setAadhaarLast4(e.target.value)}
                  maxLength={4}
                  placeholder="XXXX"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold tracking-wider font-mono text-slate-900 dark:text-white"
                />
                <span className="text-[10px] text-slate-400">UIDAI Sec 29: Raw 12-digit Aadhaar numbers are never collected or stored.</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Bank Account Number
                </label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold tracking-wider font-mono text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                  Bank IFSC Code
                </label>
                <input
                  type="text"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-xs font-bold tracking-wider font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Mandatory Regulatory Declarations */}
            <div className="space-y-3 pt-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white uppercase block">
                Statutory RBI & P2P Declarations
              </span>

              <label className="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={capConsent}
                  onChange={(e) => setCapConsent(e.target.checked)}
                  className="mt-0.5 rounded text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  <strong>Cap Compliance (KO-REG-001):</strong> I solemnly affirm that my total aggregate outstanding borrowings across all RBI-registered Peer-to-Peer lending platforms in India does not exceed ₹10,00,000.
                </span>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bureauConsent}
                  onChange={(e) => setBureauConsent(e.target.checked)}
                  className="mt-0.5 rounded text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  <strong>Credit Bureau Inquiry Authorization:</strong> I explicitly authorize LenDenClub and its institutional partners to pull my full credit history from TransUnion CIBIL / Experian / CRIF High Mark for underwriting.
                </span>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={p2pRiskConsent}
                  onChange={(e) => setP2pRiskConsent(e.target.checked)}
                  className="mt-0.5 rounded text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  <strong>P2P Direct Borrowing:</strong> I understand that this loan is funded directly by individual peer lenders via an ICICI Trustee-monitored escrow account, and failure to pay EMIs will result in bureau reporting of delinquency.
                </span>
              </label>
            </div>
          </div>
        )}

        {/* STEP 4: KFS & FINAL SUBMIT */}
        {step === 4 && (
          <div className="space-y-6">
            {/* Key Fact Statement (KFS) Table */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
              <div className="bg-slate-900 text-white p-3 flex justify-between items-center text-xs">
                <span className="font-bold uppercase tracking-wider">Statutory Key Fact Statement (KFS)</span>
                <span className="text-[10px] text-slate-300">RBI/2023-24/P2P-KFS-Standard</span>
              </div>
              <table className="w-full text-xs text-left">
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  <tr className="bg-slate-50 dark:bg-navy-950/40">
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Loan Principal</td>
                    <td className="p-3 font-bold text-slate-900 dark:text-white text-right">₹{requestedAmount.toLocaleString('en-IN')}</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Tenure</td>
                    <td className="p-3 font-bold text-slate-900 dark:text-white text-right">{tenureMonths} Months</td>
                  </tr>
                  <tr className="bg-slate-50 dark:bg-navy-950/40">
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Interest Rate (Reducing Balance)</td>
                    <td className="p-3 font-bold text-slate-900 dark:text-white text-right">{pricing.annualRate}% p.a.</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Monthly Equated Installment (EMI)</td>
                    <td className="p-3 font-bold text-brand-600 dark:text-brand-400 text-right">₹{pricing.monthlyEmi.toLocaleString('en-IN')}</td>
                  </tr>
                  <tr className="bg-slate-50 dark:bg-navy-950/40">
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Upfront Platform Processing Fee (incl. 18% GST)</td>
                    <td className="p-3 font-bold text-slate-900 dark:text-white text-right">₹{pricing.processingFee.toLocaleString('en-IN')}</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Annual Percentage Rate (APR)</td>
                    <td className="p-3 font-black text-slate-900 dark:text-white text-right">{pricing.apr}%</td>
                  </tr>
                  <tr className="bg-slate-50 dark:bg-navy-950/40">
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Total Interest Payable</td>
                    <td className="p-3 font-bold text-slate-900 dark:text-white text-right">₹{pricing.totalInterest.toLocaleString('en-IN')}</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Total Amount to be Repaid</td>
                    <td className="p-3 font-bold text-slate-900 dark:text-white text-right">₹{pricing.totalRepayment.toLocaleString('en-IN')}</td>
                  </tr>
                  <tr className="bg-emerald-50 dark:bg-emerald-950/30">
                    <td className="p-3 font-bold text-emerald-800 dark:text-emerald-300">Net Disbursal to Bank Account</td>
                    <td className="p-3 font-black text-emerald-700 dark:text-emerald-400 text-right">₹{pricing.netDisbursal.toLocaleString('en-IN')}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-4 rounded-2xl text-xs space-y-1 text-amber-900 dark:text-amber-300">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                Underwriting & Marketplace Notice
              </div>
              <p className="text-[11px] leading-relaxed">
                Clicking &quot;Submit Application for Underwriting&quot; will immediately execute our 1,000-point institutional credit scorecard. If approved, an anonymized listing (BL-XXXX) will be created for operations verification and lender discovery.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Wizard Footer Controls */}
      <div className="border-t border-slate-200 dark:border-slate-800 p-6 bg-slate-50/50 dark:bg-navy-950/40 flex items-center justify-between">
        {step > 1 ? (
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Previous
          </button>
        ) : (
          <div />
        )}

        {step < 4 ? (
          <button
            type="button"
            onClick={() => {
              if (step === 1 && requestedAmount > 1000000) {
                setErrorMsg('Loan amount cannot exceed ₹10,00,000 statutory cap.');
                return;
              }
              setErrorMsg(null);
              setStep(step + 1);
            }}
            className="px-6 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold flex items-center gap-2 transition-all shadow-md shadow-brand-500/20"
          >
            Next Step
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmitApplication}
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 transition-all shadow-md shadow-emerald-600/20"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Evaluating Underwriting Rules...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                Submit Application for Underwriting
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
