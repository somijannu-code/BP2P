'use client';

import React, { useState, useEffect } from 'react';
import {
  TrendingUp, ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw,
  Wallet, Layers, DollarSign, Calendar, ArrowUpRight, Clock
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatINR } from '@/lib/utils';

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
        let overdue = 0;
        let npa = 0;

        rows.forEach((loan: any) => {
          totalPrincipal += BigInt(loan.current_principal_outstanding_paise || 0);
          totalPaidPrincipal += BigInt(loan.total_principal_paid_paise || 0);
          totalPaidInterest += BigInt(loan.total_interest_paid_paise || 0);

          if (['CURRENT', 'NOT_DUE', 'SETTLED'].includes(loan.dpd_bucket)) current++;
          else if (['SMA_0', 'SMA_1', 'SMA_2', 'DUE_TODAY', 'OVERDUE_1_7_DAYS', 'OVERDUE_8_30_DAYS', 'OVERDUE_31_60_DAYS', 'OVERDUE_61_90_DAYS'].includes(loan.dpd_bucket)) overdue++;
          else if (['NPA_PROXY', 'OVERDUE_90_PLUS_DAYS'].includes(loan.dpd_bucket)) npa++;
        });

        setMetrics({
          totalCommittedPaise: totalPrincipal + totalPaidPrincipal,
          totalOutstandingPaise: totalPrincipal,
          totalPrincipalRecoveredPaise: totalPaidPrincipal,
          totalInterestEarnedPaise: totalPaidInterest,
          currentCount: current,
          smaCount: overdue,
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
      case 'NOT_DUE':
        return <Badge variant="success" size="sm" dot>Current (0 DPD)</Badge>;
      case 'DUE_TODAY':
        return <Badge variant="warning" size="sm" dot>Due Today</Badge>;
      case 'SMA_0':
      case 'OVERDUE_1_7_DAYS':
      case 'OVERDUE_8_30_DAYS':
        return <Badge variant="warning" size="sm" dot>Overdue (1–30 DPD)</Badge>;
      case 'SMA_1':
      case 'OVERDUE_31_60_DAYS':
        return <Badge variant="warning" size="sm" dot>Overdue (31–60 DPD)</Badge>;
      case 'SMA_2':
      case 'OVERDUE_61_90_DAYS':
        return <Badge variant="danger" size="sm" dot>Overdue (61–90 DPD)</Badge>;
      case 'NPA_PROXY':
      case 'OVERDUE_90_PLUS_DAYS':
        return <Badge variant="danger" size="sm" dot>NPA Proxy ({dpd} DPD)</Badge>;
      case 'SETTLED':
        return <Badge variant="success" size="sm">Settled</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{bucket}</Badge>;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Page Header */}
      <PageHeader
        title="Lender Portfolio Servicing & Returns"
        description="Realized monthly cash flows, pro-rata principal recoveries, and operational delinquency across your co-funded loans."
        badge={
          <Badge variant="warning" size="sm" dot>
            Trustee Escrow Simulator
          </Badge>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={loading}
            onClick={fetchServicingData}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh Ledger
          </Button>
        }
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Active Outstanding Principal
            </span>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              <MoneyDisplay paise={metrics.totalOutstandingPaise} size="lg" />
            </div>
            <span className="text-[10px] text-slate-400 block">Deployed across {loans.length} active loans</span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Total Principal Recovered
            </span>
            <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              <MoneyDisplay paise={metrics.totalPrincipalRecoveredPaise} size="lg" variant="success" />
            </div>
            <span className="text-[10px] text-slate-400 block">Returned directly to Escrow 1</span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Gross Interest Realized
            </span>
            <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              <MoneyDisplay paise={metrics.totalInterestEarnedPaise} size="lg" variant="success" />
            </div>
            <span className="text-[10px] text-slate-400 block">Pro-rata monthly returns</span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Portfolio Credit Health
            </span>
            <div className="flex items-center gap-1.5 pt-1">
              <Badge variant="success" size="sm">{metrics.currentCount} Current</Badge>
              <Badge variant="warning" size="sm">{metrics.smaCount} Overdue</Badge>
              {metrics.npaCount > 0 && <Badge variant="danger" size="sm">{metrics.npaCount} NPA</Badge>}
            </div>
            <span className="text-[10px] text-slate-400 block pt-1">Monitored via daily DPD aging</span>
          </CardContent>
        </Card>
      </div>

      {/* Active Loans Servicing Table */}
      <Card>
        <CardHeader>
          <CardTitle>Co-Funded Active Loan Slices</CardTitle>
          <CardDescription>
            Bilateral loan accounts where your funds are deployed with pro-rata monthly amortisation.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {loans.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Clock className="w-8 h-8 text-slate-400 stroke-[1.5]" />}
                title="No Active Servicing Loans"
                description="You currently hold no active co-funded loan slices servicing monthly repayments. Browse the Manual Marketplace under Model A to review underwritten borrower listings."
                action={
                  <Button variant="brand" size="sm" onClick={fetchServicingData} leftIcon={<RefreshCw className="w-3.5 h-3.5" />}>
                    Refresh Servicing Ledger
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#0B0F19]/60 text-slate-500 dark:text-slate-400 text-[10px] font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4">Account #</th>
                    <th className="py-2.5 px-4">Borrower Code</th>
                    <th className="py-2.5 px-4">Rate</th>
                    <th className="py-2.5 px-4 text-right">Outstanding</th>
                    <th className="py-2.5 px-4 text-right">Total Recovered</th>
                    <th className="py-2.5 px-4">Next Due Date</th>
                    <th className="py-2.5 px-4 text-center">Aging</th>
                    <th className="py-2.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {loans.map((loan) => (
                    <tr key={loan.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-800 dark:text-slate-200">
                        {loan.account_number}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-500">
                        BL-{(loan.borrower_id + 1000).toString().padStart(4, '0')}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-200">
                        {((loan.interest_rate_bps || 1400) / 100).toFixed(2)}% p.a.
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-medium">
                        {formatINR(BigInt(loan.current_principal_outstanding_paise || 0))}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-600 dark:text-emerald-400 font-medium">
                        {formatINR(BigInt(loan.total_principal_paid_paise || 0) + BigInt(loan.total_interest_paid_paise || 0))}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 font-mono whitespace-nowrap">
                        {loan.next_installment_due_date ? String(loan.next_installment_due_date).split('T')[0] : 'None'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        {getDpdBadge(loan.dpd_bucket, loan.current_dpd)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-700 dark:text-slate-300">
                        {loan.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
