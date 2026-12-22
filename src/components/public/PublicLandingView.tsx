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
  Ban,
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
            label: '1. Individual commitment',
            title: 'You select one borrower listing',
            detail: 'Review terms, affordability ratios, and risk disclosure. Up to ₹50,000 per borrower.',
            attributed: false,
          },
          {
            label: '2. Trustee escrow (T+1 day)',
            title: 'Lenders’ Escrow Account',
            detail: 'Held with an independent bank trustee — funds must move within 1 working day.',
            attributed: false,
          },
          {
            label: '3. Loan disbursement',
            title: 'Borrower bank account',
            detail: 'Recorded 1:1 in a double-entry ledger with zero pooling or platform custody.',
            attributed: true,
          },
        ]
      : [
          {
            label: '1. Monthly instalment',
            title: 'Borrower bank account',
            detail: 'Scheduled principal + reducing-balance interest shown clearly in the loan schedule.',
            attributed: false,
          },
          {
            label: '2. Trustee escrow (T+1 day)',
            title: 'Borrowers’ Escrow Account',
            detail: 'Ring-fenced from Bankscart’s operating accounts; cleared within 1 working day.',
            attributed: false,
          },
          {
            label: '3. Pro-rata settlement',
            title: 'Each committed lender’s account',
            detail: 'Attributed exact paise by commitment share, with full ledger audit statements.',
            attributed: true,
          },
        ];

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-2 sm:-inset-3 rounded-3xl bg-gradient-to-tr from-brand-500/20 via-sky-400/15 to-emerald-400/15 blur-2xl"
      />
      <div className="relative rounded-2xl border border-slate-700/70 dark:border-slate-700/80 bg-gradient-to-b from-[#0e2a47] via-[#0b223b] to-[#08192c] text-white shadow-2xl shadow-brand-950/20 overflow-hidden">
        <div className="bg-white/[0.04] px-4 sm:px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)] shrink-0"
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
              Open ledger · Model A
            </span>
          </div>
          <div
            role="tablist"
            aria-label="Preview mode"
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
              Escrow flow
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
              EMI math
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
                  Disbursement path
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
                  Repayment path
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
                            1:1 attributed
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
                  Platform operating account balance held
                </span>
                <span className="money text-base text-emerald-300 shrink-0">₹0</span>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">Commitment amount</span>
                    <span className="text-emerald-300 font-semibold">Within ₹50,000 limit</span>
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
                    <span className="block text-xs font-semibold text-slate-200">Tenure (max 36m)</span>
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
                          {mo}m
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-200">Illustrative rate</span>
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
                    <span className="text-xs font-medium text-slate-300">Monthly reducing-balance EMI</span>
                    <span className="money text-2xl text-white">{formatInr(illustrative.emi)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-white/10 text-xs">
                    <div>
                      <span className="block text-slate-300">Total interest</span>
                      <span className="money text-sm text-sky-200">{formatInr(illustrative.totalInterest)}</span>
                    </div>
                    <div className="text-right">
                      <span className="block text-slate-300">Total scheduled</span>
                      <span className="money text-sm text-slate-100">{formatInr(illustrative.totalPayable)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-emerald-100">Single-borrower statutory cap</span>
                  <span className="money text-sm text-emerald-300 shrink-0">₹50,000 max</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Illustrative arithmetic only — not a quote, credit decision, or assured return. Unsecured P2P loans carry risk of principal loss.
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
      label: 'Single-borrower limit',
      detail: 'Maximum from one lender to any one borrower',
      icon: <IndianRupee className="w-4 h-4 text-brand-700 dark:text-brand-300" aria-hidden="true" />,
      tint: 'bg-brand-50 dark:bg-brand-950/70 border-brand-200/70 dark:border-brand-800/60',
    },
    {
      figure: '₹10,00,000',
      label: 'Borrower platform cap',
      detail: 'Maximum aggregate P2P borrowing across India',
      icon: <Scale className="w-4 h-4 text-brand-700 dark:text-brand-300" aria-hidden="true" />,
      tint: 'bg-brand-50 dark:bg-brand-950/70 border-brand-200/70 dark:border-brand-800/60',
    },
    {
      figure: '₹50,00,000',
      label: 'Lender aggregate cap',
      detail: 'Above ₹10 lakh requires CA net-worth certification',
      icon: <Layers className="w-4 h-4 text-credit dark:text-emerald-300" aria-hidden="true" />,
      tint: 'bg-credit-soft dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/60',
    },
    {
      figure: 'T+1 day',
      label: 'Trustee escrow rule',
      detail: 'Max one working day before funds clear escrow',
      icon: <Clock className="w-4 h-4 text-caution dark:text-amber-300" aria-hidden="true" />,
      tint: 'bg-caution-soft dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-800/60',
    },
  ];

  const borrowerSteps = [
    {
      t: 'Verify who you are',
      d: 'Confirm your PAN, Aadhaar (through DigiLocker) and bank account.',
    },
    {
      t: 'Get reviewed and listed',
      d: 'Two people review your request: one recommends, another decides. Approved requests are listed for lenders.',
    },
    {
      t: 'Lenders choose to fund you',
      d: 'Each lender decides on their own and can put in up to ₹50,000. You see every commitment.',
    },
    {
      t: 'Receive the money and repay',
      d: "The loan is paid from the lenders' escrow account. You repay monthly into the borrowers' escrow account.",
    },
  ];

  const lenderSteps = [
    {
      t: 'Verify who you are',
      d: "Complete identity checks. To lend more than ₹10 lakh in total, add a chartered accountant's net-worth certificate.",
    },
    {
      t: 'Browse loans',
      d: "See each borrower's request, purpose, rate, term and repayment capacity. Personal details stay private.",
    },
    {
      t: 'Choose and confirm',
      d: 'Pick the loans you want and confirm each one yourself, after reading the risk disclosure.',
    },
    {
      t: 'Get repaid monthly',
      d: "Repayments reach you from the borrowers' escrow account, with a statement for every rupee.",
    },
  ];

  const comparisonRows = [
    {
      q: 'Who picks the loan?',
      bankscart: 'You do. You read each listing and confirm each loan yourself before any money moves.',
      autoInvest: 'An algorithm spreads your money across loans you never see.',
    },
    {
      q: 'Is my money pooled?',
      bankscart: 'No. Each commitment is yours, to one borrower, and shown in your statement.',
      autoInvest: 'Money is pooled across loan slices you cannot inspect.',
    },
    {
      q: 'How much in one borrower?',
      bankscart: 'At most ₹50,000 from you to any one borrower.',
      autoInvest: 'Concentration is hidden inside the pool.',
    },
    {
      q: 'Are returns promised?',
      bankscart: 'No. You confirm that you understand the loan is unsecured and you can lose principal.',
      autoInvest: 'Often sold like a fixed deposit with an assured return.',
    },
  ];

  const safeguards = [
    {
      tag: 'Exposure caps',
      icon: <Scale className="w-5 h-5" />,
      t: 'Lending limits',
      d: '₹50,000 per lender per borrower, ₹10 lakh per borrower and ₹50 lakh per lender across all P2P platforms.',
    },
    {
      tag: 'Escrow custody',
      icon: <Landmark className="w-5 h-5" />,
      t: 'Two escrow accounts',
      d: "Separate accounts for lenders' and borrowers' money, to be held with an independent bank trustee. Money leaves escrow within one working day.",
    },
    {
      tag: 'Dual control',
      icon: <UserCheck className="w-5 h-5" />,
      t: 'Two-person review',
      d: 'Identity and bank-account checks, then one person recommends and another decides before anything is listed.',
    },
    {
      tag: 'DPDP consent',
      icon: <ShieldCheck className="w-5 h-5" />,
      t: 'Your data, your consent',
      d: 'We record what you agreed to and why, and keep data only as long as the law requires (DPDP Act, 2023).',
    },
  ];

  const faqs = [
    {
      q: 'What is peer-to-peer (P2P) lending?',
      a: 'People with money to lend fund loans for people who want to borrow, through a platform regulated by the Reserve Bank of India. Bankscart is built for the RBI NBFC-P2P Directions, 2025. No bank sits in the middle: money moves through escrow accounts held with a bank trustee.',
    },
    {
      q: 'What does "you choose every loan" mean?',
      a: "Every lender looks at a borrower's listing and decides for themselves whether to fund it. Bankscart never matches lenders to loans automatically, never pools your money with others, and has no auto-invest.",
    },
    {
      q: 'How much can I lend or borrow?',
      a: "One lender can put at most ₹50,000 into any single borrower. A borrower can owe at most ₹10 lakh across all P2P platforms. A lender can have at most ₹50 lakh lent across all P2P platforms; above ₹10 lakh you need a chartered accountant's certificate showing a net worth of at least ₹50 lakh. Loans run for up to 36 months.",
    },
    {
      q: 'Where does the money go?',
      a: "Never into Bankscart's own accounts. Lenders pay into the lenders' escrow account, which pays the borrower. Borrowers repay into the borrowers' escrow account, which pays the lenders. Money must leave escrow within one working day.",
    },
    {
      q: 'Are returns guaranteed?',
      a: 'No. P2P loans are unsecured. Bankscart does not guarantee your principal or any interest. If a borrower does not repay, you can lose some or all of the money you lent.',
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
              <Badge variant="brand" size="md">Model A — you choose every loan</Badge>
              <Badge variant="warning" size="md" dot>Sandbox preview</Badge>
            </div>

            <div className="space-y-4">
              <h1 className="text-3xl sm:text-5xl font-extrabold text-ink dark:text-white tracking-tight leading-[1.08] max-w-[19ch] [text-wrap:balance]">
                Lend and borrow directly,{' '}
                <span className="bg-gradient-to-r from-brand-700 via-brand-600 to-sky-600 dark:from-brand-400 dark:via-sky-400 dark:to-cyan-300 bg-clip-text text-transparent">
                  on terms you can see.
                </span>
              </h1>
              <p className="text-base sm:text-lg text-ink-soft dark:text-slate-300 leading-relaxed max-w-2xl">
                Bankscart provides transparent digital lending between individual lenders and borrowers in India.
                Lenders review each borrower and decide on every loan themselves — nothing is invested automatically.
                Money moves only through escrow accounts, and every rupee is recorded in a double-entry ledger.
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
                Start lending
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={() => launchOnboarding('BORROWER')}
                className="bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm"
              >
                Apply for a loan
              </Button>
              <a
                href="/login"
                className="inline-flex items-center justify-center sm:justify-start gap-1 text-sm font-semibold text-brand-700 dark:text-brand-300 hover:underline sm:ml-2 px-2 py-2.5 min-h-[44px] rounded-lg"
              >
                Already registered? Sign in
              </a>
            </div>

            <div className="flex items-start gap-3 text-xs sm:text-sm text-amber-950 dark:text-amber-200 bg-white/90 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-900/60 border-l-4 border-l-caution rounded-xl px-4 py-3.5 max-w-2xl shadow-sm">
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-caution dark:text-amber-400" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>Preview environment.</strong> Bankscart is not yet registered with the Reserve Bank of India and does not accept real money.
                Everything you do here is simulated. P2P lending carries risk, including loss of principal.
              </p>
            </div>
          </div>

          <div className="lg:col-span-5">
            <OpenLedgerPreviewCard />
          </div>
        </div>
      </section>

      {/* 1b. Statutory limits ledger strip */}
      <section aria-label="Platform limits at a glance">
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
          <span>Monthly book-level repayment, overdue and loss figures (sandbox simulation):</span>
          <Link
            href="/portfolio-performance"
            className="inline-flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-400 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            View portfolio performance
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* 2. How it works (borrower and lender journeys) */}
      <section id="how-it-works" className="space-y-6 scroll-mt-24">
        <div className="max-w-2xl">
          <span className="text-xs font-semibold text-brand-700 dark:text-brand-400">Clear workflow</span>
          <h2 className="text-2xl sm:text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">How it works</h2>
          <p className="text-sm sm:text-base text-ink-muted dark:text-slate-400 mt-1.5">
            Four steps on each side. Nothing happens without the person it affects saying yes.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              title: 'If you want to borrow',
              subtitle: 'Clear affordability review & escrow payout',
              role: 'BORROWER' as const,
              cta: 'Apply as a borrower',
              badge: 'Borrower path',
              accentBar: 'from-brand-700 via-brand-600 to-sky-500',
              stepBg: 'bg-brand-50 dark:bg-brand-950/70 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800/70',
              ctaColor: 'text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300',
              badgeVariant: 'brand' as const,
              steps: borrowerSteps,
            },
            {
              title: 'If you want to lend',
              subtitle: 'Direct loan selection & 1:1 repayment statements',
              role: 'LENDER' as const,
              cta: 'Start as a lender',
              badge: 'Lender path',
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

      {/* 3. You choose every loan: Bankscart vs auto-invest (not offered) */}
      <section id="model-a" className="space-y-5 scroll-mt-24">
        <div className="max-w-2xl">
          <span className="text-xs font-semibold text-brand-700 dark:text-brand-400">Model A transparency</span>
          <h2 className="text-2xl sm:text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">
            You choose every loan
          </h2>
          <p className="text-sm sm:text-base text-ink-muted dark:text-slate-400 mt-1.5">
            Some platforms invest your money for you. The RBI does not allow that, and Bankscart does not offer it.
          </p>
        </div>

        {/* Mobile stacked comparison cards */}
        <div className="md:hidden space-y-3">
          {comparisonRows.map((row) => (
            <div
              key={row.q}
              className="rounded-2xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden shadow-sm"
            >
              <div className="h-0.5 bg-gradient-to-r from-brand-600 to-sky-500" aria-hidden="true" />
              <div className="px-4 py-3 bg-paper/70 dark:bg-[#0B0F19]/60 border-b border-rule dark:border-slate-800">
                <h3 className="text-sm font-semibold text-ink dark:text-slate-100">{row.q}</h3>
              </div>
              <div className="divide-y divide-rule dark:divide-slate-800/80 text-sm">
                <div className="p-4 bg-brand-50/35 dark:bg-brand-950/20 space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 dark:text-brand-300">
                    <span className="w-5 h-5 rounded-full bg-credit-soft dark:bg-emerald-950/70 inline-flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-credit dark:text-emerald-400" aria-hidden="true" />
                    </span>
                    On Bankscart
                  </span>
                  <p className="text-ink dark:text-slate-200 leading-relaxed">{row.bankscart}</p>
                </div>
                <div className="p-4 space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-debit dark:text-rose-400">
                    <span className="w-5 h-5 rounded-full bg-debit-soft dark:bg-rose-950/60 inline-flex items-center justify-center shrink-0">
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    Auto-invest (not allowed, not offered)
                  </span>
                  <p className="text-ink-muted dark:text-slate-400 leading-relaxed">{row.autoInvest}</p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop comparison table */}
        <div className="hidden md:block overflow-x-auto rounded-2xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] shadow-md shadow-brand-950/5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-rule dark:border-slate-800 bg-paper/70 dark:bg-[#0B0F19]/60">
                <th scope="col" className="px-6 py-4 font-semibold text-ink-muted dark:text-slate-400 w-[26%]">
                  <span className="sr-only">Question</span>
                  Key principle
                </th>
                <th scope="col" className="px-6 py-4 font-semibold text-brand-800 dark:text-brand-300 bg-brand-50/70 dark:bg-brand-950/35 border-t-2 border-t-brand-600 w-[37%]">
                  On Bankscart
                </th>
                <th scope="col" className="px-6 py-4 font-semibold text-debit dark:text-rose-400 w-[37%]">
                  Auto-invest (not allowed, not offered)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule dark:divide-slate-800/80">
              {comparisonRows.map((row) => (
                <tr key={row.q} className="align-top">
                  <th scope="row" className="px-6 py-4 font-semibold text-ink dark:text-slate-100">
                    {row.q}
                  </th>
                  <td className="px-6 py-4 text-ink dark:text-slate-200 bg-brand-50/30 dark:bg-brand-950/15">
                    <div className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-credit-soft dark:bg-emerald-950/70 flex items-center justify-center shrink-0 mt-0.5">
                        <CheckCircle2 className="w-4 h-4 text-credit dark:text-emerald-400" aria-hidden="true" />
                      </span>
                      <span className="leading-relaxed">{row.bankscart}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-ink-muted dark:text-slate-400">
                    <div className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-debit-soft dark:bg-rose-950/60 flex items-center justify-center shrink-0 mt-0.5">
                        <Ban className="w-4 h-4 text-debit dark:text-rose-400" aria-hidden="true" />
                      </span>
                      <span className="leading-relaxed">{row.autoInvest}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <RulesDisclosure title="Rules referred to: RBI NBFC-P2P Directions, 2025">
          <p>
            <strong>Paragraph 34 (Direct selection):</strong> Every lender explicitly selects and approves each borrower loan. Automated matching, pools, and auto-invest sweeps are prohibited.
          </p>
          <p>
            <strong>Paragraphs 26–29 (Exposure limits & tenure):</strong> Maximum ₹50,000 per lender per borrower, ₹10 lakh total borrower debt, ₹50 lakh total lender exposure (with CA net-worth certification above ₹10 lakh), and 36 months max tenure.
          </p>
          <p>
            <strong>Paragraph 46 (Risk disclosure):</strong> P2P loans are unsecured. Neither the platform nor RBI assures return of principal or interest.
          </p>
        </RulesDisclosure>
      </section>

      {/* 4. Safeguards — rich Deep Ink institutional showcase band */}
      <section
        id="safeguards"
        className="scroll-mt-24 relative rounded-3xl bg-gradient-to-br from-[#0e2a47] via-[#0b2138] to-[#071628] text-white p-6 sm:p-10 shadow-xl shadow-brand-950/15 border border-slate-800/80 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-64 w-96 rounded-full bg-brand-500/15 blur-3xl"
        />
        <div className="relative space-y-6">
          <div className="max-w-2xl">
            <span className="text-xs font-semibold text-sky-300">Built-in controls</span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mt-1">Safeguards</h2>
            <p className="text-sm sm:text-base text-slate-300 mt-1.5">
              Limits and checks enforced on every borrower, lender, and rupee on the platform.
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
            <span className="text-xs font-semibold text-brand-700 dark:text-brand-400">Plain answers</span>
            <h2 className="text-2xl sm:text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">
              Questions people ask
            </h2>
            <p className="text-sm text-ink-muted dark:text-slate-400 mt-1.5 leading-relaxed">
              Clear answers about statutory limits, trustee escrow custody, and how Model A P2P lending works on Bankscart.
            </p>
          </div>
          {openGrievance && (
            <Card className="border-rule dark:border-slate-800 shadow-sm bg-white dark:bg-[#111827]">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-ink dark:text-slate-100">
                  <div className="w-8 h-8 rounded-lg bg-brand-50 dark:bg-brand-950/70 text-brand-600 dark:text-brand-300 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  </div>
                  Need help or want to report an issue?
                </div>
                <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                  File a complaint or check resolution timelines directly with our Grievance Redressal Officer queue.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={openGrievance} className="bg-paper/60 dark:bg-slate-900">
                    Open grievance form
                  </Button>
                  <Link
                    href="/help"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    Visit help centre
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
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Closing Sandbox CTA Band */}
      <section aria-label="Get started">
        <div className="relative rounded-3xl bg-gradient-to-r from-[#0e2a47] via-brand-700 to-brand-600 text-white p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-xl shadow-brand-950/15 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20 [background-image:radial-gradient(rgba(255,255,255,0.4)_1px,transparent_1px)] [background-size:18px_18px]"
          />
          <div className="relative space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200">
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              Sandbox verification workflow
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Ready to explore Bankscart as a lender or borrower?
            </h2>
            <p className="text-sm sm:text-base text-sky-100 leading-relaxed">
              Walk through consent, simulated identity checks, dual review, and direct loan commitments with synthetic sandbox funds.
            </p>
          </div>
          <div className="relative flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => launchOnboarding('LENDER')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-brand-50 text-brand-800 font-semibold text-sm sm:text-base px-5 py-3 min-h-[44px] shadow-md transition-colors cursor-pointer"
            >
              <span>Start lending</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => launchOnboarding('BORROWER')}
              className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 hover:bg-white/20 text-white font-semibold text-sm sm:text-base px-5 py-3 min-h-[44px] backdrop-blur-sm transition-colors cursor-pointer"
            >
              Apply for a loan
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
