'use client';

import React, { useState } from 'react';
import { useP2P } from '@/context/P2PContext';
import { Wallet, TrendingUp, ArrowUpRight, ArrowDownLeft, ShieldCheck, Zap, Layers, RefreshCw, ChevronRight, CheckCircle2 } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input, Select } from '@/components/ui/Input';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatRupees } from '@/lib/utils';

interface LenderDashboardProps {
  onNavigateTab: (tab: string) => void;
  openGrievance?: () => void;
}

export default function LenderDashboard({ onNavigateTab, openGrievance }: LenderDashboardProps) {
  const { wallet, user, transactions, simulateMonthlyCycle, addMoney, withdrawMoney } = useP2P();
  const [showAddMoney, setShowAddMoney] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI / QR Code');
  const [simulating, setSimulating] = useState(false);
  const [simulationComplete, setSimulationComplete] = useState(false);

  const handleSimulate = async () => {
    setSimulating(true);
    await simulateMonthlyCycle();
    setSimulationComplete(true);
    setSimulating(false);
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountInput);
    if (amt > 0) {
      const ok = await addMoney(amt, paymentMethod);
      if (ok) {
        setShowAddMoney(false);
        setAmountInput('');
      }
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountInput);
    if (amt > 0) {
      const ok = await withdrawMoney(amt);
      if (ok) {
        setShowWithdraw(false);
        setAmountInput('');
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title={`Welcome, ${user?.name || 'Investor'}`}
        description="Your P2P lending portfolio is held in an institutional escrow account operated by ICICI Trustee Services Limited under RBI NBFC-P2P Guidelines."
        badge={
          <div className="flex items-center gap-1.5">
            <Badge variant="info" size="sm">
              Lender ID: {user?.lenderId || 'LND-1001'}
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
                leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
              >
                Support & Grievances
              </Button>
            )}
            <Button
              variant="brand"
              size="sm"
              onClick={() => onNavigateTab('marketplace')}
              rightIcon={<Layers className="w-3.5 h-3.5" />}
            >
              Manual Marketplace
            </Button>
            <Button
              variant="outline"
              size="sm"
              isLoading={simulating}
              onClick={handleSimulate}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Simulate Monthly Cycle
            </Button>
          </div>
        }
      />

      {/* Simulation Complete Alert */}
      {simulationComplete && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Monthly repayment and escrow interest distribution cycle simulated successfully.</span>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setSimulationComplete(false)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* Escrow Balance & Portfolio Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Available Escrow Balance */}
        <Card>
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Escrow 1 Balance</span>
              <Wallet className="w-4 h-4 text-brand-600 dark:text-brand-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 tracking-tight">
              <MoneyDisplay rupees={wallet?.balance || 0} size="xl" />
            </div>
            <p className="text-[10px] text-slate-400">Available for Model A loan commitments</p>

            <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="brand"
                size="sm"
                onClick={() => setShowAddMoney(true)}
                leftIcon={<ArrowDownLeft className="w-3.5 h-3.5" />}
              >
                Deposit
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowWithdraw(true)}
                leftIcon={<ArrowUpRight className="w-3.5 h-3.5" />}
              >
                Withdraw
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Active Principal Deployed */}
        <Card>
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Active Deployed Principal</span>
              <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 tracking-tight">
              <MoneyDisplay rupees={wallet?.lockedPrincipal || 0} size="xl" />
            </div>
            <p className="text-[10px] text-slate-400">Active borrower loans servicing monthly</p>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 flex items-center justify-between">
                <span>Exposure Cap:</span>
                <strong className="font-mono text-slate-700 dark:text-slate-300">₹50,00,000 (Max)</strong>
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Returns & Yield */}
        <Card>
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Realized Returns</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 tracking-tight">
              <MoneyDisplay rupees={wallet?.returnsEarned || 0} size="xl" variant="success" />
            </div>
            <p className="text-[10px] text-slate-400">Historical interest received via Escrow 2</p>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <Badge variant="success" size="sm" dot>
                Weighted IRR: ~12.8% p.a.
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* Total Portfolio Value */}
        <Card>
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Total Portfolio Assets</span>
              <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 tracking-tight">
              <MoneyDisplay rupees={(wallet?.balance || 0) + (wallet?.lockedPrincipal || 0)} size="xl" />
            </div>
            <p className="text-[10px] text-slate-400">Escrow Balance + Deployed Principal</p>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onNavigateTab('servicing')}
                className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center justify-between w-full"
              >
                <span>Servicing Ledger</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Escrow Transactions Table */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Recent Trustee Escrow 1 Account Activity</CardTitle>
              <CardDescription>
                Audited ledger records of lender funds held in Escrow 1 pending disbursement under RBI NBFC-P2P Directions.
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigateTab('servicing')}
              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
            >
              Full History
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B0F19]/60 text-slate-500 dark:text-slate-400 text-[10px] font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Reference</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      No transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  transactions.slice(0, 5).map((tx) => {
                    const isPositive = tx.type === 'DEPOSIT' || tx.type === 'EMI_PAYOUT_RECEIVED';
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{tx.timestamp.split(' ')[0]}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-400 text-[11px] whitespace-nowrap">{tx.referenceId}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">{tx.description}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold whitespace-nowrap">
                          <span className={isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-200'}>
                            {isPositive ? '+' : '-'}₹{formatRupees(tx.amount, true)}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Deposit Modal */}
      {showAddMoney && (
        <Modal
          isOpen={true}
          onClose={() => setShowAddMoney(false)}
          title="Deposit Funds into Escrow 1"
          description="Funds settle into your ICICI Trustee Escrow Account for manual P2P lending."
          maxWidth="md"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setShowAddMoney(false)}>
                Cancel
              </Button>
              <Button variant="brand" size="sm" onClick={handleDepositSubmit}>
                Confirm Deposit
              </Button>
            </>
          }
        >
          <form onSubmit={handleDepositSubmit} className="space-y-4">
            <Input
              label="Deposit Amount (₹)"
              type="number"
              min="100"
              placeholder="e.g. 50000"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              helperText="Minimum deposit: ₹100 • Sandbox IMPS/UPI Simulator"
              required
            />

            <Select
              label="Payment Method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option>UPI / QR Code (Google Pay, PhonePe, Paytm)</option>
              <option>NetBanking (Instant IMPS Settlement)</option>
              <option>NEFT / RTGS Institutional Transfer</option>
            </Select>
          </form>
        </Modal>
      )}

      {/* Withdraw Modal */}
      {showWithdraw && (
        <Modal
          isOpen={true}
          onClose={() => setShowWithdraw(false)}
          title="Withdraw Escrow Balance"
          description={`Funds remit via instant IMPS to verified bank (${user?.bankAccount ? `•••• ${user.bankAccount.slice(-4)}` : '•••• 4321'}).`}
          maxWidth="md"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setShowWithdraw(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={handleWithdrawSubmit}>
                Confirm Withdrawal
              </Button>
            </>
          }
        >
          <form onSubmit={handleWithdrawSubmit} className="space-y-4">
            <Input
              label={`Withdrawal Amount (Max: ₹${formatRupees(wallet?.balance || 0, false)})`}
              type="number"
              min="100"
              max={wallet?.balance}
              placeholder="e.g. 25000"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              required
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
