'use client';

import React, { useState, useEffect } from 'react';
import {
  TrendingUp, ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw,
  Wallet, Layers, DollarSign, Calendar, ArrowUpRight, Clock
} from 'lucide-react';

interface LenderServicingDashboardProps {
  lenderId?: number;
}

export default function LenderServicingDashboard({ lenderId = 2 }: LenderServicingDashboardProps) {
  const [loading, setLoading] = useState<boolean>(true);
  const [loans, setLoans] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>({
    totalCommittedPaise: 0n,
    totalOutstandingPaise: 0n,
    totalPrincipalRecoveredPaise: 0n,
    totalInterestEarnedPaise: 0n,
    currentCount: 0,
    smaCount: 0,
    npaCount: 0
  });

  const fetchServicingData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/servicing/loans');
      const json = await res.json();
      if (json.success) {
        const rows = json.data || [];
        setLoans(rows);

        // Compute metrics
        let totalPrincipal = 0n;
        let totalInterest = 0n;
        let totalPaidPrincipal = 0n;
        let totalPaidInterest = 0n;
        let current = 0;
        let sma = 0;
        let npa = 0;

        rows.forEach((loan: any) => {
          totalPrincipal += BigInt(loan.current_principal_outstanding_paise || 0);
          totalPaidPrincipal += BigInt(loan.total_principal_paid_paise || 0);
          totalPaidInterest += BigInt(loan.total_interest_paid_paise || 0);

          if (loan.dpd_bucket === 'CURRENT') current++;
          else if (['SMA_0', 'SMA_1', 'SMA_2'].includes(loan.dpd_bucket)) sma++;
          else if (loan.dpd_bucket === 'NPA_PROXY') npa++;
        });

        setMetrics({
          totalCommittedPaise: totalPrincipal + totalPaidPrincipal,
          totalOutstandingPaise: totalPrincipal,
          totalPrincipalRecoveredPaise: totalPaidPrincipal,
          totalInterestEarnedPaise: totalPaidInterest,
          currentCount: current,
          smaCount: sma,
          npaCount: npa
        });
      }
    } catch (err) {
      console.error('Failed to fetch lender servicing data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchServicingData();
  }, [lenderId]);

  const getDpdBadge = (bucket: string, dpd: number) => {
    switch (bucket) {
      case 'CURRENT':
        return <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">0 DPD (Current)</span>;
      case 'SMA_0':
        return <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">{dpd} DPD (SMA-0)</span>;
      case 'SMA_1':
        return <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">{dpd} DPD (SMA-1)</span>;
      case 'SMA_2':
        return <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">{dpd} DPD (SMA-2)</span>;
      case 'NPA_PROXY':
        return <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-red-200 text-red-900 dark:bg-red-950 dark:text-red-300">{dpd} DPD (High Risk Watch)</span>;
      default:
        return <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-slate-100 text-slate-800">{bucket}</span>;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-3xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">Lender Portfolio Servicing</h1>
            <span className="text-[11px] font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              TRUSTEE ESCROW SIMULATION
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Realized cash flows, pro-rata allocations and operational delinquency across your co-funded loans.
          </p>
        </div>

        <button
          onClick={fetchServicingData}
          className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-2 self-start md:self-auto transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Servicing Data
        </button>
      </div>

      {/* Statutory Model A Disclaimer */}
      <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div>
          <strong>RBI NBFC-P2P Statutory Risk Notice:</strong> Returns shown reflect actual verified borrower repayments received into the Escrow Collection Account (Sandbox Simulation). Peer-to-peer lending is an uncollateralized credit product and involves risk of delayed repayment or principal capital loss without platform capital guarantee or default loss guarantee (DLG 2022). Historical performance does not guarantee future realization.
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Active Outstanding Principal</span>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            ₹{(Number(metrics.totalOutstandingPaise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Held across borrower loan accounts</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Principal Recovered</span>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            ₹{(Number(metrics.totalPrincipalRecoveredPaise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80 mt-1 block">Credited to Escrow Account</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Interest Realized</span>
          <div className="text-2xl font-black text-brand-600 dark:text-brand-400">
            ₹{(Number(metrics.totalInterestEarnedPaise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Gross interest paid by borrowers</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Portfolio Health</span>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-md">
              {metrics.currentCount} Current
            </span>
            <span className="text-xs font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-md">
              {metrics.smaCount} SMA
            </span>
            {metrics.npaCount > 0 && (
              <span className="text-xs font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded-md">
                {metrics.npaCount} NPA
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-400 mt-2 block">Tracked via daily DPD engine</span>
        </div>
      </div>

      {/* Active Loans Servicing Table */}
      <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-900 dark:text-white">Co-Funded Active Loans</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Loan accounts where your funds are deployed with pro-rata monthly amortisation
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-navy-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold uppercase text-[10px]">
                <th className="py-3 px-4">Account #</th>
                <th className="py-3 px-4">Borrower Code</th>
                <th className="py-3 px-4">Interest Rate</th>
                <th className="py-3 px-4">Outstanding</th>
                <th className="py-3 px-4">Total Paid</th>
                <th className="py-3 px-4">Next Due Date</th>
                <th className="py-3 px-4">Delinquency</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loans.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No active servicing loans found.
                  </td>
                </tr>
              ) : (
                loans.map((loan) => (
                  <tr key={loan.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {loan.account_number}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-500">
                      BL-{(loan.borrower_id + 1000).toString().padStart(4, '0')}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-brand-600 dark:text-brand-400">
                      {((loan.interest_rate_bps || 1400) / 100).toFixed(2)}% p.a.
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white">
                      ₹{(Number(loan.current_principal_outstanding_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-medium">
                      ₹{((Number(loan.total_principal_paid_paise) + Number(loan.total_interest_paid_paise)) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400 font-mono">
                      {loan.next_installment_due_date ? String(loan.next_installment_due_date).split('T')[0] : 'None'}
                    </td>
                    <td className="py-3.5 px-4">
                      {getDpdBadge(loan.dpd_bucket, loan.current_dpd)}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-slate-700 dark:text-slate-300">
                      {loan.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
