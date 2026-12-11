'use client';

// =============================================================================
// Bankscart Borrower Portal - 7-Step Institutional Loan Application Wizard
// Phase 19: Complete Borrower Portal Modernization
// Model A: Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { BORROWER_DECLARATIONS, BORROWER_DECLARATIONS_VERSION } from '@/lib/loan-request/declarations';
import {
  BorrowerPageHeader,
  LoanApplicationStepper,
  FormSection,
  DocumentUploadField,
  StepItem,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  DollarSign,
  Calendar,
  User,
  Briefcase,
  CreditCard,
  FileText,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Save,
  HelpCircle,
  AlertTriangle,
  Lock,
  Percent,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const WIZARD_STEPS: StepItem[] = [
  { number: 1, title: 'Loan Requirement' },
  { number: 2, title: 'Personal & KYC' },
  { number: 3, title: 'Employment' },
  { number: 4, title: 'Obligations' },
  { number: 5, title: 'Documents' },
  { number: 6, title: 'Review & Terms' },
  { number: 7, title: 'RBI Consent' },
];

export default function LoanApplyPage() {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftSavedMessage, setDraftSavedMessage] = useState<string | null>(null);
  // Step 7 (F65-24): every declaration unticked by default; the other-platform P2P amount must be typed (0 is valid).
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [otherP2pRupees, setOtherP2pRupees] = useState('');
  const otherP2pValid = /^\d{1,9}$/.test(otherP2pRupees.trim());
  const allDeclared = BORROWER_DECLARATIONS.every((d) => accepted[d.code] === true) && otherP2pValid;

  // Phase 65T: the income, expense and EMI figures are SAVED to the borrower's financial profile
  // (self-declared) before the application is submitted; the server validates them.
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    // Step 1: Requirement
    amount: '100000',
    tenureMonths: '12',
    purpose: 'Debt Consolidation',
    maxInterestRate: '14.5',

    // Step 2: Personal
    fullName: '',
    dob: '',
    gender: 'MALE',
    panNumber: '',
    aadhaarLast4: '',
    addressLine: '',
    city: '',
    state: 'Maharashtra',
    pincode: '',

    // Step 3: Employment
    employmentType: 'SALARIED',
    employerName: '',
    monthlyIncome: '',
    experienceYears: '',
    officialEmail: '',

    // Step 4: Obligations
    existingActiveLoans: '0',
    existingMonthlyEmi: '',
    creditCardsCount: '1',
    monthlyExpenses: '',

    // Step 5: Documents (tracked via successful uploads)
    panUploaded: false,
    aadhaarUploaded: false,
    bankStatementUploaded: false,
    incomeProofUploaded: false,

  });

  // Pre-load non-sensitive parameters from URL or server-side drafts on mount;
  // Strictly purge any legacy localStorage data to prevent client-side PII exposure (DPDP Act §8)
  useEffect(() => {
    // 1. Purge legacy browser-side draft if present
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem('bankscart_borrower_loan_draft');
      }
    } catch {
      // Ignore storage access errors
    }

    // 2. Read non-sensitive parameters from query string (if navigated from calculator/dashboard)
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlAmount = params.get('amount');
      const urlTenure = params.get('tenure');
      const urlPurpose = params.get('purpose');

      if (urlAmount || urlTenure || urlPurpose) {
        // Applied in a microtask (before the draft/profile responses below arrive) rather than
        // synchronously in the effect, so the first render is not immediately re-rendered.
        Promise.resolve().then(() =>
          setFormData((prev) => ({
            ...prev,
            amount: urlAmount || prev.amount,
            tenureMonths: urlTenure || prev.tenureMonths,
            purpose: urlPurpose || prev.purpose,
          }))
        );
      }
    }

    // 3. Fetch any existing server-side draft for authenticated borrower
    fetch('/api/v1/loan-requests?status=DRAFT&limit=1', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.success && data.loanRequests && data.loanRequests.length > 0) {
          const draft = data.loanRequests[0];
          setFormData((prev) => ({
            ...prev,
            amount: draft.requestedAmountPaise ? (Number(draft.requestedAmountPaise) / 100).toString() : prev.amount,
            tenureMonths: draft.requestedTenureMonths ? draft.requestedTenureMonths.toString() : prev.tenureMonths,
            purpose: draft.loanPurpose || prev.purpose,
          }));
        }
      })
      .catch(() => {
        // Fallback silently if draft fetch fails
      });

    // 4. Prefill from the borrower's own saved (self-declared) financial profile, if any.
    fetch('/api/v1/underwriting/profile', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const p = data?.success ? data.profile : null;
        if (!p) return;
        const rupees = (v: unknown) => (v === undefined || v === null ? '' : String(Number(v) / 100));
        const emiPaise = Array.isArray(p.liabilities)
          ? p.liabilities.reduce((a: number, l: any) => a + Number(l.monthlyEmiPaise || 0), 0)
          : 0;
        setFormData((prev) => ({
          ...prev,
          employmentType: p.employmentType || prev.employmentType,
          employerName: p.employerName || prev.employerName,
          monthlyIncome: Number(p.netMonthlyIncomePaise || 0) > 0 ? rupees(p.netMonthlyIncomePaise) : prev.monthlyIncome,
          experienceYears: p.employmentDurationMonths ? String(Math.floor(Number(p.employmentDurationMonths) / 12)) : prev.experienceYears,
          monthlyExpenses: rupees(p.monthlyHouseholdExpensesPaise) || prev.monthlyExpenses,
          existingMonthlyEmi: String(emiPaise / 100),
        }));
      })
      .catch(() => {
        // No saved profile yet: the borrower fills it in below.
      });
  }, []);

  /** Rupees as typed (up to 2 decimals) → whole paise string, exactly; null when invalid. */
  const rupeesToPaise = (value: string): string | null => {
    const v = (value || '').trim();
    const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(v);
    if (!m) return null;
    return (BigInt(m[1]) * 100n + BigInt((m[2] || '').padEnd(2, '0') || '0')).toString();
  };

  /** Saves the self-declared financial profile through the server API (validation is server-side). */
  const saveFinancialProfile = async (): Promise<boolean> => {
    const net = rupeesToPaise(formData.monthlyIncome);
    const expenses = rupeesToPaise(formData.monthlyExpenses);
    const emi = rupeesToPaise(formData.existingMonthlyEmi || '0');
    const years = (formData.experienceYears || '0').trim();
    if (!net || BigInt(net) <= 0n) { setError('Enter your net monthly income in rupees.'); return false; }
    if (expenses === null) { setError('Enter your monthly living expenses in rupees (0 if none).'); return false; }
    if (emi === null) { setError('Enter your current monthly EMIs in rupees (0 if none).'); return false; }
    if (!/^\d{1,2}$/.test(years)) { setError('Enter your years of work experience as a whole number.'); return false; }
    setSavingProfile(true);
    try {
      const res = await fetch('/api/v1/underwriting/profile', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({
          employmentType: formData.employmentType,
          employerName: formData.employerName,
          employmentDurationMonths: String(Number(years) * 12),
          netMonthlyIncomePaise: net,
          monthlyHouseholdExpensesPaise: expenses,
          liabilities: BigInt(emi) > 0n
            ? [{ lenderName: 'Existing loans (self-declared)', liabilityType: 'OTHER_EMI', monthlyEmiPaise: emi, outstandingPrincipalPaise: '0', remainingTenureMonths: '0' }]
            : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const code = data.code ? ` (${data.code})` : '';
        setError(`${data.error || 'Your financial details could not be saved.'}${code}`);
        setProfileSaved(false);
        return false;
      }
      setProfileSaved(true);
      return true;
    } catch {
      setError('Your financial details could not be saved. Check your connection and try again.');
      return false;
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChange = (field: string, value: any) => {
    // State is maintained strictly in-memory during wizard flow and persisted to server via API.
    // Zero raw PAN, Aadhaar, bank account numbers, or PII are written to browser localStorage.
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // Financial calculations
  const principal = parseFloat(formData.amount) || 0;
  const tenure = parseInt(formData.tenureMonths, 10) || 12;
  const annualRate = parseFloat(formData.maxInterestRate) || 14;
  const monthlyRate = annualRate / 12 / 100;
  const estimatedEmi =
    principal > 0 && tenure > 0 && monthlyRate > 0
      ? Math.round(
          (principal * monthlyRate * Math.pow(1 + monthlyRate, tenure)) /
            (Math.pow(1 + monthlyRate, tenure) - 1)
        )
      : 0;
  const totalRepayment = estimatedEmi * tenure;
  const totalInterest = totalRepayment - principal;

  // FOIR calculation
  const monthlyIncomeVal = parseFloat(formData.monthlyIncome) || 0;
  const currentEmiVal = parseFloat(formData.existingMonthlyEmi) || 0;
  const projectedEmiVal = estimatedEmi;
  const totalEmiVal = currentEmiVal + projectedEmiVal;
  const foirPercent = monthlyIncomeVal > 0 ? Math.round((totalEmiVal / monthlyIncomeVal) * 100) : 0;

  const handleNext = async () => {
    setError(null);
    // Basic step validation
    if (currentStep === 1) {
      if (principal < 10000 || principal > 1000000) {
        setError('Loan amount must be between ₹10,000 and ₹10,00,000.');
        return;
      }
    } else if (currentStep === 2) {
      if (!formData.fullName.trim() || formData.fullName.length < 3) {
        setError('Please enter your full legal name as per PAN.');
        return;
      }
      if (formData.panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(formData.panNumber.toUpperCase())) {
        setError('Please enter a valid 10-character PAN (e.g. ABCDE1234F).');
        return;
      }
    } else if (currentStep === 3) {
      if (!formData.employerName.trim()) {
        setError('Please enter your employer or business name.');
        return;
      }
      const incomePaise = rupeesToPaise(formData.monthlyIncome);
      if (!incomePaise) {
        setError('Enter your net monthly income in rupees.');
        return;
      }
      if (BigInt(incomePaise) < 1500000n) {
        setError('Minimum monthly net income requirement is ₹15,000.');
        return;
      }
    } else if (currentStep === 4) {
      // Save the self-declared figures now, so the borrower sees any server validation error here.
      if (!(await saveFinancialProfile())) return;
    }

    if (currentStep < 7) {
      setCurrentStep((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrev = () => {
    setError(null);
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setError(null);
    setDraftSavedMessage(null);
    try {
      const paise = BigInt(Math.round(principal * 100)).toString();
      const res = await fetch('/api/v1/loan-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({
          requestedAmountPaise: paise,
          requestedTenureMonths: tenure,
          purpose: formData.purpose,
          maxInterestRateBps: Math.round(annualRate * 100),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save draft application.');
      }
      setDraftSavedMessage('Draft saved securely to your account.');
      setTimeout(() => setDraftSavedMessage(null), 4000);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmitApplication = async () => {
    if (!allDeclared) {
      setError('Please tick every declaration and enter what you currently owe on other P2P platforms (enter 0 if nothing).');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      // 0. Save the latest self-declared financial profile first (submission requires it).
      if (!(await saveFinancialProfile())) return;

      const paise = BigInt(Math.round(principal * 100)).toString();

      // 1. Create or ensure loan request exists
      const createRes = await fetch('/api/v1/loan-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({
          requestedAmountPaise: paise,
          requestedTenureMonths: tenure,
          purpose: formData.purpose,
          maxInterestRateBps: Math.round(annualRate * 100),
        }),
      });

      const createData = await createRes.json();
      if (!createRes.ok || !createData.success) {
        throw new Error(createData.error || 'Failed to initialize loan application.');
      }

      const loanRequestId = createData.loanRequest?.id;
      if (!loanRequestId) {
        throw new Error('Loan request ID not returned from server.');
      }

      // 2. Submit the loan request for underwriting
      const submitRes = await fetch(`/api/v1/loan-requests/${loanRequestId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({
          consentAccepted: true,
          declarations: accepted,
          declarationsVersion: BORROWER_DECLARATIONS_VERSION,
          declaredOtherP2pOutstandingPaise: (BigInt(otherP2pRupees.trim()) * 100n).toString(),
        }),
      });
      const submitData = await submitRes.json().catch(() => ({}));
      if (!submitRes.ok || !submitData.success) {
        const code = submitData.code ? ` (${submitData.code})` : '';
        throw new Error(`${submitData.error || 'Your application could not be submitted.'}${code}`);
      }

      // Defensive cleanup of any legacy draft storage
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.removeItem('bankscart_borrower_loan_draft');
        }
      } catch {}

      // Navigate to application details
      router.push(`/borrower/applications/${loanRequestId}`);
    } catch (err: any) {
      setError(friendlyErrorMessage(err, 'An error occurred while submitting your application.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="Apply for a P2P Loan"
        description="Complete your institutional loan application. Operating under RBI Model A with explicit individual lender evaluation."
        breadcrumbs={[
          { label: 'Applications', href: '/borrower/applications' },
          { label: 'New Application' },
        ]}
        actions={
          <button
            onClick={handleSaveDraft}
            disabled={savingDraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-blue-600" />
            <span>{savingDraft ? 'Saving...' : 'Save Draft'}</span>
          </button>
        }
      />

      {draftSavedMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{draftSavedMessage}</span>
        </div>
      )}

      {error && <ErrorState title="Validation Error" message={error} />}

      {/* 7-Step Progress Stepper */}
      <LoanApplicationStepper steps={WIZARD_STEPS} currentStep={currentStep} />

      {/* Step Content */}
      <div className="space-y-6">
        {/* ================================================================= */}
        {/* STEP 1: Loan Requirement */}
        {/* ================================================================= */}
        {currentStep === 1 && (
          <FormSection
            title="Step 1: Loan Requirement & Terms"
            description="Specify how much funding you require, your preferred tenure, and the intended purpose."
          >
            <div className="space-y-5">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Required Loan Amount (₹)
                  </label>
                  <span className="text-base font-bold text-blue-600 dark:text-blue-400">
                    ₹{principal.toLocaleString('en-IN')}
                  </span>
                </div>
                <input
                  type="range"
                  min="25000"
                  max="1000000"
                  step="5000"
                  value={formData.amount}
                  onChange={(e) => handleChange('amount', e.target.value)}
                  className="w-full accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                  <span>Min: ₹25,000</span>
                  <span>Max: ₹10,00,000 (RBI P2P Cap)</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Repayment Tenure
                  </label>
                  <select
                    value={formData.tenureMonths}
                    onChange={(e) => handleChange('tenureMonths', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="6">6 Months</option>
                    <option value="12">12 Months (1 Year)</option>
                    <option value="18">18 Months (1.5 Years)</option>
                    <option value="24">24 Months (2 Years)</option>
                    <option value="36">36 Months (3 Years)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Loan Purpose
                  </label>
                  <select
                    value={formData.purpose}
                    onChange={(e) => handleChange('purpose', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Debt Consolidation">Debt Consolidation</option>
                    <option value="Medical Emergency">Medical Emergency</option>
                    <option value="Home Improvement">Home Renovation / Improvement</option>
                    <option value="Higher Education">Higher Education & Courses</option>
                    <option value="Business Working Capital">Business Working Capital</option>
                    <option value="Wedding Expenses">Wedding / Family Function</option>
                    <option value="Major Purchase">Appliance / Vehicle Down Payment</option>
                    <option value="Other Personal Needs">Other Personal Needs</option>
                  </select>
                </div>
              </div>

              {/* Dynamic Repayment Projection Box */}
              <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40">
                <div className="flex items-center gap-2 mb-3">
                  <Percent className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-bold text-blue-900 dark:text-blue-300">
                    Estimated Repayment Schedule
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-blue-100 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase font-medium">Estimated EMI</span>
                    <span className="text-sm font-bold text-blue-600 dark:text-blue-400">
                      ₹{estimatedEmi.toLocaleString('en-IN')}/mo
                    </span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-blue-100 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase font-medium">Total Interest</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      ₹{totalInterest.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-blue-100 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase font-medium">Total Repayment</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      ₹{totalRepayment.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 mt-2 text-center">
                  *Calculated at benchmark 14.5% reducing balance interest rate. Actual interest rate is decided during underwriting.
                </p>
              </div>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 2: Personal & Identity */}
        {/* ================================================================= */}
        {currentStep === 2 && (
          <FormSection
            title="Step 2: Personal & Identity Information"
            description="Provide your legal name and identity details for KYC verification and credit underwriting."
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Full Legal Name (as on PAN) *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rahul Sharma"
                    value={formData.fullName}
                    onChange={(e) => handleChange('fullName', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Date of Birth *
                  </label>
                  <input
                    type="date"
                    value={formData.dob}
                    onChange={(e) => handleChange('dob', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Gender
                  </label>
                  <select
                    value={formData.gender}
                    onChange={(e) => handleChange('gender', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Permanent Account Number (PAN) *
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    placeholder="ABCDE1234F"
                    value={formData.panNumber}
                    onChange={(e) => handleChange('panNumber', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Aadhaar (Last 4 Digits)
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="XXXX"
                    value={formData.aadhaarLast4}
                    onChange={(e) => handleChange('aadhaarLast4', e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Current Residential Address
                </label>
                <input
                  type="text"
                  placeholder="Flat / House No., Building Name, Street Address"
                  value={formData.addressLine}
                  onChange={(e) => handleChange('addressLine', e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white mb-3"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="City"
                    value={formData.city}
                    onChange={(e) => handleChange('city', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    placeholder="State"
                    value={formData.state}
                    onChange={(e) => handleChange('state', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="PIN Code"
                    value={formData.pincode}
                    onChange={(e) => handleChange('pincode', e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 3: Employment & Income */}
        {/* ================================================================= */}
        {currentStep === 3 && (
          <FormSection
            title="Step 3: Employment & Income Details"
            description="Your professional profile helps institutional underwriters evaluate credit capacity accurately."
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Employment Type
                  </label>
                  <select
                    value={formData.employmentType}
                    onChange={(e) => handleChange('employmentType', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  >
                    <option value="SALARIED">Salaried Employee</option>
                    <option value="SELF_EMPLOYED">Self-Employed Professional (Doctor/CA/Lawyer)</option>
                    <option value="BUSINESS_OWNER">Business Owner / Trader</option>
                    <option value="FREELANCER">Independent Consultant</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Employer / Business Name *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Tata Consultancy Services"
                    value={formData.employerName}
                    onChange={(e) => handleChange('employerName', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Net Monthly In-Hand Income (₹) *
                  </label>
                  <input
                    type="number"
                    placeholder="75000"
                    value={formData.monthlyIncome}
                    onChange={(e) => handleChange('monthlyIncome', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Total Work Experience (Years)
                  </label>
                  <input
                    type="number"
                    value={formData.experienceYears}
                    onChange={(e) => handleChange('experienceYears', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Official Work Email
                  </label>
                  <input
                    type="email"
                    placeholder="name@company.com"
                    value={formData.officialEmail}
                    onChange={(e) => handleChange('officialEmail', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 4: Financial Obligations & FOIR */}
        {/* ================================================================= */}
        {currentStep === 4 && (
          <FormSection
            title="Step 4: Existing Financial Obligations"
            description="Declare ongoing debts and credit exposure to assess your Fixed Obligation to Income Ratio (FOIR)."
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Active Loans Currently Repaying (Count)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.existingActiveLoans}
                    onChange={(e) => handleChange('existingActiveLoans', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Total Current Monthly EMI Burden (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.existingMonthlyEmi}
                    onChange={(e) => handleChange('existingMonthlyEmi', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Active Credit Cards (Count)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.creditCardsCount}
                    onChange={(e) => handleChange('creditCardsCount', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Estimated Monthly Living Expenses (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.monthlyExpenses}
                    onChange={(e) => handleChange('monthlyExpenses', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* FOIR Prudence Gauge */}
              <div
                className={`p-4 rounded-xl border ${
                  foirPercent <= 50
                    ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/40'
                    : 'bg-amber-50/50 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/40'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Indicative debt-to-income ratio (FOIR): {foirPercent}% — your own figures, not a credit decision
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      foirPercent <= 50
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                    }`}
                  >
                    {foirPercent <= 50 ? 'Prudent (<50%)' : 'High Obligation (>50%)'}
                  </span>
                </div>
                <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${foirPercent <= 50 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${Math.min(foirPercent, 100)}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-2">
                  Monthly Income: ₹{monthlyIncomeVal.toLocaleString('en-IN')} | Existing EMIs: ₹{currentEmiVal.toLocaleString('en-IN')} | Projected New EMI: ₹{projectedEmiVal.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 5: Document Uploads */}
        {/* ================================================================= */}
        {currentStep === 5 && (
          <FormSection
            title="Step 5: KYC & Financial Document Uploads"
            description="Upload mandatory documents. All files are securely encrypted in the Document Vault with AES-256-GCM envelope encryption."
          >
            <div className="space-y-4">
              <DocumentUploadField
                label="1. PAN Card Copy"
                documentType="PAN_CARD"
                description="Color scan or clear photo of your original PAN card (PDF, PNG, JPG)."
                onUploadSuccess={() => setFormData((p) => ({ ...p, panUploaded: true }))}
              />

              <DocumentUploadField
                label="2. Aadhaar / Address Proof"
                documentType="AADHAAR_FRONT"
                description="Masked Aadhaar, Passport, or Voter ID showing your current residential address."
                onUploadSuccess={() => setFormData((p) => ({ ...p, aadhaarUploaded: true }))}
              />

              <DocumentUploadField
                label="3. Latest 3-6 Months Bank Statement"
                documentType="BANK_STATEMENT"
                description="Official e-statement with clear bank logo, account number, and salary credits."
                onUploadSuccess={() => setFormData((p) => ({ ...p, bankStatementUploaded: true }))}
              />

              <DocumentUploadField
                label="4. Income Proof (Salary Slips / Form 16 / ITR)"
                documentType="SALARY_SLIP"
                description="Latest 3 consecutive salary slips or latest 2 years ITR-V filing acknowledgement."
                onUploadSuccess={() => setFormData((p) => ({ ...p, incomeProofUploaded: true }))}
              />
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 6: Review & Loan Terms */}
        {/* ================================================================= */}
        {currentStep === 6 && (
          <FormSection
            title="Step 6: Review Application & Terms Summary"
            description="Please review all application details carefully before proceeding to final statutory consent."
          >
            <div className="space-y-5">
              {/* Terms Overview Grid */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                  Proposed Financing Terms
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block">Requested Amount</span>
                    <span className="font-bold text-slate-900 dark:text-white text-base">
                      ₹{principal.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Tenure</span>
                    <span className="font-bold text-slate-900 dark:text-white text-base">
                      {tenure} Months
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Purpose</span>
                    <span className="font-bold text-slate-900 dark:text-white text-sm truncate">
                      {formData.purpose}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Estimated EMI</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400 text-base">
                      ₹{estimatedEmi.toLocaleString('en-IN')}/mo
                    </span>
                  </div>
                </div>
              </div>

              {/* Applicant Profile Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-blue-600" />
                    <span>Applicant Identity</span>
                  </h5>
                  <div className="space-y-1 text-slate-600 dark:text-slate-400">
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">Name:</span> {formData.fullName || 'Not specified'}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">PAN:</span> {formData.panNumber || 'Not specified'}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">Address:</span> {formData.city ? `${formData.city}, ${formData.state} - ${formData.pincode}` : 'Not specified'}</p>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                    <span>Employment & Income</span>
                  </h5>
                  <div className="space-y-1 text-slate-600 dark:text-slate-400">
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">Type:</span> {formData.employmentType.replace(/_/g, ' ')}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">Employer:</span> {formData.employerName || 'Not specified'}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">Net Monthly:</span> ₹{(parseFloat(formData.monthlyIncome) || 0).toLocaleString('en-IN')}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">Living expenses:</span> ₹{(parseFloat(formData.monthlyExpenses) || 0).toLocaleString('en-IN')} • <span className="font-semibold text-slate-800 dark:text-slate-200">Existing EMIs:</span> ₹{(parseFloat(formData.existingMonthlyEmi) || 0).toLocaleString('en-IN')}</p>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">Self-declared — not yet verified. {profileSaved ? 'Saved to your financial profile.' : 'Will be saved when you continue or submit.'}</p>
                    <button type="button" onClick={() => setCurrentStep(3)} className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:underline">Edit income and obligations</button>
                  </div>
                </div>
              </div>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 7: RBI Model A Declarations & Submit */}
        {/* ================================================================= */}
        {currentStep === 7 && (
          <FormSection
            title="Step 7: Mandatory RBI Statutory Declarations & Consent"
            description="Per RBI Master Directions for NBFC-P2P platforms, you must review and affirm the following conditions."
          >
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs space-y-3">
                <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                  <span>Regulatory Operating Model Disclosure (Model A)</span>
                </div>
                <p className="text-amber-800/90 dark:text-amber-300 leading-relaxed text-[11px]">
                  Bankscart operates strictly as a technology facilitator under Model A (Manual Marketplace & Explicit Individual Lender Selection). The platform does not guarantee loan funding, does not promise returns to lenders, does not underwrite loans with its own capital, and does not operate any credit-enhancement or pooling facilities.
                </p>
              </div>

              {/* Declarations (F65-24): texts come from the server's canonical list; all unticked by default */}
              <div className="space-y-3 pt-2">
                <label className="block p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    How much do you currently owe on other P2P lending platforms? (₹, whole rupees — enter 0 if nothing)
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={otherP2pRupees}
                    onChange={(e) => setOtherP2pRupees(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="e.g. 0"
                    aria-invalid={otherP2pRupees !== '' && !otherP2pValid}
                    className="w-48 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-sm"
                  />
                  <span className="block text-[11px] text-slate-500">Used with your request to check the ₹10,00,000 limit across all P2P platforms.</span>
                </label>
                {BORROWER_DECLARATIONS.map((d) => (
                  <label key={d.code} className="flex items-start gap-3 cursor-pointer p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                    <input
                      type="checkbox"
                      checked={accepted[d.code] === true}
                      onChange={(e) => setAccepted((prev) => ({ ...prev, [d.code]: e.target.checked }))}
                      className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                      <strong className="block">{d.title}</strong>
                      <span className="block">{d.text}</span>
                      <span className="block text-[11px] text-slate-500">{d.reference}</span>
                    </span>
                  </label>
                ))}
                <p className="text-[11px] text-slate-500">
                  Sandbox: no real loan is created and no money moves. Any eligibility shown is indicative only, not a credit decision.
                </p>
              </div>
            </div>
          </FormSection>
        )}

        {/* Wizard Controls */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
          <div>
            {currentStep > 1 && (
              <button
                type="button"
                onClick={handlePrev}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {currentStep < 7 ? (
              <button
                type="button"
                onClick={() => { void handleNext(); }}
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors disabled:opacity-50"
              >
                <span>{savingProfile ? 'Saving…' : 'Continue'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitApplication}
                disabled={submitting || !allDeclared}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white shadow-xs transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? 'Submitting Application...' : 'Submit Application'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
