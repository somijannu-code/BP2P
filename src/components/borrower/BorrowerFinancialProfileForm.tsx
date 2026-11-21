'use client';

// =============================================================================
// Bankscart Borrower Financial Profile & Affordability Form
// Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
// =============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import {
  DollarSign,
  Briefcase,
  Home,
  ShieldCheck,
  AlertTriangle,
  Info,
  Plus,
  Trash2,
  CheckCircle,
  HelpCircle,
  TrendingDown,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';

interface LiabilityItem {
  id?: string;
  lenderName: string;
  liabilityType: string;
  outstandingPrincipal: string; // in rupees for form
  monthlyEmi: string; // in rupees for form
  remainingTenureMonths: string;
}

interface BorrowerFinancialProfileFormProps {
  onApplicationSubmitted?: (applicationId: string) => void;
  onRequestReassessment?: () => void;
}

export const BorrowerFinancialProfileForm: React.FC<BorrowerFinancialProfileFormProps> = ({
  onApplicationSubmitted,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submittingApp, setSubmittingApp] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Profile Form State
  const [employmentType, setEmploymentType] = useState('SALARIED');
  const [employerName, setEmployerName] = useState('');
  const [employmentDurationMonths, setEmploymentDurationMonths] = useState('24');
  const [occupationCategory, setOccupationCategory] = useState('Information Technology');
  const [grossMonthlyIncome, setGrossMonthlyIncome] = useState('75000');
  const [netMonthlyIncome, setNetMonthlyIncome] = useState('65000');
  const [otherMonthlyIncome, setOtherMonthlyIncome] = useState('0');
  const [householdExpenses, setHouseholdExpenses] = useState('20000');
  const [rentOrMortgage, setRentOrMortgage] = useState('15000');
  const [otherExpenses, setOtherExpenses] = useState('5000');
  const [dependentsCount, setDependentsCount] = useState('1');
  const [declaredOtherP2pOutstanding, setDeclaredOtherP2pOutstanding] = useState('0');
  const [isP2pCertified, setIsP2pCertified] = useState(true);

  // Liabilities
  const [liabilities, setLiabilities] = useState<LiabilityItem[]>([
    {
      lenderName: 'HDFC Bank',
      liabilityType: 'CREDIT_CARD',
      outstandingPrincipal: '35000',
      monthlyEmi: '3500',
      remainingTenureMonths: '12',
    },
  ]);

  // Loan Request State
  const [requestedAmount, setRequestedAmount] = useState('150000');
  const [requestedTenure, setRequestedTenure] = useState('18');
  const [loanPurpose, setLoanPurpose] = useState('Home Renovation & Appliance Purchase');

  // Fetch Existing Profile
  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/underwriting/profile');
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.profile) {
          const p = data.profile;
          setEmploymentType(p.employmentType || 'SALARIED');
          setEmployerName(p.employerName || '');
          setEmploymentDurationMonths(String(p.employmentDurationMonths || '0'));
          setOccupationCategory(p.occupationCategory || '');
          setGrossMonthlyIncome(String(Math.round(Number(p.grossMonthlyIncomePaise || '0') / 100)));
          setNetMonthlyIncome(String(Math.round(Number(p.netMonthlyIncomePaise || '0') / 100)));
          setOtherMonthlyIncome(String(Math.round(Number(p.otherMonthlyIncomePaise || '0') / 100)));
          setHouseholdExpenses(String(Math.round(Number(p.monthlyHouseholdExpensesPaise || '0') / 100)));
          setRentOrMortgage(String(Math.round(Number(p.monthlyRentOrMortgagePaise || '0') / 100)));
          setOtherExpenses(String(Math.round(Number(p.monthlyOtherExpensesPaise || '0') / 100)));
          setDependentsCount(String(p.dependentsCount || '0'));
          setDeclaredOtherP2pOutstanding(String(Math.round(Number(p.declaredOtherP2pOutstandingPaise || '0') / 100)));
          setIsP2pCertified(p.p2pBorrowingDeclarationStatus === 'CERTIFIED_BY_BORROWER');

          if (Array.isArray(p.liabilities) && p.liabilities.length > 0) {
            setLiabilities(
              p.liabilities.map((l: any) => ({
                id: l.id,
                lenderName: l.lenderName || '',
                liabilityType: l.liabilityType || 'PERSONAL_LOAN',
                outstandingPrincipal: String(Math.round(Number(l.outstandingPrincipalPaise || '0') / 100)),
                monthlyEmi: String(Math.round(Number(l.monthlyEmiPaise || '0') / 100)),
                remainingTenureMonths: String(l.remainingTenureMonths || '0'),
              }))
            );
          }
        }
      }
    } catch {
      // In sandbox if not authenticated or empty, fallback cleanly
    } finally {
      setLoading(false);
    }
  };

  // Add / Remove Liability
  const addLiability = () => {
    setLiabilities([
      ...liabilities,
      {
        lenderName: '',
        liabilityType: 'PERSONAL_LOAN',
        outstandingPrincipal: '0',
        monthlyEmi: '0',
        remainingTenureMonths: '12',
      },
    ]);
  };

  const removeLiability = (index: number) => {
    setLiabilities(liabilities.filter((_, i) => i !== index));
  };

  const updateLiability = (index: number, field: keyof LiabilityItem, value: string) => {
    const updated = [...liabilities];
    updated[index][field] = value;
    setLiabilities(updated);
  };

  // Live Affordability Calculations (Zero Float Drift in paise)
  const affordabilityMetrics = useMemo(() => {
    const net = Math.max(0, Number(netMonthlyIncome) || 0);
    const other = Math.max(0, Number(otherMonthlyIncome) || 0);
    const totalIncome = net + other;

    const houseExp = Math.max(0, Number(householdExpenses) || 0);
    const rentExp = Math.max(0, Number(rentOrMortgage) || 0);
    const otherExp = Math.max(0, Number(otherExpenses) || 0);
    const totalExpenses = houseExp + rentExp + otherExp;

    const existingDebtEmi = liabilities.reduce(
      (sum, l) => sum + Math.max(0, Number(l.monthlyEmi) || 0),
      0
    );

    const currentDisposable = totalIncome - totalExpenses - existingDebtEmi;
    const currentDtiPercent = totalIncome > 0 ? (existingDebtEmi / totalIncome) * 100 : 100;

    // Indicative proposed loan EMI calculation (assume ~16% p.a. indicative interest)
    const reqPrincipal = Math.max(0, Number(requestedAmount) || 0);
    const reqMonths = Math.max(1, Number(requestedTenure) || 12);
    const monthlyRate = 0.16 / 12;
    const proposedEmi =
      reqMonths > 0 && reqPrincipal > 0
        ? Math.round(
            (reqPrincipal * monthlyRate * Math.pow(1 + monthlyRate, reqMonths)) /
              (Math.pow(1 + monthlyRate, reqMonths) - 1)
          )
        : 0;

    const postLoanEmiObligations = existingDebtEmi + proposedEmi;
    const postLoanDtiPercent = totalIncome > 0 ? (postLoanEmiObligations / totalIncome) * 100 : 100;
    const postLoanDisposable = currentDisposable - proposedEmi;

    const otherP2p = Math.max(0, Number(declaredOtherP2pOutstanding) || 0);
    const totalProjectedP2pExposure = reqPrincipal + otherP2p;

    const isKnockout =
      totalProjectedP2pExposure > 1000000 || // ₹10L aggregate cross-platform P2P limit under RBI Directions 2025 Paragraph 27
      reqMonths > 36 || // 36 months cap
      postLoanDtiPercent > 65 ||
      postLoanDisposable < 0 ||
      net < 25000;

    return {
      totalIncome,
      totalExpenses,
      existingDebtEmi,
      currentDisposable,
      currentDtiPercent: Math.round(currentDtiPercent * 10) / 10,
      proposedEmi,
      postLoanDtiPercent: Math.round(postLoanDtiPercent * 10) / 10,
      postLoanDisposable,
      totalProjectedP2pExposure,
      isKnockout,
    };
  }, [
    netMonthlyIncome,
    otherMonthlyIncome,
    householdExpenses,
    rentOrMortgage,
    otherExpenses,
    liabilities,
    requestedAmount,
    requestedTenure,
    declaredOtherP2pOutstanding,
  ]);

  // Save Profile Handler
  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    setStatusMessage(null);

    try {
      const payload = {
        employmentType,
        employerName,
        employmentDurationMonths: parseInt(employmentDurationMonths || '0', 10),
        occupationCategory,
        incomeFrequency: 'MONTHLY',
        grossMonthlyIncomePaise: (Number(grossMonthlyIncome) || 0) * 100,
        netMonthlyIncomePaise: (Number(netMonthlyIncome) || 0) * 100,
        otherMonthlyIncomePaise: (Number(otherMonthlyIncome) || 0) * 100,
        monthlyHouseholdExpensesPaise: (Number(householdExpenses) || 0) * 100,
        monthlyRentOrMortgagePaise: (Number(rentOrMortgage) || 0) * 100,
        monthlyOtherExpensesPaise: (Number(otherExpenses) || 0) * 100,
        dependentsCount: parseInt(dependentsCount || '0', 10),
        declaredOtherP2pOutstandingPaise: (Number(declaredOtherP2pOutstanding) || 0) * 100,
        p2pBorrowingDeclarationStatus: isP2pCertified ? 'CERTIFIED_BY_BORROWER' : 'PENDING_DECLARATION',
        p2pBorrowingDeclarationText: isP2pCertified
          ? 'I hereby certify and declare that my total outstanding borrowings across all peer-to-peer (P2P) lending platforms (including this request) do not exceed the statutory limit of ₹10,00,000 as prescribed under RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27 & Paragraph 30.'
          : '',
        liabilities: liabilities.map((l) => ({
          lenderName: l.lenderName || 'Lender',
          liabilityType: l.liabilityType,
          outstandingPrincipalPaise: (Number(l.outstandingPrincipal) || 0) * 100,
          monthlyEmiPaise: (Number(l.monthlyEmi) || 0) * 100,
          remainingTenureMonths: parseInt(l.remainingTenureMonths || '0', 10),
        })),
      };

      const res = await fetch('/api/v1/underwriting/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save profile');
      }

      setStatusMessage({ type: 'success', text: 'Financial profile saved successfully.' });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Error saving financial profile' });
    } finally {
      setSaving(false);
    }
  };

  // Submit Application Handler
  const handleSubmitApplication = async () => {
    setSubmittingApp(true);
    setStatusMessage(null);

    try {
      // 1. Ensure profile is saved first
      await handleSaveProfile();

      // 2. Submit application
      const reqPaise = (Number(requestedAmount) || 0) * 100;
      const tenure = parseInt(requestedTenure, 10);

      const res = await fetch('/api/v1/underwriting/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestedAmountPaise: reqPaise,
          requestedTenureMonths: tenure,
          loanPurpose,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to submit loan application');
      }

      setStatusMessage({
        type: 'success',
        text: 'Loan application submitted and underwriting assessment generated successfully!',
      });

      if (onApplicationSubmitted && data.application?.id) {
        onApplicationSubmitted(data.application.id);
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Error submitting application' });
    } finally {
      setSubmittingApp(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center space-x-3 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span>Loading borrower financial profile...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Statutory Header & Compliance Banner */}
      <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-200">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <span className="font-semibold text-blue-300">
              RBI Master Direction – NBFC-P2P Directions, 2025 Statutory Disclosure:
            </span>
            <p className="text-slate-300">
              Bankscart operates strictly under Model A (Manual Marketplace & Explicit Individual Lender Selection).
              Statutory cap: ₹10,00,000 aggregate borrower limit across all P2P platforms with maximum tenure of 36
              months. Underwriting assessment evaluates financial capacity, affordability, and repayment indicators.
              <span className="font-semibold text-amber-300">
                {' '}Assessment does not constitute an approval or loan disbursement guarantee.
              </span>
            </p>
          </div>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-lg flex items-center gap-3 text-sm ${
            statusMessage.type === 'success'
              ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/60 border border-rose-500/40 text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Form Inputs */}
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Employment & Stability */}
          <div className="p-5 rounded-xl border border-slate-700 bg-slate-900/60 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Briefcase className="w-4 h-4 text-cyan-400" />
              <h3 className="font-semibold text-sm text-slate-100">1. Employment & Occupation</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 font-medium">Employment Type</label>
                <select
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  <option value="SALARIED">Salaried Employee</option>
                  <option value="SELF_EMPLOYED">Self-Employed Professional</option>
                  <option value="BUSINESS_OWNER">Business Owner / MSME</option>
                  <option value="FREELANCER">Contract / Freelancer</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Employer / Business Name</label>
                <input
                  type="text"
                  value={employerName}
                  onChange={(e) => setEmployerName(e.target.value)}
                  placeholder="e.g. Infosys Ltd."
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  Tenure at Current Employment (Months)
                </label>
                <input
                  type="number"
                  min="0"
                  value={employmentDurationMonths}
                  onChange={(e) => setEmploymentDurationMonths(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                />
                <span className="text-[11px] text-slate-500">Min 6 months recommended for Tier 1 policy</span>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Occupation Sector</label>
                <input
                  type="text"
                  value={occupationCategory}
                  onChange={(e) => setOccupationCategory(e.target.value)}
                  placeholder="e.g. IT, Healthcare, Banking"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          </div>

          {/* 2. Monthly Income */}
          <div className="p-5 rounded-xl border border-slate-700 bg-slate-900/60 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <DollarSign className="w-4 h-4 text-emerald-400" />
              <h3 className="font-semibold text-sm text-slate-100">2. Monthly Income Details</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 font-medium">Net Take-Home Salary (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={netMonthlyIncome}
                  onChange={(e) => setNetMonthlyIncome(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[11px] text-slate-500">Policy min: ₹25,000/mo</span>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Gross Monthly Salary (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={grossMonthlyIncome}
                  onChange={(e) => setGrossMonthlyIncome(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Other Verified Income (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={otherMonthlyIncome}
                  onChange={(e) => setOtherMonthlyIncome(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[11px] text-slate-500">Rental, Dividends, etc.</span>
              </div>
            </div>
          </div>

          {/* 3. Monthly Living Expenses */}
          <div className="p-5 rounded-xl border border-slate-700 bg-slate-900/60 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Home className="w-4 h-4 text-amber-400" />
              <h3 className="font-semibold text-sm text-slate-100">3. Household & Living Expenses</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 font-medium">Rent / Mortgage (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={rentOrMortgage}
                  onChange={(e) => setRentOrMortgage(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Household Groceries & Bills (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={householdExpenses}
                  onChange={(e) => setHouseholdExpenses(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Other Expenses (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={otherExpenses}
                  onChange={(e) => setOtherExpenses(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Dependents Count</label>
                <input
                  type="number"
                  min="0"
                  value={dependentsCount}
                  onChange={(e) => setDependentsCount(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </div>

          {/* 4. Existing Liabilities & EMIs */}
          <div className="p-5 rounded-xl border border-slate-700 bg-slate-900/60 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-purple-400" />
                <h3 className="font-semibold text-sm text-slate-100">4. Existing Debt Obligations & EMIs</h3>
              </div>
              <button
                type="button"
                onClick={addLiability}
                className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Obligation</span>
              </button>
            </div>

            {liabilities.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No existing debt obligations declared.</p>
            ) : (
              <div className="space-y-3">
                {liabilities.map((liab, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg border border-slate-800 bg-slate-950/40 grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs items-center"
                  >
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Lender Name</label>
                      <input
                        type="text"
                        value={liab.lenderName}
                        onChange={(e) => updateLiability(idx, 'lenderName', e.target.value)}
                        placeholder="e.g. SBI, HDFC"
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Type</label>
                      <select
                        value={liab.liabilityType}
                        onChange={(e) => updateLiability(idx, 'liabilityType', e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                      >
                        <option value="PERSONAL_LOAN">Personal Loan</option>
                        <option value="HOME_LOAN">Home Loan</option>
                        <option value="AUTO_LOAN">Auto Loan</option>
                        <option value="CREDIT_CARD">Credit Card EMI</option>
                        <option value="EDUCATION_LOAN">Education Loan</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Monthly EMI (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={liab.monthlyEmi}
                        onChange={(e) => updateLiability(idx, 'monthlyEmi', e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Remaining (Mo)</label>
                      <input
                        type="number"
                        min="0"
                        value={liab.remainingTenureMonths}
                        onChange={(e) => updateLiability(idx, 'remainingTenureMonths', e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                      />
                    </div>

                    <div className="flex justify-end pt-3 sm:pt-0">
                      <button
                        type="button"
                        onClick={() => removeLiability(idx)}
                        className="text-slate-500 hover:text-rose-400 p-1"
                        title="Remove liability"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4b. Statutory Cross-Platform P2P Borrowing Declaration */}
          <div className="p-5 rounded-xl border border-blue-900/60 bg-blue-950/20 space-y-4">
            <div className="flex items-center gap-2 border-b border-blue-900/40 pb-3">
              <ShieldCheck className="w-4 h-4 text-blue-400" />
              <h3 className="font-semibold text-sm text-slate-100">
                4b. Statutory Cross-Platform P2P Borrowing Declaration
              </h3>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-slate-300">
                Under RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27, the aggregate borrowings across all
                P2P platforms must not exceed ₹10,00,000 at any point of time.
              </p>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  Existing Outstanding Borrowings across other P2P Platforms (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  value={declaredOtherP2pOutstanding}
                  onChange={(e) => setDeclaredOtherP2pOutstanding(e.target.value)}
                  placeholder="0"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-500">
                  Enter ₹0 if you have no active borrowings on other P2P lending platforms.
                </span>
              </div>

              <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 flex items-start gap-2.5">
                <input
                  type="checkbox"
                  id="p2p-cert"
                  checked={isP2pCertified}
                  onChange={(e) => setIsP2pCertified(e.target.checked)}
                  className="mt-0.5 rounded border-slate-700 text-cyan-600 focus:ring-0"
                />
                <label htmlFor="p2p-cert" className="text-[11px] text-slate-300 leading-relaxed cursor-pointer">
                  I hereby solemnly certify that my total borrowings across all P2P platforms (including this proposed
                  loan) do not exceed the statutory limit of ₹10,00,000 as prescribed under RBI NBFC-P2P Directions, 2025 Paragraph 27 & Paragraph 30.
                </label>
              </div>
            </div>
          </div>

          {/* 5. Loan Application Specifications */}
          <div className="p-5 rounded-xl border border-slate-700 bg-slate-900/60 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <ArrowRight className="w-4 h-4 text-cyan-400" />
              <h3 className="font-semibold text-sm text-slate-100">5. Proposed Loan Request Parameters</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 font-medium">Requested Amount (₹)</label>
                <input
                  type="number"
                  min="5000"
                  max="1000000"
                  step="5000"
                  value={requestedAmount}
                  onChange={(e) => setRequestedAmount(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-cyan-500"
                />
                <span className="text-[11px] text-slate-500">Statutory cap: ₹10,00,000</span>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-medium">Requested Tenure (Months)</label>
                <select
                  value={requestedTenure}
                  onChange={(e) => setRequestedTenure(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  <option value="6">6 Months</option>
                  <option value="12">12 Months</option>
                  <option value="18">18 Months</option>
                  <option value="24">24 Months</option>
                  <option value="36">36 Months (Statutory Max)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-slate-400 mb-1 font-medium">Loan Purpose</label>
                <input
                  type="text"
                  value={loanPurpose}
                  onChange={(e) => setLoanPurpose(e.target.value)}
                  placeholder="e.g. Home Renovation, Medical Expenses, Debt Consolidation"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveProfile()}
              className="px-4 py-2.5 rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-2 transition disabled:opacity-50"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Save Financial Profile</span>
            </button>

            <button
              type="button"
              disabled={submittingApp || affordabilityMetrics.isKnockout}
              onClick={handleSubmitApplication}
              className={`px-5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-2 shadow-lg transition ${
                affordabilityMetrics.isKnockout
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                  : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white'
              }`}
            >
              {submittingApp ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Submit & Generate Underwriting Assessment</span>
            </button>
          </div>
        </div>

        {/* Right Col: Live Affordability Preview & Indicators */}
        <div className="space-y-4">
          <div className="p-5 rounded-xl border border-slate-700 bg-slate-900/90 shadow-xl space-y-4 sticky top-20">
            <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
              <h4 className="font-semibold text-sm text-slate-200">Affordability Metrics</h4>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
                LIVE PREVIEW
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">Total Monthly Income</span>
                <span className="font-mono font-medium text-slate-200">
                  ₹{affordabilityMetrics.totalIncome.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">Household Living Expenses</span>
                <span className="font-mono font-medium text-slate-200">
                  ₹{affordabilityMetrics.totalExpenses.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">Existing Monthly Debt EMIs</span>
                <span className="font-mono font-medium text-purple-300">
                  ₹{affordabilityMetrics.existingDebtEmi.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">Current DTI Ratio</span>
                <span
                  className={`font-mono font-semibold ${
                    affordabilityMetrics.currentDtiPercent <= 40
                      ? 'text-emerald-400'
                      : affordabilityMetrics.currentDtiPercent <= 50
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {affordabilityMetrics.currentDtiPercent}%
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">Current Disposable Income</span>
                <span
                  className={`font-mono font-semibold ${
                    affordabilityMetrics.currentDisposable >= 10000
                      ? 'text-emerald-400'
                      : affordabilityMetrics.currentDisposable >= 0
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  ₹{affordabilityMetrics.currentDisposable.toLocaleString('en-IN')}
                </span>
              </div>

              {/* Proposed Loan Impact */}
              <div className="pt-2">
                <div className="text-[11px] font-semibold text-cyan-400 uppercase tracking-wider mb-2">
                  Proposed Loan Impact
                </div>

                <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Indicative Monthly EMI</span>
                    <span className="font-mono font-semibold text-cyan-300">
                      ₹{affordabilityMetrics.proposedEmi.toLocaleString('en-IN')}/mo
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-400">Total Projected P2P Exposure</span>
                    <span
                      className={`font-mono font-semibold ${
                        affordabilityMetrics.totalProjectedP2pExposure <= 1000000
                          ? 'text-cyan-300'
                          : 'text-rose-400 font-bold'
                      }`}
                    >
                      ₹{affordabilityMetrics.totalProjectedP2pExposure.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-400">Post-Loan DTI Ratio</span>
                    <span
                      className={`font-mono font-semibold ${
                        affordabilityMetrics.postLoanDtiPercent <= 40
                          ? 'text-emerald-400'
                          : affordabilityMetrics.postLoanDtiPercent <= 55
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {affordabilityMetrics.postLoanDtiPercent}%
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-400">Post-Loan Disposable</span>
                    <span
                      className={`font-mono font-semibold ${
                        affordabilityMetrics.postLoanDisposable >= 5000
                          ? 'text-emerald-400'
                          : affordabilityMetrics.postLoanDisposable >= 0
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      ₹{affordabilityMetrics.postLoanDisposable.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Knocout Notice if any */}
              {affordabilityMetrics.isKnockout && (
                <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-rose-300 text-[11px] space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                    <span>Statutory or Affordability Knockout</span>
                  </div>
                  <p className="text-slate-400">
                    Proposed obligations exceed policy thresholds or disposable income is negative. Adjust requested
                    amount or tenure.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
