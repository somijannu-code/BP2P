'use client';
import { formatInr } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Borrower Eligibility Calculator & Pre-Flight Assessment
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  FormSection,
} from '@/components/borrower/BorrowerComponents';
import {
  Calculator,
  Percent,
  TrendingUp,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Info,
} from 'lucide-react';

export default function BorrowerEligibilityPage() {
  const { tp } = useI18n();
  const router = useRouter();

  // Calculator inputs
  const [monthlyIncome, setMonthlyIncome] = useState(75000);
  const [existingEmi, setExistingEmi] = useState(15000);
  const [desiredAmount, setDesiredAmount] = useState(150000);
  const [tenureMonths, setTenureMonths] = useState(12);

  // Financial calculations
  const benchmarkRateAnnual = 14.0; // 14% p.a.
  const monthlyRate = benchmarkRateAnnual / 12 / 100;

  // New EMI
  const projectedEmi = Math.round(
    (desiredAmount * monthlyRate * Math.pow(1 + monthlyRate, tenureMonths)) /
      (Math.pow(1 + monthlyRate, tenureMonths) - 1)
  );

  // Total obligations & FOIR
  const totalObligations = existingEmi + projectedEmi;
  const foir = Math.round((totalObligations / (monthlyIncome || 1)) * 100);

  // Maximum allowed EMI for prudent 50% FOIR cap
  const maxAllowedTotalEmi = Math.round(monthlyIncome * 0.5);
  const maxAvailableEmiForNewLoan = Math.max(0, maxAllowedTotalEmi - existingEmi);

  // Maximum eligible loan principal derived from maxAvailableEmi
  const maxEligibleAmount = Math.min(
    1000000, // RBI P2P upper cap
    Math.round(
      (maxAvailableEmiForNewLoan * (Math.pow(1 + monthlyRate, tenureMonths) - 1)) /
        (monthlyRate * Math.pow(1 + monthlyRate, tenureMonths))
    )
  );

  const isEligible = foir <= 50 && desiredAmount <= maxEligibleAmount && monthlyIncome >= 15000;

  const handleApplyWithTerms = () => {
    // Navigate with non-sensitive loan parameters in query string.
    // Zero sensitive financial or personal data is stored in browser localStorage.
    router.push(`/borrower/apply?amount=${desiredAmount}&tenure=${tenureMonths}`);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('How much can I borrow?')}
        description={tp('A quick estimate from your own figures. It is not a credit decision.')}
      />

      {/* Calculator Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Sliders & Inputs */}
        <div className="lg:col-span-2 space-y-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-xs">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calculator className="w-5 h-5 text-[var(--bkc-primary)]" />
            <span>{tp('Your figures')}</span>
          </h3>

          {/* Monthly Income Slider */}
          <div className="space-y-1.5 pt-2">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-300">{tp('Net Monthly In-Hand Income')}</span>
              <span className="font-bold text-[var(--bkc-primary)] dark:text-brand-400 text-sm">
                {formatInr(monthlyIncome)}
              </span>
            </div>
            <input
              type="range"
              aria-label={tp('Net Monthly In-Hand Income')}
              min="15000"
              max="500000"
              step="5000"
              value={monthlyIncome}
              onChange={(e) => setMonthlyIncome(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between text-xs text-[var(--bkc-muted)]">
              <span>₹15,000 (Min)</span>
              <span>₹5,00,000</span>
            </div>
          </div>

          {/* Existing EMIs Slider */}
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-300">{tp('Existing Monthly EMI Outflow')}</span>
              <span className="font-bold text-slate-900 dark:text-white text-sm">
                {formatInr(existingEmi)}
              </span>
            </div>
            <input
              type="range"
              aria-label={tp('Existing Monthly EMI Outflow')}
              min="0"
              max="200000"
              step="2000"
              value={existingEmi}
              onChange={(e) => setExistingEmi(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between text-xs text-[var(--bkc-muted)]">
              <span>₹0</span>
              <span>₹2,00,000</span>
            </div>
          </div>

          {/* Desired Amount Slider */}
          <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-4">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-300">{tp('Amount you want')}</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 text-base">
                {formatInr(desiredAmount)}
              </span>
            </div>
            <input
              type="range"
              aria-label={tp('Amount you want')}
              min="25000"
              max="1000000"
              step="10000"
              value={desiredAmount}
              onChange={(e) => setDesiredAmount(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer"
            />
            <div className="flex justify-between text-xs text-[var(--bkc-muted)]">
              <span>₹25,000</span>
              <span>₹10,00,000</span>
            </div>
          </div>

          {/* Tenure Slider */}
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-300">{tp('Repay over')}</span>
              <span className="font-bold text-slate-900 dark:text-white text-sm">
                {tenureMonths} Months ({tenureMonths / 12} Yrs)
              </span>
            </div>
            <input
              type="range"
              aria-label={tp('Repay over')}
              min="6"
              max="36"
              step="6"
              value={tenureMonths}
              onChange={(e) => setTenureMonths(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between text-xs text-[var(--bkc-muted)]">
              <span>{tp('6 Months')}</span>
              <span>{tp('36 Months')}</span>
            </div>
          </div>
        </div>

        {/* Right Col: Instant Assessment Box */}
        <div className="space-y-4">
          <div
            className={`p-6 rounded-xl border shadow-xs text-center ${
              isEligible
                ? 'bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/40'
                : 'bg-amber-50/70 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/40'
            }`}
          >
            <div
              className={`w-12 h-12 rounded-full mx-auto flex items-center justify-center mb-3 ${
                isEligible
                  ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50'
                  : 'bg-amber-100 text-amber-600 dark:bg-amber-900/50'
              }`}
            >
              {isEligible ? <CheckCircle2 className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
            </div>

            <h4
              className={`text-base font-bold ${
                isEligible ? 'text-emerald-900 dark:text-emerald-200' : 'text-amber-900 dark:text-amber-200'
              }`}
            >
              {isEligible ? tp('Within the indicative limit') : tp('Above the indicative limit')}
            </h4>

            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4 leading-relaxed">
              {isEligible
                ? 'Based only on the figures you entered, your repayments fall within indicative affordability limits. This is a self-check, not a credit decision: your application is underwritten after verification, and each lender decides individually whether to fund it.'
                : 'Your current total monthly EMIs exceed recommended prudence guidelines (>50% of income). Consider reducing the amount or extending tenure.'}
            </p>

            <div className="space-y-2 text-xs border-t border-slate-200/60 dark:border-slate-800/60 pt-3 text-left">
              <div className="flex justify-between">
                <span className="text-slate-500">{tp('Indicative Max Principal:')}</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {formatInr(Math.max(0, maxEligibleAmount))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{tp('Projected EMI:')}</span>
                <span className="font-bold text-[var(--bkc-primary)] dark:text-brand-400">
                  {formatInr(projectedEmi)}{tp('/mo')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{tp('Share of income on EMIs:')}</span>
                <span
                  className={`font-bold ${
                    foir <= 50 ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {foir}%
                </span>
              </div>
            </div>

            <button type="button"
              onClick={handleApplyWithTerms}
              className="mt-5 w-full py-2.5 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white shadow-xs transition-colors flex items-center justify-center gap-1.5"
            >
              <span>{tp('Apply with These Terms')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Statutory Policy Checklist */}
          <div className="p-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs text-xs space-y-2.5">
            <h5 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--bkc-primary)]" />
              <span>{tp('Basic requirements')}</span>
            </h5>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-400 text-xs">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{tp('Age between 21 and 60 years')}</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{tp("Resident Citizen of India with valid PAN & Aadhaar")}</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{tp('Minimum verifiable net salary of ₹15,000/month')}</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{tp('Borrowing limit across all P2P platforms: ₹10,00,000')}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
