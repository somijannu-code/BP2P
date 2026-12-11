'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  Scale,
  ArrowRight,
  ChevronDown,
  Landmark,
  UserCheck,
  ShieldAlert,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface PublicLandingViewProps {
  setActiveTab: (tab: string) => void;
}

export function PublicLandingView({ setActiveTab }: PublicLandingViewProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const faqs = [
    {
      q: 'What is peer-to-peer (P2P) lending?',
      a: 'People with money to lend fund loans for people who want to borrow, through a platform regulated by the Reserve Bank of India. Bankscart is built for the RBI NBFC-P2P Directions, 2025. No bank sits in the middle: money moves through escrow accounts held with a bank trustee.',
    },
    {
      q: 'What does "you choose every loan" mean?',
      a: 'Every lender looks at a borrower\'s listing and decides for themselves whether to fund it. Bankscart never matches lenders to loans automatically, never pools your money with others, and has no auto-invest.',
    },
    {
      q: 'How much can I lend or borrow?',
      a: 'One lender can put at most ₹50,000 into any single borrower. A borrower can owe at most ₹10 lakh across all P2P platforms. A lender can have at most ₹50 lakh lent across all P2P platforms; above ₹10 lakh you need a chartered accountant\'s certificate showing a net worth of at least ₹50 lakh. Loans run for up to 36 months.',
    },
    {
      q: 'Where does the money go?',
      a: 'Never into Bankscart\'s own accounts. Lenders pay into the lenders\' escrow account, which pays the borrower. Borrowers repay into the borrowers\' escrow account, which pays the lenders. Money must leave escrow within one working day.',
    },
    {
      q: 'Are returns guaranteed?',
      a: 'No. P2P loans are unsecured. Bankscart does not guarantee your principal or any interest. If a borrower does not repay, you can lose some or all of the money you lent.',
    },
  ];

  return (
    <div className="space-y-14">
      {/* 1. Hero */}
      <section className="pt-4 sm:pt-8 pb-2 space-y-7">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand" size="md">Model A — you choose every loan</Badge>
          <Badge variant="warning" size="md" dot>Sandbox preview</Badge>
        </div>
        <div className="space-y-4 max-w-3xl">
          <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.1]">
            Lend and borrow directly, on terms you can see.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
            Bankscart provides transparent digital lending between individual lenders and borrowers in India.
            Lenders review each borrower and decide on every loan themselves — nothing is invested automatically.
            Money moves only through escrow accounts, and every rupee is recorded in a double-entry ledger.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <Button variant="brand" size="lg" rightIcon={<ArrowRight className="w-4 h-4" />} onClick={() => setActiveTab('onboarding_flow')}>
            Start lending
          </Button>
          <Button variant="outline" size="lg" onClick={() => setActiveTab('onboarding_flow')}>
            Apply for a loan
          </Button>
          <a href="/login" className="text-sm font-semibold text-brand-700 dark:text-brand-300 hover:underline sm:ml-2 px-1 py-2">
            Already registered? Sign in
          </a>
        </div>
        <p className="flex items-start gap-2 text-xs sm:text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3 py-2.5 max-w-3xl">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            <strong>Preview environment.</strong> Bankscart is not yet registered with the Reserve Bank of India and does not accept real money.
            Everything you do here is simulated. P2P lending carries risk, including loss of principal.
          </span>
        </p>
      </section>

      {/* 2. How it works (borrower and lender journeys) */}
      <section id="how-it-works" className="space-y-4 scroll-mt-24">
        <div>
          <h2 className="text-2xl font-semibold text-ink dark:text-slate-100 tracking-tight">How it works</h2>
          <p className="text-sm text-ink-muted dark:text-slate-400 mt-1">Four steps on each side. Nothing happens without the person it affects saying yes.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>If you want to borrow</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">1</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Verify who you are</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">Confirm your PAN, Aadhaar (through DigiLocker) and bank account.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">2</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Get reviewed and listed</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">Two people review your request: one recommends, another decides. Approved requests are listed for lenders.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">3</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Lenders choose to fund you</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">Each lender decides on their own and can put in up to ₹50,000. You see every commitment.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">4</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Receive the money and repay</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">The loan is paid from the lenders&apos; escrow account. You repay monthly into the borrowers&apos; escrow account.</p>
                </div>
              </li>
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>If you want to lend</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">1</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Verify who you are</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">Complete identity checks. To lend more than ₹10 lakh in total, add a chartered accountant&apos;s net-worth certificate.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">2</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Browse loans</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">See each borrower&apos;s request, purpose, rate, term and repayment capacity. Personal details stay private.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">3</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Choose and confirm</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">Pick the loans you want and confirm each one yourself, after reading the risk disclosure.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-brand-50 text-brand-700 font-semibold text-xs flex items-center justify-center shrink-0" aria-hidden="true">4</span>
                <div>
                  <h4 className="text-sm font-semibold text-ink dark:text-slate-200">Get repaid monthly</h4>
                  <p className="text-sm text-ink-muted dark:text-slate-400">Repayments reach you from the borrowers&apos; escrow account, with a statement for every rupee.</p>
                </div>
              </li>
              </ol>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 3. You choose every loan: Bankscart vs auto-invest (not offered) */}
      <section id="model-a" className="space-y-4 scroll-mt-24">
        <div>
          <h2 className="text-2xl font-semibold text-ink dark:text-slate-100 tracking-tight">You choose every loan</h2>
          <p className="text-sm text-ink-muted dark:text-slate-400 mt-1">
            Some platforms invest your money for you. The RBI does not allow that, and Bankscart does not offer it.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-rule dark:border-slate-800 bg-paper dark:bg-[#0B0F19]/60">
                <th scope="col" className="px-4 py-3 font-semibold text-ink-muted dark:text-slate-400"><span className="sr-only">Question</span></th>
                <th scope="col" className="px-4 py-3 font-semibold text-brand-700 dark:text-brand-400">On Bankscart</th>
                <th scope="col" className="px-4 py-3 font-semibold text-debit dark:text-rose-400">Auto-invest (not allowed, not offered)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule dark:divide-slate-800/80">
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold text-ink dark:text-slate-200">Who picks the loan?</th>
                <td className="px-4 py-3 text-ink-soft dark:text-slate-300">You do. You read each listing and confirm each loan yourself before any money moves.</td>
                <td className="px-4 py-3 text-ink-muted dark:text-slate-400">An algorithm spreads your money across loans you never see.</td>
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold text-ink dark:text-slate-200">Is my money pooled?</th>
                <td className="px-4 py-3 text-ink-soft dark:text-slate-300">No. Each commitment is yours, to one borrower, and shown in your statement.</td>
                <td className="px-4 py-3 text-ink-muted dark:text-slate-400">Money is pooled across loan slices you cannot inspect.</td>
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold text-ink dark:text-slate-200">How much in one borrower?</th>
                <td className="px-4 py-3 text-ink-soft dark:text-slate-300">At most ₹50,000 from you to any one borrower.</td>
                <td className="px-4 py-3 text-ink-muted dark:text-slate-400">Concentration is hidden inside the pool.</td>
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold text-ink dark:text-slate-200">Are returns promised?</th>
                <td className="px-4 py-3 text-ink-soft dark:text-slate-300">No. You confirm that you understand the loan is unsecured and you can lose principal.</td>
                <td className="px-4 py-3 text-ink-muted dark:text-slate-400">Often sold like a fixed deposit with an assured return.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink-muted dark:text-slate-400">
          Rules referred to: RBI NBFC-P2P Directions, 2025 — lender approval of each borrower (paragraph 34), exposure limits (paragraphs 26–29) and risk disclosure (paragraph 46).
        </p>
      </section>

      {/* 4. Safeguards */}
      <section id="safeguards" className="space-y-4 scroll-mt-24">
        <div>
          <h2 className="text-2xl font-semibold text-ink dark:text-slate-100 tracking-tight">Safeguards</h2>
          <p className="text-sm text-ink-muted dark:text-slate-400 mt-1">Limits and checks that apply to every loan on the platform.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { icon: <Scale className="w-5 h-5" />, t: 'Lending limits', d: '₹50,000 per lender per borrower, ₹10 lakh per borrower and ₹50 lakh per lender across all P2P platforms.' },
            { icon: <Landmark className="w-5 h-5" />, t: 'Two escrow accounts', d: 'Separate accounts for lenders\' and borrowers\' money, to be held with an independent bank trustee. Money leaves escrow within one working day.' },
            { icon: <UserCheck className="w-5 h-5" />, t: 'Two-person review', d: 'Identity and bank-account checks, then one person recommends and another decides before anything is listed.' },
            { icon: <ShieldCheck className="w-5 h-5" />, t: 'Your data, your consent', d: 'We record what you agreed to and why, and keep data only as long as the law requires (DPDP Act, 2023).' },
          ].map((c) => (
            <Card key={c.t}>
              <CardContent className="space-y-2 p-5">
                <div className="w-10 h-10 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center" aria-hidden="true">{c.icon}</div>
                <h3 className="text-base font-semibold text-ink dark:text-slate-100">{c.t}</h3>
                <p className="text-sm text-ink-muted dark:text-slate-400 leading-relaxed">{c.d}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* 5. Frequently Asked Questions */}
      <section id="faq" className="space-y-4 scroll-mt-24">
        <div>
          <h2 className="text-2xl font-semibold text-ink dark:text-slate-100 tracking-tight">Questions people ask</h2>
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
                  className="w-full flex items-center justify-between p-4 text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ml-2 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 text-sm text-ink-soft dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/60 leading-relaxed">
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
