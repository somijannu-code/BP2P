'use client';

import React, { useState, useEffect } from 'react';
import { useP2P } from '@/context/P2PContext';
import { CreditCard, FileText, CheckCircle2, ShieldCheck, ArrowRight, Clock, AlertCircle, Calendar } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { PageHeader } from '@/components/layout/PageHeader';
import { Select } from '@/components/ui/Input';
import { formatRupees } from '@/lib/utils';

interface BorrowerDashboardProps {
  onNavigateTab: (tab: string) => void;
  onResumeDraft?: (applicationId: string) => void;
  openGrievance?: () => void;
}

export default function BorrowerDashboard({ onNavigateTab, onResumeDraft, openGrievance }: BorrowerDashboardProps) {
  const { user, applyLoan, marketplaceLoans } = useP2P();

  // Find user's active or funding loans
  const myLoan = marketplaceLoans.find((l) => l.borrowerId === user?.borrowerId || l.borrowerName === user?.name);

  const [activeApps, setActiveApps] = useState<any[]>([]);
  const [fundingProgress, setFundingProgress] = useState<any[]>([]);
  const [loanAmount, setLoanAmount] = useState(150000);
  const [tenureMonths, setTenureMonths] = useState(12);
  const [purpose, setPurpose] = useState('Medical & Health Emergency');
  const [submitting, setSubmitting] = useState(false);
  const [applicationSubmitted, setApplicationSubmitted] = useState(false);

  useEffect(() => {
    fetch('/api/v1/borrower/applications', {
      credentials: 'same-origin',
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.applications) {
          setActiveApps(data.applications);
        }
        if (data.success && Array.isArray(data.fundingProgress)) {
          setFundingProgress(data.fundingProgress);
        }
      })
      .catch(() => {});
  }, [user, applicationSubmitted]);

  // Authentic PostgreSQL funding listing if present
  const activeFundingListing = fundingProgress[0] || null;

  // EMI calculation
  const interestRate = 13.5;
  const r = (interestRate / 12) / 100;
  const calculatedEmi = (loanAmount * r * Math.pow(1 + r, tenureMonths)) / (Math.pow(1 + r, tenureMonths) - 1);
  const totalPayable = calculatedEmi * tenureMonths;
  const totalInterest = totalPayable - loanAmount;

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          'bankscart_borrower_loan_draft',
          JSON.stringify({
            amount: loanAmount.toString(),
            tenureMonths: tenureMonths.toString(),
            purpose,
          })
        );
      } catch {}
      window.location.href = '/borrower/apply';
    } else {
      onNavigateTab('apply_loan');
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title={`Welcome, ${user?.name || 'Borrower'}`}
        description="Submit loan applications under automated underwriting rules, credit risk assessment, and maker-checker operational review pursuant to RBI Digital Lending Directions."
        badge={
          <div className="flex items-center gap-1.5">
            <Badge variant="info" size="sm">
              Borrower ID: {user?.borrowerId || 'BOR-1001'}
            </Badge>
            <Badge variant="warning" size="sm">
              SANDBOX SIMULATION
            </Badge>
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            {openGrievance && (
              <Button
                variant="outline"
                size="sm"
                onClick={openGrievance}
                leftIcon={<AlertCircle className="w-3.5 h-3.5" />}
              >
                Support & Grievances
              </Button>
            )}
            <Button
              variant="brand"
              size="sm"
              onClick={() => onNavigateTab('apply_loan')}
              rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
            >
              Apply for Loan
            </Button>
          </div>
        }
      />

      {/* Credit & Eligibility Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* CIBIL Score Card */}
        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">CIBIL Bureau Score [DEMO DATA]</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-bold font-mono text-slate-900 dark:text-slate-100">
              {user?.cibilScore || 765}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="success" size="sm" dot>
                Grade {user?.cibilGrade || 'A'} • Prime Profile
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
              Underwriting appraisal based on verified bureau score & FOIR
            </p>
          </CardContent>
        </Card>

        {/* eNACH Auto-Debit Status */}
        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">eNACH Mandate Status</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Active e-Mandate
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
              Bank: {user?.bankAccount ? `•••• •••• ${user.bankAccount.slice(-4)}` : '•••• 1098'} ({user?.bankIfsc || 'ICIC0000011'})
            </p>
            <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
              <Badge variant="neutral" size="sm">
                NPCI eNACH Active
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* Active Loan Obligation Status */}
        <Card>
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Active Loan Schedule</span>
              <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            {myLoan ? (
              <>
                <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {myLoan.status === 'ACTIVE' || myLoan.status === 'DISBURSED' ? 'Loan Active & Servicing' : 'Listed on Marketplace'}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={myLoan.status === 'ACTIVE' || myLoan.status === 'DISBURSED' ? 'success' : 'warning'} size="sm" dot>
                    {myLoan.status}
                  </Badge>
                  <span className="text-xs font-mono text-slate-500">
                    ₹{formatRupees(myLoan.loanAmount, false)}
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('repayments')}
                    className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
                  >
                    <span>View Amortization Schedule</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  No Active Debt
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  You have no outstanding loans or overdue installments.
                </p>
                <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                  <Badge variant="neutral" size="sm">
                    Eligible for up to ₹10L
                  </Badge>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Marketplace Funding Progress Card (Model A Visibility — Integer Paise Ledger Source) */}
      {(activeFundingListing || (myLoan && ((myLoan.status as string) === 'LISTED' || myLoan.status === 'FUNDING' || myLoan.status === 'ACTIVE'))) && (() => {
        const targetPaise = activeFundingListing
          ? BigInt(activeFundingListing.targetPrincipalPaise)
          : BigInt(Math.round((myLoan?.loanAmount || 0) * 100));
        const committedPaise = activeFundingListing
          ? BigInt(activeFundingListing.committedPrincipalPaise)
          : BigInt(Math.round((myLoan?.status === 'ACTIVE' ? (myLoan?.loanAmount || 0) : (myLoan?.fundedAmount || 0)) * 100));
        const remainingPaise = targetPaise > committedPaise ? targetPaise - committedPaise : 0n;
        const pct = activeFundingListing
          ? activeFundingListing.fundingPercent
          : (targetPaise > 0n ? Number((committedPaise * 10000n) / targetPaise) / 100 : 0);
        const committedLenders = activeFundingListing ? activeFundingListing.committedLenderCount : 0;
        const loanDisplayId = activeFundingListing ? activeFundingListing.loanId : (myLoan?.id || '101');
        const rateDisplay = activeFundingListing
          ? (activeFundingListing.interestRateBps / 100).toFixed(2)
          : (myLoan?.interestRate || 13.5);
        const tenureDisplay = activeFundingListing ? activeFundingListing.tenureMonths : (myLoan?.tenureMonths || 12);
        const isFullyFunded = pct >= 100 || activeFundingListing?.status === 'FULLY_FUNDED' || myLoan?.status === 'ACTIVE';

        return (
          <Card className="border-brand-200 dark:border-brand-900/50 bg-gradient-to-r from-brand-50/30 via-white to-slate-50/30 dark:from-brand-950/20 dark:via-slate-900 dark:to-slate-900">
            <CardContent className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      Live Model A Funding Progress: Loan #{loanDisplayId}
                    </span>
                    <Badge variant={isFullyFunded ? 'success' : 'brand'} size="sm" dot>
                      {isFullyFunded ? '100% Fully Funded' : 'Accepting Lender Slices'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Target: <strong className="font-mono text-slate-800 dark:text-slate-200">₹{formatRupees(Number(targetPaise) / 100, false)}</strong> • Interest: <strong>{rateDisplay}% p.a.</strong> • Tenure: <strong>{tenureDisplay}M</strong> • Confirmed Lenders: <strong>{committedLenders}</strong>
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Confirmed Principal
                  </div>
                  <div className="text-lg font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    ₹{formatRupees(Number(committedPaise) / 100, false)}
                    <span className="text-xs text-slate-400 font-normal"> / ₹{formatRupees(Number(targetPaise) / 100, false)}</span>
                  </div>
                </div>
              </div>

              {/* Visual Progress Bar */}
              <div className="space-y-1.5">
                <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden relative">
                  <div
                    className="h-full bg-emerald-500 dark:bg-emerald-400 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>{pct.toFixed(1)}% Confirmed Funded</span>
                  <span>Remaining: ₹{formatRupees(Number(remainingPaise) / 100, false)}</span>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                Pursuant to RBI NBFC-P2P Directions, lenders select loan opportunities individually with zero automated pooling. Only lender-approved allocations are counted; unapproved pledges are excluded. Committed funds remain locked in Trustee Escrow 1 until 100% subscribed and bilateral loan agreements are executed.
              </p>
            </CardContent>
          </Card>
        );
      })()}

      {/* Confirmation Banner if application was submitted */}
      {applicationSubmitted && (
        <div role="status" className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3 text-xs text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Loan application successfully submitted and queued for credit underwriting appraisal.</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => onNavigateTab('repayments')}>
            View Status
          </Button>
        </div>
      )}

      {/* Active Applications Section */}
      {activeApps.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>My Loan Origination Trackers</CardTitle>
                <CardDescription>
                  Real-time lifecycle tracking: Application → Underwriting Scorecard → Marketplace Listing → Escrow Disbursement
                </CardDescription>
              </div>
              <Badge variant="brand" size="sm">
                {activeApps.length} Application{activeApps.length > 1 ? 's' : ''}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#0B0F19]/60 text-slate-500 dark:text-slate-400 text-[10px] font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4">App ID</th>
                    <th className="py-2.5 px-4">Purpose</th>
                    <th className="py-2.5 px-4">Amount</th>
                    <th className="py-2.5 px-4">Tenure</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {activeApps.map((app) => (
                    <tr key={app.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        APP-{app.id}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                        {app.loanPurpose || app.purpose}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-semibold">
                        ₹{formatRupees(Number(app.requestedAmountPaise) / 100, false)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">
                        {app.requestedTenureMonths} Months
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge
                          variant={
                            app.status === 'APPROVED' || app.status === 'LISTED' || app.status === 'FUNDED'
                              ? 'success'
                              : app.status === 'DRAFT'
                              ? 'neutral'
                              : 'warning'
                          }
                          size="sm"
                          dot
                        >
                          {app.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {app.status === 'DRAFT' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (onResumeDraft) {
                                onResumeDraft(String(app.id));
                              } else {
                                onNavigateTab('apply_loan');
                              }
                            }}
                          >
                            Continue Draft
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onNavigateTab('repayments')}
                          >
                            Track
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Quick Loan Application & EMI Calculator Panel */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle>Instant Loan Calculator & Application</CardTitle>
              <CardDescription>
                Statutory maximum borrower cap: ₹10,00,000 (RBI Directions 2025 Paragraph 27) • Maximum tenure: 36 months (Paragraph 29)
              </CardDescription>
            </div>
            <Badge variant="neutral" size="sm">
              Interest: 13.5% p.a. Reducing
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleApply} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-5">
              {/* Loan Purpose Selection */}
              <Select
                label="Loan Purpose (End-Use Verification)"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                helperText="Digital lending rules require explicit borrower declaration of end-use"
              >
                <option>Medical & Health Emergency</option>
                <option>Micro-Enterprise Working Capital Expansion</option>
                <option>Commercial Vehicle / Two Wheeler</option>
                <option>Home Renovation & Solar Installation</option>
                <option>Higher Education & Certification</option>
                <option>Debt Consolidation</option>
              </Select>

              {/* Loan Amount Slider */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="loan-amount-slider" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Required Loan Principal
                  </label>
                  <MoneyDisplay rupees={loanAmount} size="lg" />
                </div>

                <input
                  id="loan-amount-slider"
                  type="range"
                  min="10000"
                  max="1000000"
                  step="5000"
                  value={loanAmount}
                  onChange={(e) => setLoanAmount(Number(e.target.value))}
                  className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-slate-900 dark:accent-white"
                />

                <div className="flex justify-between text-[11px] font-mono text-slate-400">
                  <span>Min: ₹10,000</span>
                  <span>₹2,50,000</span>
                  <span>₹5,00,000</span>
                  <span>Max: ₹10,00,000 (Statutory Cap)</span>
                </div>
              </div>

              {/* Tenure Selector */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Repayment Tenure (Months)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[6, 12, 24, 36].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTenureMonths(t)}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors border ${
                        tenureMonths === t
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                      }`}
                    >
                      {t} Months
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* EMI & Financial Breakdown Summary */}
            <div className="p-5 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Estimated Amortization
                </span>

                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="flex justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Monthly Installment (EMI):</span>
                    <MoneyDisplay rupees={Math.round(calculatedEmi)} size="md" variant="neutral" />
                  </div>
                  <div className="flex justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Interest Rate:</span>
                    <span className="font-semibold">{interestRate}% p.a. Reducing</span>
                  </div>
                  <div className="flex justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Total Interest Payable:</span>
                    <MoneyDisplay rupees={Math.round(totalInterest)} size="sm" variant="muted" />
                  </div>
                  <div className="flex justify-between pt-1 font-semibold text-slate-900 dark:text-slate-100">
                    <span>Total Net Outflow:</span>
                    <MoneyDisplay rupees={Math.round(totalPayable)} size="sm" />
                  </div>
                </div>
              </div>

              <Button
                type="submit"
                variant="brand"
                size="md"
                isLoading={submitting}
                className="w-full"
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Proceed to Eligibility & Loan Application
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
