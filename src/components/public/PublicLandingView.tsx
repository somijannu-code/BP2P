'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Scale,
  ArrowRight,
  ChevronDown,
  Landmark,
  UserCheck,
  ShieldAlert,
  CheckCircle2,
  ArrowDown,
  Calculator,
  FileCheck2,
  MessageSquare,
  Clock,
  IndianRupee,
  Layers,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { LegalPhrase, useI18n } from '@/lib/i18n/client';

interface PublicLandingViewProps {
  setActiveTab?: (tab: string) => void;
  onStartOnboarding?: (role?: 'BORROWER' | 'LENDER') => void;
  openGrievance?: () => void;
}

const formatInr = (amountRupees: number) =>
  `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(amountRupees))}`;

function computeReducingEmi(principalRupees: number, annualRatePercent: number, tenureMonths: number) {
  const monthlyRate = annualRatePercent / 12 / 100;
  if (monthlyRate <= 0) {
    const emi = Math.round(principalRupees / tenureMonths);
    return { emi, totalPayable: emi * tenureMonths, totalInterest: emi * tenureMonths - principalRupees };
  }
  const factor = Math.pow(1 + monthlyRate, tenureMonths);
  const emi = Math.round((principalRupees * monthlyRate * factor) / (factor - 1));
  const totalPayable = emi * tenureMonths;
  return {
    emi,
    totalPayable,
    totalInterest: Math.max(0, totalPayable - principalRupees),
  };
}

function OpenLedgerPreviewCard() {
  const { tp, tpv } = useI18n();
  const [panel, setPanel] = useState<'escrow' | 'math'>('escrow');
  const [flowLeg, setFlowLeg] = useState<'disbursement' | 'repayment'>('disbursement');
  const [principal, setPrincipal] = useState<number>(25000);
  const [tenureMonths, setTenureMonths] = useState<number>(12);
  const [annualRate, setAnnualRate] = useState<number>(14);

  const illustrative = computeReducingEmi(principal, annualRate, tenureMonths);

  const flowSteps =
    flowLeg === 'disbursement'
      ? [
          {
            label: tp('1. Individual commitment'),
            title: tp('You select one borrower listing'),
            detail: tp('Review terms, affordability ratios, and risk disclosure. Up to ₹50,000 per borrower.'),
            attributed: false,
          },
          {
            label: tp('2. Planned escrow (T+1 rule)'),
            title: tp('Lenders’ Escrow Account (simulated)'),
            detail: tp('Once registered, to be held with a bank-promoted trustee (to be appointed); T+1 rule applies. Simulated in this sandbox.'),
            attributed: false,
          },
          {
            label: tp('3. Loan disbursement'),
            title: tp('Borrower bank account'),
            detail: tp('Will move directly with 1:1 double-entry recording and no pooling. Simulated in this sandbox.'),
            attributed: true,
          },
        ]
      : [
          {
            label: tp('1. Monthly instalment'),
            title: tp('Borrower bank account'),
            detail: tp('Scheduled principal + reducing-balance interest shown clearly in the loan schedule.'),
            attributed: false,
          },
          {
            label: tp('2. Planned escrow (T+1 rule)'),
            title: tp('Borrowers’ Escrow Account (simulated)'),
            detail: tp('Once registered, to be kept separate from Bankscart’s operating accounts with a trustee (to be appointed). Simulated in this sandbox.'),
            attributed: false,
          },
          {
            label: tp('3. Pro-rata settlement'),
            title: tp('Each committed lender’s account'),
            detail: tp('Will be attributed exact paise by commitment share, with full ledger audit statements. Simulated in this sandbox.'),
            attributed: true,
          },
        ];

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-2 sm:-inset-3 rounded-3xl bg-gradient-to-tr from-brand-500/20 via-sky-400/15 to-emerald-400/15 blur-2xl"
      />
      <div className="relative rounded-[20px] border border-slate-700/70 bg-gradient-to-br from-[#0a2239] via-[#0d3554] to-[#0b5563] text-white shadow-[var(--bkc-shadow-lg)] overflow-hidden">
        <div className="bg-white/[0.04] px-4 sm:px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)] shrink-0"
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
              {tp('Open ledger · Model A')}
            </span>
          </div>
          <div
            role="tablist"
            aria-label={tp('Preview mode')}
            className="inline-flex rounded-lg bg-[#071525] border border-white/15 p-0.5 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'escrow'}
              onClick={() => setPanel('escrow')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                panel === 'escrow'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {tp('Escrow flow')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'math'}
              onClick={() => setPanel('math')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer inline-flex items-center gap-1 ${
                panel === 'math'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              {tp('Borrower EMI example')}
            </button>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-4 lg:min-h-[568px]">
          {panel === 'escrow' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={flowLeg === 'disbursement'}
                  onClick={() => setFlowLeg('disbursement')}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer text-left ${
                    flowLeg === 'disbursement'
                      ? 'border-sky-400/60 bg-sky-400/15 text-white shadow-sm'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  {tp('Disbursement path')}
                </button>
                <button
                  type="button"
                  aria-pressed={flowLeg === 'repayment'}
                  onClick={() => setFlowLeg('repayment')}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer text-left ${
                    flowLeg === 'repayment'
                      ? 'border-sky-400/60 bg-sky-400/15 text-white shadow-sm'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  {tp('Repayment path')}
                </button>
              </div>

              <div className="space-y-2">
                {flowSteps.map((step, index) => (
                  <React.Fragment key={step.title}>
                    <div className="rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 transition-colors hover:bg-white/[0.09]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-sky-300">{step.label}</span>
                        {step.attributed && (
                          <span className="text-xs font-semibold text-emerald-300 bg-emerald-400/15 border border-emerald-400/25 px-2 py-0.5 rounded-full">
                            {tp('1:1 attributed')}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-white mt-0.5">{step.title}</p>
                      <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{step.detail}</p>
                    </div>
                    {index < flowSteps.length - 1 && (
                      <div className="flex justify-center" aria-hidden="true">
                        <ArrowDown className="w-3.5 h-3.5 text-sky-300/70" />
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>

              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-emerald-100">
                  {tp('Customer money held in Bankscart accounts')}
                </span>
                <span className="money text-base text-emerald-300 shrink-0">₹0</span>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">{tp('Commitment amount')}</span>
                    <span className="text-emerald-300 font-semibold">{tp('Within ₹50,000 limit')}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[10000, 25000, 50000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        aria-pressed={principal === amt}
                        onClick={() => setPrincipal(amt)}
                        className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer money ${
                          principal === amt
                            ? 'border-sky-400 bg-brand-500 text-white shadow-sm'
                            : 'border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        }`}
                      >
                        {formatInr(amt)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-200">{tp('Tenure (max 36 months)')}</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[6, 12, 24, 36].map((mo) => (
                        <button
                          key={mo}
                          type="button"
                          aria-pressed={tenureMonths === mo}
                          onClick={() => setTenureMonths(mo)}
                          className={`py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            tenureMonths === mo
                              ? 'border-sky-400 bg-sky-400/20 text-white'
                              : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white'
                          }`}
                        >
                          {tpv('{n}m', { n: mo })}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-200">{tp('Illustrative rate')}</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[12, 14, 16, 18].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          aria-pressed={annualRate === rate}
                          onClick={() => setAnnualRate(rate)}
                          className={`py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            annualRate === rate
                              ? 'border-sky-400 bg-sky-400/20 text-white'
                              : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white'
                          }`}
                        >
                          {rate}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/15 bg-black/25 p-4 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">{tp('Monthly reducing-balance EMI')}</span>
                    <span className="money text-2xl text-white">{formatInr(illustrative.emi)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-white/10 text-xs">
                    <div>
                      <span className="block text-slate-300">{tp('Total interest')}</span>
                      <span className="money text-sm text-sky-200">{formatInr(illustrative.totalInterest)}</span>
                    </div>
                    <div className="text-right">
                      <span className="block text-slate-300">{tp('Total scheduled')}</span>
                      <span className="money text-sm text-slate-100">{formatInr(illustrative.totalPayable)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-emerald-100">{tp('Single-borrower statutory cap')}</span>
                  <span className="money text-sm text-emerald-300 shrink-0">{tp('₹50,000 max')}</span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Illustrative borrower arithmetic only — not a quote, credit decision, or earnings calculator. P2P lending carries risk, including loss of principal.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PublicLandingView({
  setActiveTab,
  onStartOnboarding,
  openGrievance,
}: PublicLandingViewProps) {
  const { tp } = useI18n();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const launchOnboarding = (role?: 'BORROWER' | 'LENDER') => {
    if (onStartOnboarding) {
      onStartOnboarding(role);
    } else if (setActiveTab) {
      setActiveTab('onboarding_flow');
    }
  };

  const statLimits = [
    {
      figure: '₹50,000',
      label: tp('Single-borrower limit'),
      detail: tp('Maximum from one lender to any one borrower'),
      icon: <IndianRupee className="w-4 h-4 text-brand-700 dark:text-brand-300" aria-hidden="true" />,
      tint: 'bg-brand-50 dark:bg-brand-950/70 border-brand-200/70 dark:border-brand-800/60',
    },
    {
      figure: '₹10,00,000',
      label: tp('Borrower platform cap'),
      detail: tp('Maximum aggregate P2P borrowing across India'),
      icon: <Scale className="w-4 h-4 text-brand-700 dark:text-brand-300" aria-hidden="true" />,
      tint: 'bg-brand-50 dark:bg-brand-950/70 border-brand-200/70 dark:border-brand-800/60',
    },
    {
      figure: '₹50,00,000',
      label: tp('Lender aggregate cap'),
      detail: tp('Above ₹10 lakh requires CA net-worth certification'),
      icon: <Layers className="w-4 h-4 text-credit dark:text-emerald-300" aria-hidden="true" />,
      tint: 'bg-credit-soft dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/60',
    },
    {
      figure: tp('T+1 day'),
      label: tp('Escrow timing rule (planned)'),
      detail: tp('Once registered, funds must leave escrow within one working day'),
      icon: <Clock className="w-4 h-4 text-caution dark:text-amber-300" aria-hidden="true" />,
      tint: 'bg-caution-soft dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-800/60',
    },
  ];

  const borrowerSteps = [
    {
      t: tp('Verify who you are'),
      d: tp('Confirm your PAN, Aadhaar (through DigiLocker) and bank account.'),
    },
    {
      t: tp('Get reviewed and listed'),
      d: tp('Two people review your request: one recommends, another decides. Approved requests are listed for lenders.'),
    },
    {
      t: tp('Lenders choose to fund you'),
      d: tp('Each lender decides on their own and can put in up to ₹50,000. You see every commitment.'),
    },
    {
      t: tp('Receive the money and repay'),
      d: tp('Once registered, the loan will be paid from the lenders\' escrow account (trustee to be appointed) and you will repay monthly into the borrowers\' escrow account. In this sandbox, escrow movements are simulated.'),
    },
  ];

  const lenderSteps = [
    {
      t: tp('Verify who you are'),
      d: tp('Complete identity checks. To lend more than ₹10 lakh in total, add a chartered accountant\'s net-worth certificate.'),
    },
    {
      t: tp('Browse loans'),
      d: tp('See each borrower\'s request, purpose, rate, term and repayment capacity. Personal details stay private.'),
    },
    {
      t: tp('Choose and confirm'),
      d: tp('Pick the loans you want and confirm each one yourself, after reading the risk disclosure.'),
    },
    {
      t: tp('Get repaid monthly'),
      d: tp('Once registered, repayments will reach you from the borrowers\' escrow account (trustee to be appointed), with a statement for every rupee. In this sandbox, repayments are simulated.'),
    },
  ];

  const bankscartFacts = [
    {
      q: tp('Who picks the loan?'),
      bankscart: tp('You do. You read each listing and confirm each loan yourself before any money moves. There is no auto-invest.'),
    },
    {
      q: tp('Is my money pooled?'),
      bankscart: tp('No. Each commitment is yours, to one borrower, and is recorded individually in your statement.'),
    },
    {
      q: tp('How much in one borrower?'),
      bankscart: tp('At most ₹50,000 from you to any one borrower across all P2P platforms.'),
    },
    {
      q: tp('Are returns promised?'),
      bankscart: 'No. Loans are unsecured; there are no assured or promised returns, and loss of principal is possible.',
      legal: true,
    },
  ];

  const safeguards = [
    {
      tag: tp('Exposure caps'),
      icon: <Scale className="w-5 h-5" />,
      t: tp('Lending limits'),
      d: tp('₹50,000 per lender per borrower, ₹10 lakh per borrower and ₹50 lakh per lender across all P2P platforms.'),
    },
    {
      tag: tp('Planned escrow'),
      icon: <Landmark className="w-5 h-5" />,
      t: tp('Two escrow accounts (planned)'),
      d: tp('Once registered, separate accounts for lenders\' and borrowers\' money will be held with a bank-promoted trustee (to be appointed) under the T+1 rule. No escrow bank or trustee is appointed yet; movements are simulated in this sandbox.'),
    },
    {
      tag: tp('Dual control'),
      icon: <UserCheck className="w-5 h-5" />,
      t: tp('Two-person review'),
      d: tp('Identity and bank-account checks, then one person recommends and another decides before anything is listed.'),
    },
    {
      tag: tp('DPDP consent'),
      icon: <ShieldCheck className="w-5 h-5" />,
      t: tp('Your data, your consent'),
      d: tp('We record what you agreed to and why, and keep data only as long as the law requires (DPDP Act, 2023).'),
    },
  ];

  const faqs = [
    {
      q: tp('What is peer-to-peer (P2P) lending?'),
      a: tp('People with money to lend fund loans for people who want to borrow, through a platform regulated by the Reserve Bank of India. Bankscart is built for the RBI NBFC-P2P Directions, 2025, and is not yet registered with the RBI. Once registered, money will move through escrow accounts run by a bank-promoted trustee (to be appointed). In this sandbox, all payments and escrow flows are simulated.'),
    },
    {
      q: tp('What does "you choose every loan" mean?'),
      a: tp('Every lender looks at a borrower\'s listing and decides for themselves whether to fund it. Bankscart never matches lenders to loans automatically, never pools your money with others, and has no auto-invest.'),
    },
    {
      q: tp('How much can I lend or borrow?'),
      a: tp('One lender can put at most ₹50,000 into any single borrower. A borrower can owe at most ₹10 lakh across all P2P platforms. A lender can have at most ₹50 lakh lent across all P2P platforms; above ₹10 lakh you need a chartered accountant\'s certificate showing a net worth of at least ₹50 lakh. Loans run for up to 36 months.'),
    },
    {
      q: tp('Where does the money go?'),
      a: tp('Once registered, money will never enter Bankscart\'s own accounts: lenders will pay into the lenders\' escrow account (trustee to be appointed) to pay the borrower, and borrowers will repay into the borrowers\' escrow account to pay lenders, within one working day (T+1). No escrow bank or trustee is appointed yet; this sandbox simulates those flows with no real money.'),
    },
    {
      q: tp('Are returns guaranteed?'),
      a: 'No. P2P loans are unsecured. Bankscart does not guarantee your principal or any interest. If a borrower does not repay, you can lose some or all of the money you lent.',
      legal: true,
    },
  ];

  return (
    <div className="space-y-16 sm:space-y-20 pb-4">
      {/* 1. Hero — architectural dot-grid backdrop + balanced 12-column layout */}
      <section className="relative pt-2 sm:pt-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-4 sm:-inset-x-6 -top-8 bottom-0 ledger-grid-bg opacity-80 [mask-image:radial-gradient(ellipse_at_top,black_35%,transparent_80%)]"
        />
        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-7 space-y-6 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand" size="md">{tp('Model A — you choose every loan')}</Badge>
              <Badge variant="warning" size="md" dot>{tp('Sandbox preview')}</Badge>
            </div>

            <div className="space-y-4">
              <h1 className="text-3xl sm:text-5xl font-extrabold text-ink dark:text-white tracking-tight leading-[1.08] max-w-[19ch] [text-wrap:balance]">
                {tp('Lend and borrow directly,')}{' '}
                <span className="bg-gradient-to-r from-brand-700 via-brand-600 to-sky-600 dark:from-brand-400 dark:via-sky-400 dark:to-cyan-300 bg-clip-text text-transparent">
                  {tp('on terms you can see.')}
                </span>
              </h1>
              <p className="text-base sm:text-lg text-ink-soft dark:text-slate-300 leading-relaxed max-w-2xl">
                {tp('Bankscart provides transparent digital lending software for Model A peer-to-peer lending in India.')}{' '}
                {tp('Lenders review each borrower and decide on every loan themselves — nothing is invested automatically.')}{' '}
                {tp('Once registered, money will move only through escrow accounts run by a bank-promoted trustee (to be appointed); in this sandbox it is simulated and every rupee is recorded in a double-entry ledger.')}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <Button
                variant="brand"
                size="lg"
                rightIcon={<ArrowRight className="w-4 h-4" />}
                onClick={() => launchOnboarding('LENDER')}
                className="shadow-md shadow-brand-600/20"
              >
                {tp('Start lending')}
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={() => launchOnboarding('BORROWER')}
                className="bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm"
              >
                {tp('Apply for a loan')}
              </Button>
              <a
                href="/login"
                className="inline-flex items-center justify-center sm:justify-start gap-1 text-sm font-semibold text-brand-700 dark:text-brand-300 hover:underline sm:ml-2 px-2 py-2.5 min-h-[44px] rounded-lg"
              >
                {tp('Already registered? Sign in')}
              </a>
            </div>

            <div className="flex items-start gap-3 text-xs sm:text-sm text-amber-950 dark:text-amber-200 bg-white/90 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-900/60 border-l-4 border-l-caution rounded-xl px-4 py-3.5 max-w-2xl shadow-sm">
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-caution dark:text-amber-400" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>{tp('Preview environment.')}</strong>{' '}
                <LegalPhrase text={'Bankscart is not yet registered with the Reserve Bank of India and does not accept real money. Everything you do here is simulated. P2P lending carries risk, including loss of principal.'} />
              </p>
            </div>
          </div>

          <div className="lg:col-span-5">
            <OpenLedgerPreviewCard />
          </div>
        </div>
      </section>

      {/* 1b. Statutory limits ledger strip */}
      <section aria-label={tp('Platform limits at a glance')}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-rule dark:divide-slate-800 rounded-2xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden shadow-md shadow-brand-950/5">
          {statLimits.map((item) => (
            <div key={item.label} className="p-5 sm:p-6 space-y-2 hover:bg-paper/60 dark:hover:bg-slate-800/30 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <p className="money text-2xl sm:text-3xl text-ink dark:text-white">{item.figure}</p>
                <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${item.tint}`}>
                  {item.icon}
                </div>
              </div>
              <p className="text-sm font-semibold text-brand-700 dark:text-brand-400">{item.label}</p>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 px-1 text-xs text-ink-muted dark:text-slate-400">
          <span>{tp('Monthly book-level repayment, overdue and loss figures (sandbox simulation):')}</span>
          <Link
            href="/portfolio-performance"
            className="inline-flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-400 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {tp('View portfolio performance')}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* 2. How it works (borrower and lender journeys) */}
      <section id="how-it-works" className="space-y-6 scroll-mt-24">
        <div className="max-w-2xl">
          <span className="text-xs font-semibold text-brand-700 dark:text-brand-400">{tp('Clear workflow')}</span>
          <h2 className="text-2xl sm:text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">{tp('How it works')}</h2>
          <p className="text-sm sm:text-base text-ink-muted dark:text-slate-400 mt-1.5">
            {tp('Four steps on each side. Nothing happens without the person it affects saying yes.')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              title: tp('If you want to borrow'),
              subtitle: tp('Affordability review & planned escrow payout'),
              role: 'BORROWER' as const,
              cta: tp('Apply as a borrower'),
              badge: tp('Borrower path'),
              accentBar: 'from-brand-700 via-brand-600 to-sky-500',
              stepBg: 'bg-brand-50 dark:bg-brand-950/70 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800/70',
              ctaColor: 'text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300',
              badgeVariant: 'brand' as const,
              steps: borrowerSteps,
            },
            {
              title: tp('If you want to lend'),
              subtitle: tp('Direct loan selection & 1:1 repayment statements'),
              role: 'LENDER' as const,
              cta: tp('Start as a lender'),
              badge: tp('Lender path'),
              accentBar: 'from-emerald-600 via-credit to-teal-500',
              stepBg: 'bg-credit-soft dark:bg-emerald-950/70 text-credit dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
              ctaColor: 'text-credit dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300',
              badgeVariant: 'success' as const,
              steps: lenderSteps,
            },
          ].map((journey) => (
            <Card
              key={journey.role}
              className="border-rule dark:border-slate-800 flex flex-col justify-between overflow-hidden shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200"
            >
              <div>
                <div className={`h-1 bg-gradient-to-r ${journey.accentBar}`} aria-hidden="true" />
                <CardHeader className="p-6 pb-4 flex flex-row items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base sm:text-lg text-ink dark:text-slate-100">{journey.title}</CardTitle>
                    <CardDescription className="text-xs text-ink-muted dark:text-slate-400 mt-1">
                      {journey.subtitle}
                    </CardDescription>
                  </div>
                  <Badge variant={journey.badgeVariant} size="sm">{journey.badge}</Badge>
                </CardHeader>
                <CardContent className="p-6 pt-5">
                  <ol className="relative space-y-5">
                    {journey.steps.map((step, i) => (
                      <li key={step.t} className="relative flex gap-3.5">
                        {i < journey.steps.length - 1 && (
                          <span
                            aria-hidden="true"
                            className="absolute left-3.5 top-7 bottom-[-1.25rem] w-px bg-rule dark:bg-slate-800"
                          />
                        )}
                        <span
                          className={`relative z-10 w-7 h-7 rounded-full border font-semibold text-xs flex items-center justify-center shrink-0 ${journey.stepBg}`}
                          aria-hidden="true"
                        >
                          {i + 1}
                        </span>
                        <div className="space-y-0.5 pt-0.5">
                          <h3 className="text-sm font-semibold text-ink dark:text-slate-100">{step.t}</h3>
                          <p className="text-sm text-ink-muted dark:text-slate-400 leading-relaxed">{step.d}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </div>
              <div className="px-6 py-4 bg-paper/70 dark:bg-[#0B0F19]/50 border-t border-rule dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={() => launchOnboarding(journey.role)}
                  className={`inline-flex items-center gap-1.5 text-sm font-semibold transition-colors cursor-pointer ${journey.ctaColor}`}
                >
                  {journey.cta}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* 3. You choose every loan: factual Model A rules on Bankscart */}
      <section id="model-a" className="space-y-5 scroll-mt-24">
        <div className="max-w-2xl">
          <span className="text-xs font-semibold text-brand-700 dark:text-brand-400">{tp('Model A transparency')}</span>
          <h2 className="text-2xl sm:text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">
            {tp('You choose every loan')}
          </h2>
          <p className="text-sm sm:text-base text-ink-muted dark:text-slate-400 mt-1.5">
            {tp('Key facts about how Model A lending works on Bankscart. There is no auto-invest and no pooling of lenders\' money.')}
          </p>
        </div>

        {/* Mobile stacked factual cards */}
        <div className="md:hidden space-y-3">
          {bankscartFacts.map((row) => (
            <div
              key={row.q}
              className="rounded-2xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden shadow-sm"
            >
              <div className="h-0.5 bg-gradient-to-r from-brand-600 to-sky-500" aria-hidden="true" />
              <div className="px-4 py-3 bg-paper/70 dark:bg-[#0B0F19]/60 border-b border-rule dark:border-slate-800">
                <h3 className="text-sm font-semibold text-ink dark:text-slate-100">{row.q}</h3>
              </div>
              <div className="p-4 bg-brand-50/35 dark:bg-brand-950/20 space-y-1.5 text-sm">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 dark:text-brand-300">
                  <span className="w-5 h-5 rounded-full bg-credit-soft dark:bg-emerald-950/70 inline-flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-credit dark:text-emerald-400" aria-hidden="true" />
                  </span>
                  {tp('On Bankscart')}
                </span>
                <p className="text-ink dark:text-slate-200 leading-relaxed">{row.legal ? <LegalPhrase text={row.bankscart} /> : row.bankscart}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop factual table */}
        <div className="hidden md:block overflow-x-auto rounded-2xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] shadow-md shadow-brand-950/5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-rule dark:border-slate-800 bg-paper/70 dark:bg-[#0B0F19]/60">
                <th scope="col" className="px-6 py-4 font-semibold text-ink-muted dark:text-slate-400 w-[32%]">
                  <span className="sr-only">{tp('Question')}</span>
                  {tp('Key principle')}
                </th>
                <th scope="col" className="px-6 py-4 font-semibold text-brand-800 dark:text-brand-300 bg-brand-50/70 dark:bg-brand-950/35 border-t-2 border-t-brand-600 w-[68%]">
                  {tp('On Bankscart')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule dark:divide-slate-800/80">
              {bankscartFacts.map((row) => (
                <tr key={row.q} className="align-top">
                  <th scope="row" className="px-6 py-4 font-semibold text-ink dark:text-slate-100">
                    {row.q}
                  </th>
                  <td className="px-6 py-4 text-ink dark:text-slate-200 bg-brand-50/30 dark:bg-brand-950/15">
                    <div className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-credit-soft dark:bg-emerald-950/70 flex items-center justify-center shrink-0 mt-0.5">
                        <CheckCircle2 className="w-4 h-4 text-credit dark:text-emerald-400" aria-hidden="true" />
                      </span>
                      <span className="leading-relaxed">{row.legal ? <LegalPhrase text={row.bankscart} /> : row.bankscart}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <RulesDisclosure title={tp('Rules that apply (pending legal review of exact citations)')}>
          <p>
            <strong>{tp('Direct selection:')}</strong> {tp('Every lender chooses each loan themselves; automatic matching, pooling, and auto-invest sweeps aren\'t allowed.')}
          </p>
          <p>
            <strong>{tp('Exposure limits and tenure:')}</strong> {tp('Up to ₹50,000 per lender per borrower, ₹10 lakh total borrower debt, ₹50 lakh total lender exposure (with a CA net-worth certificate above ₹10 lakh), and a maximum tenure of 36 months.')}
          </p>
          <p>
            <strong>{tp('Risk disclosure:')}</strong> <LegalPhrase text={'P2P loans are unsecured. Neither the platform nor the RBI assures return of principal or interest.'} />
          </p>
          <p className="text-xs text-[var(--bkc-muted)]">
            {tp('Plain-language summary of the RBI NBFC-P2P Directions, 2025. Exact paragraph citations are pending legal review.')}
          </p>
        </RulesDisclosure>
      </section>

      {/* 4. Safeguards — rich Deep Ink institutional showcase band */}
      <section
        id="safeguards"
        className="scroll-mt-24 relative rounded-[20px] bg-gradient-to-br from-[#0a2239] via-[#0d3554] to-[#0b5563] text-white p-6 sm:p-10 shadow-[var(--bkc-shadow-lg)] border border-white/10 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-64 w-96 rounded-full bg-brand-500/15 blur-3xl"
        />
        <div className="relative space-y-6">
          <div className="max-w-2xl">
            <span className="text-xs font-semibold text-sky-300">{tp('Built-in controls')}</span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mt-1">{tp('Safeguards')}</h2>
            <p className="text-sm sm:text-base text-slate-300 mt-1.5">
              {tp('Limits and checks enforced on every borrower, lender, and rupee on the platform.')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {safeguards.map((c) => (
              <div
                key={c.t}
                className="rounded-2xl border border-white/10 bg-white/[0.06] hover:bg-white/[0.1] hover:border-sky-400/40 transition-all p-6 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-10 h-10 rounded-xl bg-sky-400/15 text-sky-300 border border-sky-400/25 flex items-center justify-center"
                    aria-hidden="true"
                  >
                    {c.icon}
                  </div>
                  <span className="text-xs font-medium text-sky-200/80">{c.tag}</span>
                </div>
                <h3 className="text-base font-semibold text-white">{c.t}</h3>
                <p className="text-sm text-slate-300 leading-relaxed">{c.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Frequently Asked Questions */}
      <section id="faq" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-4 space-y-4">
          <div>
            <span className="text-xs font-semibold text-brand-700 dark:text-brand-400">{tp('Plain answers')}</span>
            <h2 className="text-2xl sm:text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">
              {tp('Questions people ask')}
            </h2>
            <p className="text-sm text-ink-muted dark:text-slate-400 mt-1.5 leading-relaxed">
              {tp('Clear answers about statutory limits, planned escrow controls, and how Model A P2P lending is designed to work on Bankscart.')}
            </p>
          </div>
          {openGrievance && (
            <Card className="border-rule dark:border-slate-800 shadow-sm bg-white dark:bg-[#111827]">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-ink dark:text-slate-100">
                  <div className="w-8 h-8 rounded-lg bg-brand-50 dark:bg-brand-950/70 text-brand-600 dark:text-brand-300 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  </div>
                  {tp('Need help or want to report an issue?')}
                </div>
                <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                  {tp('File a complaint or check resolution timelines directly with our Grievance Redressal Officer queue.')}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={openGrievance} className="bg-paper/60 dark:bg-slate-900">
                    {tp('Open grievance form')}
                  </Button>
                  <Link
                    href="/help"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    {tp('Visit help centre')}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="lg:col-span-8 space-y-3">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={faq.q}
                className={`rounded-xl border transition-all bg-white dark:bg-[#111827] overflow-hidden ${
                  isOpen
                    ? 'border-brand-300 dark:border-brand-700/80 border-l-4 border-l-brand-600 shadow-sm'
                    : 'border-rule dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-3 p-4 sm:px-5 text-left text-sm sm:text-base font-semibold text-ink dark:text-slate-100 hover:bg-paper/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span>{faq.q}</span>
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${isOpen ? 'bg-brand-50 dark:bg-brand-950/70 text-brand-600 dark:text-brand-400' : 'bg-paper dark:bg-slate-800 text-ink-muted'}`}>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-5 pb-4 pt-3 text-sm text-ink-soft dark:text-slate-300 border-t border-rule/70 dark:border-slate-800/70 leading-relaxed">
                    {faq.legal ? <LegalPhrase text={faq.a} /> : faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Closing Sandbox CTA Band */}
      <section aria-label={tp('Get started')}>
        <div className="relative rounded-[20px] bg-gradient-to-r from-[#0a2239] via-[#0d4d6d] to-[#0a7380] text-white p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-[var(--bkc-shadow-lg)] overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20 [background-image:radial-gradient(rgba(255,255,255,0.4)_1px,transparent_1px)] [background-size:18px_18px]"
          />
          <div className="relative space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200">
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              {tp('Sandbox verification workflow')}
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              {tp('Ready to explore Bankscart as a lender or borrower?')}
            </h2>
            <p className="text-sm sm:text-base text-sky-100 leading-relaxed">
              {tp('Walk through consent, simulated identity checks, dual review, and direct loan commitments with synthetic sandbox funds.')}
            </p>
          </div>
          <div className="relative flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => launchOnboarding('LENDER')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-brand-50 text-brand-800 font-semibold text-sm sm:text-base px-5 py-3 min-h-[44px] shadow-md transition-colors cursor-pointer"
            >
              <span>{tp('Start lending')}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => launchOnboarding('BORROWER')}
              className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 hover:bg-white/20 text-white font-semibold text-sm sm:text-base px-5 py-3 min-h-[44px] backdrop-blur-sm transition-colors cursor-pointer"
            >
              {tp('Apply for a loan')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
