'use client';
import { apiError } from '@/lib/client/api-error';
import { formatInr } from '@/lib/ui/format';
import { SelectField } from '@/components/ui/SelectField';

// =============================================================================
// Bankscart borrower loan application — 7 steps (Phase 66: plain-language copy)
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
  Calendar,
  User,
  Briefcase,
  CreditCard,
  FileText,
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
import { AgreeToTerms } from '@/components/ui/TermsConsent';
import { DRAFT_RATE_RANGE_BPS } from '@/lib/pricing/draft-pricing-policy';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';
import { InfoTooltip } from '@/components/ui/InfoTooltip';

const WIZARD_STEPS: StepItem[] = [
  { number: 1, title: 'Amount & EMI' },
  { number: 2, title: 'Work & EMIs' },
  { number: 3, title: 'Review & accept' },
];

export default function LoanApplyPage() {
  const { t, tp, tpv } = useI18n();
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
    // Phase 74: preferred EMI day (1-10), '' = same date each month as the payout date.
    emiDay: '',

    // Step 2: identity is read from the verified record (no fields here)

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

  // Identity comes from the verified PAN/Aadhaar record (ADR-001), never retyped.
  const [identity, setIdentity] = useState<{ fullName?: string; panMasked?: string; aadhaarLast4?: string; kycStatus?: string } | null>(null);
  useEffect(() => {
    fetch('/api/v1/borrower/profile', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setIdentity(data?.success && data.profile ? data.profile : {}))
      .catch(() => setIdentity({}));
  }, []);

  // The borrower's single server-side draft; Save draft and Submit update it instead of creating new ones.
  const [draftId, setDraftId] = useState<string | null>(null);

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
          if (draft.id) setDraftId(String(draft.id));
          setFormData((prev) => ({
            ...prev,
            amount: draft.requestedAmountPaise ? (Number(draft.requestedAmountPaise) / 100).toString() : prev.amount,
            tenureMonths: draft.requestedTenureMonths ? draft.requestedTenureMonths.toString() : prev.tenureMonths,
            purpose: draft.loanPurpose || prev.purpose,
            emiDay: draft.preferredEmiDay ? String(draft.preferredEmiDay) : prev.emiDay,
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
  // The rate is set by the (draft) pricing policy once the application is assessed, so the
  // estimate is shown as a range across the policy's rates, not a single invented rate.
  const emiAt = (rateBps: number) => {
    const r = rateBps / 100 / 12 / 100;
    return principal > 0 && tenure > 0 && r > 0
      ? Math.round((principal * r * Math.pow(1 + r, tenure)) / (Math.pow(1 + r, tenure) - 1))
      : 0;
  };
  const rateLowPct = DRAFT_RATE_RANGE_BPS.min / 100;
  const rateHighPct = DRAFT_RATE_RANGE_BPS.max / 100;
  const emiLow = emiAt(DRAFT_RATE_RANGE_BPS.min);
  const emiHigh = emiAt(DRAFT_RATE_RANGE_BPS.max);
  // Affordability is checked against the highest possible EMI (the cautious figure).
  const estimatedEmi = emiHigh;
  const totalInterestLow = emiLow * tenure - principal;
  const totalInterestHigh = emiHigh * tenure - principal;
  const rupees = (n: number) => formatInr(n);

  // FOIR calculation
  const monthlyIncomeVal = parseFloat(formData.monthlyIncome) || 0;
  const currentEmiVal = parseFloat(formData.existingMonthlyEmi) || 0;
  const projectedEmiVal = estimatedEmi;
  const totalEmiVal = currentEmiVal + projectedEmiVal;
  const foirPercent = monthlyIncomeVal > 0 ? Math.round((totalEmiVal / monthlyIncomeVal) * 100) : 0;

  const handleNext = async () => {
    setError(null);
    // Basic step validation (3-step flow; identity & bank already captured by Deepvue KYC)
    if (currentStep === 1) {
      if (principal < 10000 || principal > 1000000) {
        setError('Loan amount must be between ₹10,000 and ₹10,00,000.');
        return;
      }
    } else if (currentStep === 2) {
      if (identity?.kycStatus !== 'VERIFIED') {
        setError('Verify your identity with your PAN and Aadhaar before you apply.');
        return;
      }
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
      // Save the self-declared figures now, so the borrower sees any server validation error here.
      if (!(await saveFinancialProfile())) return;
    }

    if (currentStep < 3) {
      setCurrentStep((prev) => prev + 1);
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrev = () => {
    setError(null);
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setError(null);
    setDraftSavedMessage(null);
    try {
      await saveDraftRequest();
      setDraftSavedMessage('Draft saved securely to your account.');
      setTimeout(() => setDraftSavedMessage(null), 4000);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSavingDraft(false);
    }
  };

  /** Creates the draft once, then updates the same draft. Returns its id. */
  const saveDraftRequest = async (): Promise<string> => {
    const payload = JSON.stringify({
      requestedAmountPaise: BigInt(Math.round(principal * 100)).toString(),
      requestedTenureMonths: tenure,
      loanPurpose: formData.purpose,
      preferredEmiDay: formData.emiDay ? Number(formData.emiDay) : null,
    });
    const res = await fetch(draftId ? `/api/v1/loan-requests/${draftId}` : '/api/v1/loan-requests', {
      method: draftId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
      body: payload,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw apiError(data, 'Your draft could not be saved.');
    }
    const id = String(data.loanRequest?.id || draftId || '');
    if (!id) throw new Error('Your draft could not be saved.');
    setDraftId(id);
    return id;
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

      // 1. Save the draft (create it once, then update it)
      const loanRequestId = await saveDraftRequest();

      // 1b. Run the credit assessment on the saved financial profile (internal policy rules,
      // no bureau call). Submission is gated on a current assessment.
      const uwRes = await fetch('/api/v1/underwriting/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({
          requestedAmountPaise: BigInt(Math.round(principal * 100)).toString(),
          requestedTenureMonths: tenure,
          loanPurpose: formData.purpose,
        }),
      });
      const uwData = await uwRes.json().catch(() => ({}));
      if (!uwRes.ok || !uwData.success) {
        throw apiError(uwData, 'We could not run your credit assessment. Please try again.');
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

  // Identity must be verified before an application can be filled in (submission is also refused server-side).
  if (identity && identity.kycStatus && identity.kycStatus !== 'VERIFIED') {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <BorrowerPageHeader
          title={t('b.apply.title')}
          description={t('b.apply.description')}
          breadcrumbs={[
            { label: tp('Applications'), href: '/borrower/applications' },
            { label: tp('New application') },
          ]}
        />
        <section className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900/50 p-6 space-y-3">
          <h2 className="text-lg font-semibold text-ink dark:text-white">{tp('Finish verification first')}</h2>
          <p className="text-sm text-ink-soft dark:text-slate-300">
            {identity.kycStatus === 'IN_REVIEW'
              ? tp('Your identity check is being reviewed. You can apply as soon as it is approved.')
              : tp('Verify your identity with your PAN and Aadhaar before you apply for a loan.')}
          </p>
          <Link href="/borrower/kyc" className="inline-flex px-4 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700">
            {tp('Go to identity check')}
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={t('b.apply.title')}
        description={t('b.apply.description')}
        breadcrumbs={[
          { label: tp('Applications'), href: '/borrower/applications' },
          { label: tp('New application') },
        ]}
        actions={
          <button type="button"
            onClick={handleSaveDraft}
            disabled={savingDraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-[var(--bkc-primary)]" />
            <span>{savingDraft ? tp('Saving…') : tp('Save draft')}</span>
          </button>
        }
      />

      {draftSavedMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{draftSavedMessage}</span>
        </div>
      )}

      {error && <ErrorState title={t('b.apply.checkError')} message={error} />}

      {/* 3-Step Progress Stepper */}
      <LoanApplicationStepper steps={WIZARD_STEPS} currentStep={currentStep} />

      {/* Step Content */}
      <div className="space-y-6">
        {/* ================================================================= */}
        {/* STEP 1: Loan Requirement */}
        {/* ================================================================= */}
        {currentStep === 1 && (
          <FormSection
            title={t('b.apply.amountTitle')}
            description={t('b.apply.amountBody')}
          >
            <div className="space-y-5">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {tp("Required Loan Amount (₹)")}
                  </label>
                  <span className="text-base font-bold text-[var(--bkc-primary)] dark:text-brand-400">
                    {formatInr(principal)}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label={tp("Required Loan Amount (₹)")}
                  min="25000"
                  max="1000000"
                  step="5000"
                  value={formData.amount}
                  onChange={(e) => handleChange('amount', e.target.value)}
                  className="w-full accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between text-xs text-slate-500 mt-1">
                  <span>{tp('Min: ₹25,000')}</span>
                  <span>{tp('Max ₹10,00,000')}</span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[50000, 100000, 200000, 300000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleChange('amount', String(amt))}
                      aria-pressed={principal === amt}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        principal === amt
                          ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary)] text-white'
                          : 'border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)]'
                      }`}
                    >
                      {formatInr(amt)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <span className="text-xs font-semibold text-[var(--bkc-ink)] block mb-2">
                    {tp('Repayment Tenure')}
                  </span>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tp('Repayment Tenure')}>
                    {[3, 6, 12, 24, 36].map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={Number(formData.tenureMonths) === m}
                        onClick={() => handleChange('tenureMonths', String(m))}
                        className={`rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                          Number(formData.tenureMonths) === m
                            ? 'bg-[var(--bkc-primary)] text-white shadow-[0_2px_10px_rgba(11,99,128,0.28)]'
                            : 'border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)]/50 hover:bg-[var(--bkc-primary-soft)]'
                        }`}
                      >
                        {tpv('{n} months', { n: m })}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="apply-purpose" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                      {tp('Loan Purpose')}
                    </label>
                    <SelectField
                      id="apply-purpose"
                      value={formData.purpose}
                      onChange={(e) => handleChange('purpose', e.target.value)}
                    >
                      <option value="Debt Consolidation">{tp('Paying off other debts')}</option>
                      <option value="Medical Emergency">{tp('Medical emergency')}</option>
                      <option value="Home Improvement">{tp('Home repairs or improvement')}</option>
                      <option value="Higher Education">{tp('Education or a course')}</option>
                      <option value="Business Working Capital">{tp('Running my business')}</option>
                      <option value="Wedding Expenses">{tp('Wedding or family event')}</option>
                      <option value="Major Purchase">{tp('Appliance or vehicle down payment')}</option>
                      <option value="Other Personal Needs">{tp('Something else')}</option>
                    </SelectField>
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <label htmlFor="emi-day" className="text-xs font-semibold text-[var(--bkc-ink)]">
                        {tp('EMI date')}
                      </label>
                      <InfoTooltip title={tp('EMI date')}>
                        <p>{tp('Pick a day soon after your salary arrives. Your first EMI is on that day in the first month at least 15 days after the loan is paid out.')}</p>
                      </InfoTooltip>
                    </div>
                    <SelectField
                      id="emi-day"
                      value={formData.emiDay}
                      onChange={(e) => handleChange('emiDay', e.target.value)}
                    >
                      <option value="">{tp('Same date each month as the payout')}</option>
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={String(d)}>{tpv('{day} of every month', { day: `${d}${d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th'}` })}</option>
                      ))}
                    </SelectField>
                  </div>
                </div>
              </div>

              {/* Dynamic Repayment Projection Box */}
              <div className="p-4 rounded-xl bg-brand-50/60 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900/40">
                <div className="flex items-center gap-2 mb-3">
                  <Percent className="w-4 h-4 text-[var(--bkc-primary)]" />
                  <span className="text-xs font-bold text-brand-900 dark:text-brand-300">
                    {tp('What you might repay')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-brand-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500 block font-medium">{tp('EMI')}</span>
                    <span className="text-sm font-bold text-[var(--bkc-primary)] dark:text-brand-400">
                      {rupees(emiLow)}–{rupees(emiHigh)}{tp('/mo')}
                    </span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-brand-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500 block font-medium">{tp('Total interest')}</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {rupees(totalInterestLow)}–{rupees(totalInterestHigh)}
                    </span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-brand-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500 block font-medium">{tp('Total to repay')}</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {rupees(emiLow * tenure)}–{rupees(emiHigh * tenure)}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-[var(--bkc-muted)] mt-2.5 text-center">
                  {tp('Rate depends on your assessment')} ({rateLowPct}{tp('%–')}{rateHighPct}{tp('% a year, draft pricing pending board approval). Borrowing-cost estimate only.')}
                </p>
              </div>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 2: Work, Income & Existing EMIs (identity reused from KYC)   */}
        {/* ================================================================= */}
        {currentStep === 2 && (
          <FormSection
            title={t('b.apply.workTitle')}
            description={t('b.apply.workBody')}
          >
            <div className="space-y-5">
              {/* Compact verified identity pill — no duplicate PAN/Aadhaar entry */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#B4E0CC] bg-[var(--bkc-credit-soft)] px-4 py-3 text-xs text-[var(--bkc-credit)]">
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="font-semibold">
                    {identity?.fullName || tp('Identity verified')} · {identity?.panMasked || 'PAN'}
                    {identity?.aadhaarLast4 ? ` · XXXX ${identity.aadhaarLast4}` : ''}
                  </span>
                </div>
                <span className="font-medium">{tp('Already verified via your identity check — no need to retype PAN or Aadhaar.')}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="apply-employment-type" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                    {tp('Employment Type')}
                  </label>
                  <SelectField
                    id="apply-employment-type"
                    value={formData.employmentType}
                    onChange={(e) => handleChange('employmentType', e.target.value)}
                    className="bkc-touch-target"
                  >
                    <option value="SALARIED">{tp('Salaried')}</option>
                    <option value="SELF_EMPLOYED">{tp("Self-employed professional (doctor, CA, lawyer)")}</option>
                    <option value="BUSINESS_OWNER">{tp('Business owner or trader')}</option>
                    <option value="FREELANCER">{tp('Freelancer or consultant')}</option>
                  </SelectField>
                </div>

                <div>
                  <label htmlFor="apply-employer" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                    {tp('Employer / Business Name *')}
                  </label>
                  <input
                    id="apply-employer"
                    type="text"
                    placeholder={tp('e.g. Tata Consultancy Services')}
                    value={formData.employerName}
                    onChange={(e) => handleChange('employerName', e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] bkc-touch-target"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp('Net Monthly In-Hand Income (₹) *')}
                  </label>
                  <input
                    type="number"
                    placeholder="75000"
                    value={formData.monthlyIncome}
                    onChange={(e) => handleChange('monthlyIncome', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp("Total Work Experience (Years)")}
                  </label>
                  <input
                    type="number"
                    value={formData.experienceYears}
                    onChange={(e) => handleChange('experienceYears', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp('Official Work Email')}
                  </label>
                  <input
                    type="email"
                    placeholder={tp('name@company.com')}
                    value={formData.officialEmail}
                    onChange={(e) => handleChange('officialEmail', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--bkc-rule)]">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp("Total Current Monthly EMI Burden (₹)")}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.existingMonthlyEmi}
                    onChange={(e) => handleChange('existingMonthlyEmi', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp("Estimated Monthly Living Expenses (₹)")}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.monthlyExpenses}
                    onChange={(e) => handleChange('monthlyExpenses', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp("Active Loans Currently Repaying (Count)")}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.existingActiveLoans}
                    onChange={(e) => handleChange('existingActiveLoans', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {tp("Active Credit Cards (Count)")}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.creditCardsCount}
                    onChange={(e) => handleChange('creditCardsCount', e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white bkc-touch-target"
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
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {tp('Share of your income already going to EMIs:')} {foirPercent}{tp('% — your own figures, not a credit decision')}
                  </span>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      foirPercent <= 50
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                    }`}
                  >
                    {foirPercent <= 50 ? tp('Prudent (<50%)') : tp('High Obligation (>50%)')}
                  </span>
                </div>
                <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${foirPercent <= 50 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${Math.min(foirPercent, 100)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  {tp('Monthly Income:')} {formatInr(monthlyIncomeVal)} | {tp('Existing EMIs:')} {formatInr(currentEmiVal)} | {tp('Projected New EMI:')} {formatInr(projectedEmiVal)}
                </p>
              </div>

              {/* Optional supporting documents collapsed by default */}
              <details className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-canvas)] p-4">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--bkc-ink)]">
                  {tp('Optional supporting documents')}
                </summary>
                <div className="mt-4 space-y-4">
                  <DocumentUploadField
                    label={tp('3. Latest 3-6 Months Bank Statement')}
                    documentType="BANK_STATEMENT"
                    description={tp('Official e-statement with clear bank logo, account number, and salary credits.')}
                    onUploadSuccess={() => setFormData((p) => ({ ...p, bankStatementUploaded: true }))}
                  />
                  <DocumentUploadField
                    label={tp('4. Income Proof (Salary Slips / Form 16 / ITR)')}
                    documentType="SALARY_SLIP"
                    description={tp('Latest 3 consecutive salary slips or latest 2 years ITR-V filing acknowledgement.')}
                    onUploadSuccess={() => setFormData((p) => ({ ...p, incomeProofUploaded: true }))}
                  />
                </div>
              </details>
            </div>
          </FormSection>
        )}

        {/* ================================================================= */}
        {/* STEP 3: Review & One-Tick Declarations (5 canonical codes)        */}
        {/* ================================================================= */}
        {currentStep === 3 && (
          <FormSection
            title={t('b.apply.reviewTitle')}
            description={t('b.apply.declBody')}
          >
            <div className="space-y-5">
              {/* Terms Overview Grid */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold text-slate-500 mb-3">
                  {tp('Proposed Financing Terms')}
                </h4>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block">{tp('Amount')}</span>
                    <span className="font-bold text-slate-900 dark:text-white text-base">
                      {formatInr(principal)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{tp('Tenure')}</span>
                    <span className="font-bold text-slate-900 dark:text-white text-base">
                      {tenure} {tp('Months')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{tp('Purpose')}</span>
                    <span className="font-bold text-slate-900 dark:text-white text-sm truncate">
                      {formData.purpose}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{tp("EMI (depends on your rate)")}</span>
                    <span className="font-bold text-[var(--bkc-primary)] dark:text-brand-400 text-base">
                      {rupees(emiLow)}–{rupees(emiHigh)}{tp('/mo')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Applicant Profile Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[var(--bkc-primary)]" />
                    <span>{tp('About you')}</span>
                  </h5>
                  <div className="space-y-1 text-slate-600 dark:text-slate-400">
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">{tp('Name:')}</span> {identity?.fullName || 'Not specified'}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">{tp('PAN:')}</span> {identity?.panMasked || 'Not specified'}</p>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-[var(--bkc-primary)]" />
                    <span>{tp("Employment & Income")}</span>
                  </h5>
                  <div className="space-y-1 text-slate-600 dark:text-slate-400">
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">{tp('Type:')}</span> {formData.employmentType.replace(/_/g, ' ')}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">{tp('Employer:')}</span> {formData.employerName || 'Not specified'}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">{tp('Net Monthly:')}</span> {formatInr((parseFloat(formData.monthlyIncome) || 0))}</p>
                    <p><span className="font-semibold text-slate-800 dark:text-slate-200">{tp('Living expenses:')}</span> {formatInr((parseFloat(formData.monthlyExpenses) || 0))} • <span className="font-semibold text-slate-800 dark:text-slate-200">{tp('Existing EMIs:')}</span> {formatInr((parseFloat(formData.existingMonthlyEmi) || 0))}</p>
                    <p className="text-xs text-amber-700 dark:text-amber-300">{tp('Self-declared — not yet verified.')} {profileSaved ? tp('Saved to your financial profile.') : tp('Will be saved when you continue or submit.')}</p>
                    <button type="button" onClick={() => setCurrentStep(2)} className="text-xs font-semibold text-[var(--bkc-primary)] dark:text-brand-300 hover:underline">{tp('Edit income and obligations')}</button>
                  </div>
                </div>
              </div>

              {/* Declarations (F65-24): texts come from the server's canonical list; all unticked by default */}
              <div className="space-y-3 pt-2">
                <label className="block p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {tp('How much do you currently owe on other P2P lending platforms? (₹, whole rupees — enter 0 if nothing)')}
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
                  <span className="block text-xs text-slate-500">{tp('Used with your request to check the ₹10,00,000 limit across all P2P platforms.')}</span>
                </label>
                {/* One tick accepts every declaration (all unticked by default); the full texts open in a popup. */}
                <AgreeToTerms
                  checked={BORROWER_DECLARATIONS.every((d) => accepted[d.code] === true)}
                  onChange={(on) => setAccepted(on ? Object.fromEntries(BORROWER_DECLARATIONS.map((d) => [d.code, true])) : {})}
                  linkLabel="borrower declarations"
                  title={tp('Borrower declarations')}
                >
                  <p>
                    <LegalPhrase text={"Bankscart is a technology platform. Individual lenders review your request and each decides whether to fund it. We do not guarantee that your loan will be funded, we do not lend our own money, and we do not pool lenders' money or offer any credit guarantee."} />
                  </p>
                  <p>{tp('By ticking the box you confirm each of the following:')}</p>
                  <ol>
                    {BORROWER_DECLARATIONS.map((d) => (
                      <li key={d.code}>
                        <strong className="block text-ink dark:text-slate-100">{d.title}</strong>
                        <span className="block">{d.text}</span>
                        <span className="block text-xs text-ink-muted">{d.reference}</span>
                      </li>
                    ))}
                  </ol>
                </AgreeToTerms>
                <p className="text-xs text-slate-500">
                  {tp('Any eligibility shown is indicative only, not a credit decision.')}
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
                <span>{tp('Back')}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {currentStep < 3 ? (
              <button
                type="button"
                onClick={() => { void handleNext(); }}
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-semibold bkc-btn-gradient text-white disabled:opacity-50 bkc-touch-target"
              >
                <span>{savingProfile ? tp('Saving…') : tp('Continue')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitApplication}
                disabled={submitting || !allDeclared}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-semibold bg-[var(--bkc-credit)] hover:opacity-90 disabled:opacity-50 text-white shadow-xs transition-colors bkc-touch-target"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? tp('Submitting…') : tp('Submit application')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
