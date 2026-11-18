'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { 
  FileText, ShieldCheck, CheckCircle2, AlertTriangle, ArrowRight, ArrowLeft, 
  Save, Landmark, Info, Calculator, UserCheck, AlertCircle, RefreshCw
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatRupees } from '@/lib/utils';

interface WizardProps {
  onApplicationCompleted?: (applicationId: string) => void;
  onCancel?: () => void;
  initialApplicationId?: string | null;
}

export default function LoanApplicationWizard({ onApplicationCompleted, onCancel, initialApplicationId }: WizardProps) {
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

  // Resume Draft Application if initialApplicationId provided
  useEffect(() => {
    if (initialApplicationId) {
      setApplicationId(initialApplicationId);
      fetch(`/api/v1/borrower/applications/${initialApplicationId}`, {
        credentials: 'same-origin',
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.application) {
            const app = data.application;
            if (app.requestedAmountPaise) setRequestedAmount(Number(app.requestedAmountPaise) / 100);
            if (app.requestedTenureMonths) setTenureMonths(Number(app.requestedTenureMonths));
            if (app.loanPurpose || app.purpose) setPurpose(app.loanPurpose || app.purpose);
            if (app.monthlyIncomePaise) setMonthlyIncome(Number(app.monthlyIncomePaise) / 100);
            if (app.declaredObligationsPaise) setExistingEmis(Number(app.declaredObligationsPaise) / 100);
            if (app.employmentType) setEmploymentType(app.employmentType);
            if (app.employerName) setEmployerName(app.employerName);
            if (app.cityTier) setCityTier(app.cityTier);
            if (app.pan) setPan(app.pan);
            if (app.aadhaarLast4) setAadhaarLast4(app.aadhaarLast4);
            if (app.bankAccount) setBankAccount(app.bankAccount);
            if (app.bankIfsc) setBankIfsc(app.bankIfsc);
            setSuccessMsg(`Resumed saved draft application (Ref: ${initialApplicationId})`);
            setStep(2);
          }
        })
        .catch(() => {});
    }
  }, [initialApplicationId]);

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
      emi: Math.round(emi),
      totalRepayment: Math.round(totalRepayment),
      totalInterest: Math.round(totalInterest),
      processingFee,
      netDisbursal,
      apr,
      estimatedNewFoir
    };
  }, [requestedAmount, tenureMonths, monthlyIncome, existingEmis]);

  const handleSaveDraft = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/borrower/applications', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestedAmountPaise: requestedAmount * 100,
          requestedTenureMonths: tenureMonths,
          purpose,
          monthlyIncomePaise: monthlyIncome * 100,
          declaredObligationsPaise: existingEmis * 100,
          employmentType,
          employerName,
          pincode: '400001',
          cityTier,
          pan,
          aadhaarLast4,
          bankAccount,
          bankIfsc
        }),
      });
      const data = await res.json();
      if (data.success) {
        setApplicationId(data.application.id);
        setSuccessMsg(`Draft saved! Application Ref: ${data.application.id}`);
      } else {
        setErrorMsg(data.error || 'Failed to save application');
      }
    } catch {
      setErrorMsg('Failed to connect to application server');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitApplication = async () => {
    if (!capConsent || !bureauConsent || !p2pRiskConsent) {
      setErrorMsg('Please review and check all statutory declarations before submitting.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      let targetAppId = applicationId;
      if (!targetAppId) {
        const createRes = await fetch('/api/v1/borrower/applications', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestedAmountPaise: requestedAmount * 100,
            requestedTenureMonths: tenureMonths,
            purpose,
            monthlyIncomePaise: monthlyIncome * 100,
            declaredObligationsPaise: existingEmis * 100,
            employmentType,
            employerName,
            pincode: '400001',
            cityTier,
            pan,
            aadhaarLast4,
            bankAccount,
            bankIfsc
          }),
        });
        const createData = await createRes.json();
        if (!createData.success) {
          setErrorMsg(createData.error || 'Failed to create application');
          setIsSubmitting(false);
          return;
        }
        targetAppId = createData.application.id;
        setApplicationId(targetAppId);
      }

      const submitRes = await fetch(`/api/v1/borrower/applications/${targetAppId}/submit`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consentAccepted: true,
        }),
      });
      const submitData = await submitRes.json();
      if (submitData.success) {
        setSubmissionResult(submitData);
        if (onApplicationCompleted && targetAppId) {
          onApplicationCompleted(targetAppId);
        }
      } else {
        setErrorMsg(submitData.error || 'Failed to submit application');
      }
    } catch {
      setErrorMsg('Failed to submit application to credit engine');
    } finally {
      setIsSubmitting(false);
    }
  };

  const steps = [
    { num: 1, title: 'Loan Requirement', desc: 'Amount & Tenure' },
    { num: 2, title: 'Financial Profile', desc: 'Income & FOIR' },
    { num: 3, title: 'Identity & Banking', desc: 'e-KYC & Penny-Drop' },
    { num: 4, title: 'Key Fact Statement', desc: 'Underwriting Review' },
  ];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title="Loan Application & Key Fact Statement (KFS)"
        description="Transparent loan application with real-time underwriting scorecard evaluation under RBI Master Direction 2025."
        badge={
          <Badge variant="brand" size="sm">
            Model A Lending
          </Badge>
        }
        actions={
          onCancel && (
            <Button variant="outline" size="sm" onClick={onCancel}>
              Exit Application
            </Button>
          )
        }
      />

      {/* Progress Stepper Bar */}
      <nav aria-label="Progress" className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <ol className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {steps.map((s) => {
            const isActive = step === s.num;
            const isDone = step > s.num;
            return (
              <li
                key={s.num}
                aria-current={isActive ? 'step' : undefined}
                className={`flex items-center gap-2.5 p-2 rounded-lg transition-colors ${
                  isActive
                    ? 'bg-slate-100 dark:bg-slate-800 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                    isDone
                      ? 'bg-emerald-600 text-white'
                      : isActive
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isDone ? '✓' : s.num}
                </div>
                <div className="truncate">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{s.title}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{s.desc}</div>
                </div>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Alerts */}
      {errorMsg && (
        <div role="alert" className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Wizard Form Body */}
      <Card>
        <CardContent className="p-6">
          {step === 1 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Step 1: Loan Requirement</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Specify principal requirement and preferred repayment horizon.</p>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="req-amount" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Loan Principal
                    </label>
                    <MoneyDisplay rupees={requestedAmount} size="lg" />
                  </div>

                  <input
                    id="req-amount"
                    type="range"
                    min="5000"
                    max="1000000"
                    step="5000"
                    value={requestedAmount}
                    onChange={(e) => setRequestedAmount(Number(e.target.value))}
                    className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-slate-900 dark:accent-white"
                  />
                  <div className="flex justify-between text-[11px] font-mono text-slate-400">
                    <span>Min: ₹5,000</span>
                    <span>₹2,50,000</span>
                    <span>₹5,00,000</span>
                    <span>Max: ₹10,00,000 (RBI Para 27 Cap)</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Tenure (Months)
                  </label>
                  <div className="grid grid-cols-4 gap-2.5">
                    {[3, 6, 12, 24, 36].slice(0, 4).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setTenureMonths(m)}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                          tenureMonths === m
                            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {m} Months
                      </button>
                    ))}
                  </div>
                </div>

                <Select
                  label="Loan Purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  helperText="Required under RBI Digital Lending Directions"
                >
                  <option>Medical Emergency</option>
                  <option>Working Capital / Business Expansion</option>
                  <option>Debt Consolidation</option>
                  <option>Higher Education Fees</option>
                  <option>Home Renovation</option>
                </Select>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Step 2: Financial & Employment Profile</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Used by automated underwriting to evaluate Debt-to-Income (DTI) and FOIR.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Employment Classification"
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value)}
                >
                  <option value="SALARIED">Salaried (Corporate / Govt)</option>
                  <option value="SELF_EMPLOYED_PROFESSIONAL">Self-Employed Professional (Doctor, CA, Lawyer)</option>
                  <option value="SELF_EMPLOYED_BUSINESS">Small Business Owner / Proprietorship</option>
                </Select>

                <Input
                  label="Employer / Business Name"
                  value={employerName}
                  onChange={(e) => setEmployerName(e.target.value)}
                  required
                />

                <Input
                  label="Net Monthly In-Hand Income (₹)"
                  type="number"
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(Number(e.target.value))}
                  helperText="Verified against bank account statements"
                  required
                />

                <Input
                  label="Existing Monthly EMI Obligations (₹)"
                  type="number"
                  value={existingEmis}
                  onChange={(e) => setExistingEmis(Number(e.target.value))}
                  helperText="Declared active loans across all lenders"
                  required
                />
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-500 block">Projected FOIR (Fixed Obligation to Income Ratio):</span>
                  <strong className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">{pricing.estimatedNewFoir}%</strong>
                </div>
                <Badge variant={pricing.estimatedNewFoir <= 55 ? 'success' : 'warning'} size="sm">
                  {pricing.estimatedNewFoir <= 55 ? 'Within Underwriting Limit (<=55%)' : 'Elevated FOIR (>55%)'}
                </Badge>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Step 3: Identity & Banking Disclosures</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Bank account for Escrow 1 disbursement and eNACH mandate.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Permanent Account Number (PAN)"
                  value={pan}
                  onChange={(e) => setPan(e.target.value.toUpperCase())}
                  required
                />

                <Input
                  label="Aadhaar Last 4 Digits"
                  value={aadhaarLast4}
                  onChange={(e) => setAadhaarLast4(e.target.value)}
                  maxLength={4}
                  required
                />

                <Input
                  label="Bank Account Number"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  required
                />

                <Input
                  label="Bank IFSC Code"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  required
                />
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={capConsent}
                    onChange={(e) => setCapConsent(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="text-slate-700 dark:text-slate-300">
                    I certify that my aggregate borrowing across all P2P platforms does not exceed ₹10,00,000 (RBI Paragraph 27 & 30).
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bureauConsent}
                    onChange={(e) => setBureauConsent(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="text-slate-700 dark:text-slate-300">
                    I consent to credit bureau pull (CIBIL / Experian) under CICRA Act, 2005.
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={p2pRiskConsent}
                    onChange={(e) => setP2pRiskConsent(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="text-slate-700 dark:text-slate-300">
                    I understand that loans are funded by individual lenders under Model A with bilateral loan contracts.
                  </span>
                </label>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Step 4: Statutory Key Fact Statement (KFS)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Formal transparent pricing breakdown pursuant to RBI Digital Lending Directions.</p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    <tr>
                      <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Loan Principal</td>
                      <td className="p-3 font-mono font-semibold text-slate-900 dark:text-slate-100 text-right">₹{formatRupees(requestedAmount, false)}</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Tenure</td>
                      <td className="p-3 font-semibold text-slate-900 dark:text-slate-100 text-right">{tenureMonths} Months</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Annual Interest Rate (APR Benchmark)</td>
                      <td className="p-3 font-semibold text-slate-900 dark:text-slate-100 text-right">{pricing.annualRate}% p.a. Reducing</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Monthly Equated Installment (EMI)</td>
                      <td className="p-3 font-mono font-bold text-slate-900 dark:text-slate-100 text-right">₹{formatRupees(pricing.emi, false)}</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Processing Fee (2% + 18% GST)</td>
                      <td className="p-3 font-mono text-slate-500 text-right">₹{formatRupees(pricing.processingFee, false)}</td>
                    </tr>
                    <tr className="bg-slate-50 dark:bg-[#0B0F19]/60">
                      <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">Net Disbursal to Bank Account</td>
                      <td className="p-3 font-mono font-bold text-emerald-600 dark:text-emerald-400 text-right">₹{formatRupees(pricing.netDisbursal, false)}</td>
                    </tr>
                    <tr className="bg-slate-50 dark:bg-[#0B0F19]/60">
                      <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">Total Repayable (Principal + Interest)</td>
                      <td className="p-3 font-mono font-bold text-slate-900 dark:text-slate-100 text-right">₹{formatRupees(pricing.totalRepayment, false)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {submissionResult && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">Underwriting Appraisal Result:</span>
                    <Badge variant={submissionResult.evaluation?.overallDecision === 'APPROVE' ? 'success' : 'warning'} size="sm" dot>
                      {submissionResult.evaluation?.overallDecision || 'EVALUATED'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Application ID: <strong className="font-mono">{submissionResult.application?.id}</strong> • Credit Score: <strong className="font-mono">{submissionResult.evaluation?.creditScore}</strong>
                  </p>
                </div>
              )}
            </div>
          )}
        </CardContent>

        <CardFooter>
          {step > 1 ? (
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

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              isLoading={isSaving}
              onClick={handleSaveDraft}
              leftIcon={<Save className="w-3.5 h-3.5" />}
            >
              Save Draft
            </Button>

            {step < 4 ? (
              <Button
                variant="primary"
                size="sm"
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                onClick={() => setStep(step + 1)}
              >
                Next Step
              </Button>
            ) : (
              <Button
                variant="brand"
                size="sm"
                isLoading={isSubmitting}
                rightIcon={<ShieldCheck className="w-4 h-4" />}
                onClick={handleSubmitApplication}
              >
                Submit for Underwriting
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
