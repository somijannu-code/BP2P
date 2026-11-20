'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  Building,
  Scale,
  Users,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Layers,
  DollarSign,
  HelpCircle,
  TrendingUp,
  FileText,
  ChevronDown,
  Landmark,
  CreditCard,
  UserCheck
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/layout/PageHeader';

interface PublicLandingViewProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onSelectRole: (role: 'LENDER' | 'BORROWER' | 'ADMIN' | 'PUBLIC') => void;
}

export function PublicLandingView({
  activeTab,
  setActiveTab,
  onSelectRole,
}: PublicLandingViewProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const faqs = [
    {
      q: 'What is Peer-to-Peer (P2P) Lending under RBI regulations?',
      a: 'P2P lending is an RBI-regulated financial marketplace model governed by the NBFC-P2P Directions, 2025. It enables individual and institutional lenders to directly fund vetted borrower loan applications without traditional commercial bank intermediation, operating through bank-trustee supervised escrow accounts.',
    },
    {
      q: 'What is the Model A operating architecture?',
      a: 'Under Model A, all loan commitments require explicit, manual matching where the lender affirmatively selects the individual borrower listing and approves the recipient prior to disbursement (RBI Paragraph 34). Automated investment pooling, algorithmic auto-invest sweeps, and blind peer portfolios are strictly prohibited.',
    },
    {
      q: 'What are the statutory exposure limits across P2P platforms?',
      a: 'Under Chapter III (Prudential Norms) of the RBI Master Direction 2025: (1) Single lender to same borrower exposure cannot exceed ₹50,000 (Paragraph 28); (2) Aggregate borrower borrowing across all P2P platforms is capped at ₹10,00,000 (Paragraph 27); (3) Aggregate lender exposure is capped at ₹50,00,000 with mandatory CA Net Worth certification required for investments over ₹10,00,000 (Paragraph 26); (4) Maximum loan tenure cannot exceed 36 months (Paragraph 29).',
    },
    {
      q: 'How are lender and borrower funds secured and escrowed?',
      a: 'Funds never pass through platform company accounts. Funds are segregated into two distinct bank-trustee supervised escrow accounts: Escrow 1 receives lender funds and disburses directly to approved borrowers; Escrow 2 collects repayments from borrowers and remits proceeds directly to lenders.',
    },
    {
      q: 'Are returns guaranteed or capital assured?',
      a: 'No. Under Paragraph 46 of the RBI Fair Practices Code, peer-to-peer lending is strictly unsecured. The platform does not guarantee principal recovery or interest returns. In the event of borrower default, lenders face the risk of total loss of principal.',
    },
  ];

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* 1. Hero Section */}
      <section className="p-8 sm:p-10 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand" size="md">
            Model A Manual Marketplace
          </Badge>
          <Badge variant="warning" size="md" dot>
            Sandbox Evaluation Testbed
          </Badge>
        </div>

        <div className="space-y-3 max-w-3xl">
          <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight leading-tight">
            Institutional Indian P2P Lending & Marketplace Infrastructure
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            Bankscart provides transparent digital lending software infrastructure engineered for alignment with the technical and accounting specifications of the Reserve Bank of India NBFC-P2P Directions, 2025. Featuring explicit individual lender selection, double-entry financial ledger accounting, and trustee-supervised dual escrow controls.
          </p>
        </div>

        {/* Quick Launchpad Buttons */}
        <div className="pt-2 flex flex-wrap items-center gap-3">
          <Button
            variant="brand"
            size="lg"
            rightIcon={<ArrowRight className="w-4 h-4" />}
            onClick={() => setActiveTab('onboarding_flow')}
          >
            Get Started (Customer Onboarding)
          </Button>
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              onSelectRole('LENDER');
              setActiveTab('marketplace');
            }}
          >
            Explore Marketplace (Lender)
          </Button>
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              onSelectRole('BORROWER');
              setActiveTab('borrower_overview');
            }}
          >
            Borrower Portal
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              onSelectRole('ADMIN');
              setActiveTab('operations');
            }}
          >
            Operations & Compliance Hub
          </Button>
        </div>
      </section>

      {/* Onboarding Callout Card */}
      <section className="p-6 rounded-xl bg-gradient-to-r from-brand-50 to-blue-50 dark:from-brand-950/30 dark:to-slate-900 border border-brand-200 dark:border-brand-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-brand-600 dark:text-brand-400" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Start Your Bankscart Journey
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
            Choose your role to get started: Apply for personal or SME funding as a Retail Borrower, or manually evaluate individual vetted credit profiles as a Retail Lender under Model A.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="brand"
            size="md"
            onClick={() => setActiveTab('onboarding_flow')}
            rightIcon={<ArrowRight className="w-4 h-4" />}
          >
            Begin Onboarding
          </Button>
        </div>
      </section>

      {/* 2. Model A vs Prohibited Auto-Invest Comparison Table */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Model A Architecture vs Prohibited Auto-Invest Schemes
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Understanding the legal framework governing transparent manual marketplace operations.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F19]/60">
                <th className="px-4 py-3 font-semibold text-slate-600 dark:text-slate-400">Architectural Attribute</th>
                <th className="px-4 py-3 font-semibold text-brand-700 dark:text-brand-400">Bankscart (Model A Enforced)</th>
                <th className="px-4 py-3 font-semibold text-rose-700 dark:text-rose-400">Prohibited Auto-Invest (FMPP)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              <tr>
                <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">Matching Mechanism</td>
                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                  Manual marketplace inspection with affirmative lender approval before disbursement (Paragraph 34).
                </td>
                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                  Algorithmic matching, automatic diversification sweeps, blind portfolio pooling.
                </td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">Risk Disclosure</td>
                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                  Explicit affirmative declaration of unsecured risk & potential loss of principal (Paragraph 46).
                </td>
                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                  Promoted as assured-return or fixed-tenure deposit equivalent.
                </td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">Regulatory Standing</td>
                <td className="px-4 py-3 text-emerald-600 dark:text-emerald-400 font-semibold">
                  100% Permitted under RBI NBFC-P2P Directions, 2025.
                </td>
                <td className="px-4 py-3 text-rose-600 dark:text-rose-400 font-semibold">
                  Prohibited by RBI Directions (HTTP 403 Barrier).
                </td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">Concentration Cap</td>
                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                  Hardcoded ₹50,000 maximum per single borrower (Paragraph 28).
                </td>
                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                  Hidden pooling across uninspected loan tranches.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Four Core Institutional Pillars */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="space-y-2 p-5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-brand-600 dark:text-brand-400 flex items-center justify-center">
              <Scale className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Prudential Exposure Caps</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Enforces ₹50k single-borrower limit, ₹50L lender limit, and ₹10L borrower borrowing cap under Paragraphs 26–30.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Landmark className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Dual Escrow Control</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Segregated Escrow 1 (Lenders) and Escrow 2 (Borrowers) operated strictly by an independent bank trustee.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Rigorous Underwriting</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Automated bureau evaluation, bank penny-drop, DigiLocker verification, and maker-checker credit review.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">DPDP Privacy Ledger</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Itemized purpose-by-purpose consent records and statutory data retention schedules under DPDP Act, 2023.
            </p>
          </CardContent>
        </Card>
      </section>

      {/* 4. How It Works (Borrower & Lender Journeys) */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            How P2P Lending Works
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Transparent two-sided marketplace journeys under RBI guidelines.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Borrower Flow */}
          <Card>
            <CardHeader>
              <CardTitle>Borrower Journey</CardTitle>
              <CardDescription>From application to disbursal and flexible repayments</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">1</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">KYC & Digital Onboarding</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">PAN verification, DigiLocker Aadhaar e-KYC, and penny-drop bank account validation.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">2</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Credit Appraisal & Listing</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Automated underwriting evaluates CIBIL score, FOIR, and assigns risk grade (A to D) for marketplace listing.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">3</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Marketplace Funding</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Lenders manually inspect listing and commit slices up to ₹50,000 each until 100% funded.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">4</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Disbursement & Repayment</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Funds disburse from Escrow 1. Borrower repays monthly EMIs into Escrow 2 via NACH/e-Mandate.</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Lender Flow */}
          <Card>
            <CardHeader>
              <CardTitle>Lender / Investor Journey</CardTitle>
              <CardDescription>Curating individual loans with transparent risk disclosures</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">1</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Registration & CA Net Worth Certification</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Complete e-KYC. Investors lending over ₹10 Lakhs submit practicing CA Net Worth certificate (min ₹50L).</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">2</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Manual Marketplace Discovery</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Inspect anonymized borrower profiles, credit grade, interest rate, tenure, and repayment capacity.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">3</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Affirmative Consent & Commitment</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Explicitly approve recipient under Paragraph 34 and sign Fair Practices risk disclosure under Paragraph 46.</p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0">4</span>
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Monthly Returns Servicing</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Principal and interest recovered monthly via Escrow 2 with full subledger accounting and statements.</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 5. Frequently Asked Questions Accordion */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Frequently Asked Questions
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Clear institutional answers regarding platform operations and regulatory boundaries.
          </p>
        </div>

        <div className="space-y-2">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between p-4 text-left text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ml-2 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/60 leading-relaxed">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
