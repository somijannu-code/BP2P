'use client';

import React, { useState, useEffect } from 'react';
import {
  Activity,
  Layers,
  Clock,
  AlertOctagon,
  FileCheck2,
  Users,
  ShieldCheck,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  Landmark,
  FileText,
  DollarSign,
  ChevronRight,
  Filter,
  CheckSquare,
  Lock,
  PhoneCall,
  Calendar,
  Briefcase,
  HelpCircle,
  ExternalLink
} from 'lucide-react';
import ComplianceAmlWorkspace from './ComplianceAmlWorkspace';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';

type OperationsNavSection =
  | 'overview'
  | 'servicing'
  | 'collections'
  | 'financial_ops'
  | 'settlement_noc'
  | 'origination'
  | 'compliance';

interface OperationsStats {
  activeServicingLoans: number;
  installmentsDueToday: number;
  overdueInstallments: number;
  totalOverduePaise: string;
  pendingPaymentVerification: number;
  failedCollectionRequests: number;
  openCollectionCases: number;
  activePromisesToPay: number;
  reconciliationExceptions: number;
  pendingSettlementQuotes: number;
  issuedNocCertificates: number;
  fineractOutboxLag: number;
  delinquencyBuckets: Array<{ bucket: string; count: number; principalPaise: string }>;
  safetyGates: {
    environment: string;
    isCompletelyLocked: boolean;
    liveCollectionsEnabled: boolean;
    liveEscrowEnabled: boolean;
    liveDisbursementEnabled: boolean;
  };
}

export default function InstitutionalOperationsLanding() {
  const [activeSection, setActiveSection] = useState<OperationsNavSection>('overview');
  const [stats, setStats] = useState<OperationsStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Servicing Queue state
  const [loans, setLoans] = useState<any[]>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<number | null>(null);
  const [loanDetails, setLoanDetails] = useState<any | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Repayment allocation modal state
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [allocAmount, setAllocAmount] = useState('444244');
  const [allocCharges, setAllocCharges] = useState('0');
  const [allocLoading, setAllocLoading] = useState(false);
  const [allocSuccessMsg, setAllocSuccessMsg] = useState<string | null>(null);

  // Collections state
  const [collectionCases, setCollectionCases] = useState<any[]>([]);
  const [selectedCase, setSelectedCase] = useState<any | null>(null);
  const [assignOfficerId, setAssignOfficerId] = useState('OPS_OFFICER_01');
  const [contactNotes, setContactNotes] = useState('');
  const [actionChannel, setActionChannel] = useState('SANDBOX_PHONE');

  // Reconciliation state
  const [reconBatches, setReconBatches] = useState<any[]>([]);
  const [runningRecon, setRunningRecon] = useState(false);
  const [reconResultMsg, setReconResultMsg] = useState<string | null>(null);

  // Settlement quote state
  const [settleWaiver, setSettleWaiver] = useState('0');
  const [generatedQuote, setGeneratedQuote] = useState<any | null>(null);
  const [settlingLoan, setSettlingLoan] = useState(false);

  // Fetch real database-backed operations metrics
  const fetchOperationsStats = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch('/api/v1/admin/operations/stats', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Failed to fetch operations statistics');
      }
      setStats(data.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Fetch servicing loans
  const fetchServicingLoans = async () => {
    try {
      const res = await fetch('/api/v1/servicing/loans', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.success) {
        setLoans(data.data || []);
      }
    } catch (err) {
      console.error('Failed to load servicing loans', err);
    }
  };

  // Fetch single loan details
  const fetchLoanDetails = async (id: number) => {
    try {
      setSelectedLoanId(id);
      const res = await fetch(`/api/v1/servicing/loans/${id}`, {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.success) {
        setLoanDetails(data.data);
      }
    } catch (err) {
      console.error('Failed to load loan details', err);
    }
  };

  // Fetch collection cases
  const fetchCollectionCases = async () => {
    try {
      const res = await fetch('/api/v1/servicing/collections', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.success) {
        setCollectionCases(data.data || []);
      }
    } catch (err) {
      console.error('Failed to load collection cases', err);
    }
  };

  // Fetch reconciliation batches
  const fetchReconBatches = async () => {
    try {
      const res = await fetch('/api/v1/servicing/reconciliation', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.success) {
        setReconBatches(data.data || []);
      }
    } catch (err) {
      console.error('Failed to load reconciliation batches', err);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const sec = params.get('section');
      if (sec && ['overview', 'servicing', 'collections', 'financial_ops', 'settlement_noc', 'origination', 'compliance'].includes(sec)) {
        setActiveSection(sec as any);
      }
    }
    fetchOperationsStats();
    fetchServicingLoans();
    fetchCollectionCases();
    fetchReconBatches();
  }, []);

  // Trigger manual repayment allocation
  const handleExecuteAllocation = async () => {
    if (!selectedLoanId) return;
    setAllocLoading(true);
    setAllocSuccessMsg(null);
    try {
      const res = await fetch(`/api/v1/servicing/loans/${selectedLoanId}/repayments`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPaise: allocAmount,
          chargesPaise: allocCharges,
          actorId: 'OPS_SERVICING_CONSOLE',
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      setAllocSuccessMsg(`Successfully allocated ₹${(Number(allocAmount) / 100).toFixed(2)} via 4-leg waterfall.`);
      await fetchLoanDetails(selectedLoanId);
      await fetchOperationsStats();
      setTimeout(() => setShowAllocateModal(false), 2000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAllocLoading(false);
    }
  };

  // Run 5-way reconciliation
  const handleRunReconciliation = async () => {
    setRunningRecon(true);
    setReconResultMsg(null);
    try {
      const res = await fetch('/api/v1/servicing/reconciliation', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      setReconResultMsg(
        `Reconciliation completed. Status: ${data.data.settlement_stage} (Discrepancies: ${data.data.discrepancy_count})`
      );
      await fetchReconBatches();
      await fetchOperationsStats();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRunningRecon(false);
    }
  };

  // Generate settlement quote
  const handleGenerateQuote = async (loanId: number) => {
    setSettlingLoan(true);
    try {
      const res = await fetch(`/api/v1/servicing/loans/${loanId}/settlement`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'GENERATE_QUOTE',
          waiverPaise: settleWaiver,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setGeneratedQuote(data.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSettlingLoan(false);
    }
  };

  // Filtered loans list
  const filteredLoans = loans.filter((l) => {
    const matchesSearch =
      l.account_number?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(l.loan_id).includes(searchQuery);
    const matchesStatus = statusFilter === 'ALL' || l.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Top Operations Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-brand-500/20 text-brand-600 dark:text-brand-400 border border-brand-500/30">
              Institutional Operations Console
            </span>
            <span className="text-slate-400 dark:text-slate-500">•</span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Sandbox Architecture Testbed
            </span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Loan Servicing & Financial Operations</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Live operations landing page for loan amortisation schedules, deterministic waterfall allocations, delinquency
            monitoring, fair-practices collections, and 5-way reconciliation.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              fetchOperationsStats();
              fetchServicingLoans();
              fetchCollectionCases();
              fetchReconBatches();
            }}
            disabled={loading}
            className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all border border-slate-300 dark:border-slate-700 flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </div>
      </div>

      {/* Main Operations Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800">
        <button
          onClick={() => setActiveSection('overview')}
          className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap ${
            activeSection === 'overview'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          Operations Overview
        </button>

        <button
          onClick={() => setActiveSection('servicing')}
          className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap ${
            activeSection === 'servicing'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Loan Servicing ({stats?.activeServicingLoans || 0})
        </button>

        <button
          onClick={() => setActiveSection('collections')}
          className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap ${
            activeSection === 'collections'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Collections & PTP ({stats?.openCollectionCases || 0})
        </button>

        <button
          onClick={() => setActiveSection('financial_ops')}
          className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap ${
            activeSection === 'financial_ops'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <Landmark className="w-3.5 h-3.5" />
          5-Way Reconciliation ({stats?.reconciliationExceptions || 0})
        </button>

        <button
          onClick={() => setActiveSection('settlement_noc')}
          className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap ${
            activeSection === 'settlement_noc'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          Settlement & NOC ({stats?.issuedNocCertificates || 0})
        </button>

        <button
          onClick={() => setActiveSection('compliance')}
          className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap ${
            activeSection === 'compliance'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Compliance & Safety Gates
        </button>
      </div>

      {/* Global Error Banner */}
      {error && (
        <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-slate-400 hover:text-white font-bold">
            Dismiss
          </button>
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* SECTION 1: OPERATIONS OVERVIEW                                      */}
      {/* ------------------------------------------------------------------- */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          {/* Key Database-Backed Operational Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block uppercase">Active Servicing</span>
              <div className="text-xl font-black text-slate-900 dark:text-white">{stats?.activeServicingLoans || 0}</div>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">Performing Contracts</span>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block uppercase">Due Today</span>
              <div className="text-xl font-black text-slate-900 dark:text-white">{stats?.installmentsDueToday || 0}</div>
              <span className="text-[10px] text-slate-500 font-semibold">Calendar Dues</span>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block uppercase">Overdue Dues</span>
              <div className="text-xl font-black text-rose-600 dark:text-rose-400">{stats?.overdueInstallments || 0}</div>
              <span className="text-[10px] text-rose-600/80 dark:text-rose-400/80 font-semibold">
                ₹{((Number(stats?.totalOverduePaise || 0)) / 100).toLocaleString('en-IN')}
              </span>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block uppercase">Collections Cases</span>
              <div className="text-xl font-black text-amber-600 dark:text-amber-400">{stats?.openCollectionCases || 0}</div>
              <span className="text-[10px] text-amber-600/80 dark:text-amber-400/80 font-semibold">{stats?.activePromisesToPay || 0} PTPs Active</span>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block uppercase">Recon Exceptions</span>
              <div className="text-xl font-black text-violet-600 dark:text-violet-400">{stats?.reconciliationExceptions || 0}</div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">5-Way Audit Queue</span>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block uppercase">Fineract Lag</span>
              <div className="text-xl font-black text-slate-800 dark:text-slate-300">{stats?.fineractOutboxLag || 0}</div>
              <span className="text-[10px] text-slate-500 font-semibold">Outbox Queue</span>
            </div>
          </div>

          {/* Operational Delinquency Bucket Distribution */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">Portfolio Delinquency & Operational Asset Aging</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Tracking Days Past Due (DPD) from oldest unpaid contractual installment.
                </p>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                IST Timezone Standard
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              {[
                { bucket: 'CURRENT', name: 'Standard (0 DPD)', color: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400' },
                { bucket: 'SMA_0', name: 'Overdue (1–30 DPD)', color: 'border-amber-500/40 bg-amber-500/10 text-amber-400' },
                { bucket: 'SMA_1', name: 'Overdue (31–60 DPD)', color: 'border-orange-500/40 bg-orange-500/10 text-orange-400' },
                { bucket: 'SMA_2', name: 'Overdue (61–90 DPD)', color: 'border-rose-500/40 bg-rose-500/10 text-rose-400' },
                { bucket: 'NPA_PROXY', name: 'High-Risk (>90 DPD)', color: 'border-purple-500/40 bg-purple-500/10 text-purple-400' },
              ].map((b) => {
                const found = stats?.delinquencyBuckets.find((item) => item.bucket === b.bucket);
                return (
                  <div key={b.bucket} className={`p-4 rounded-lg border ${b.color} space-y-2`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase">{b.bucket}</span>
                      <span className="text-xs font-black">{found?.count || 0}</span>
                    </div>
                    <div className="text-[11px] opacity-80">{b.name}</div>
                    <div className="text-xs font-bold font-mono">
                      ₹{((Number(found?.principalPaise || 0)) / 100).toLocaleString('en-IN')}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500 italic">
              * Note: Under RBI NBFC-P2P Master Directions, loans are bilateral uncollateralized contracts between
              individual lenders and borrowers. The platform maintains zero balance-sheet loan assets; &apos;NPA_PROXY&apos; is an
              internal recovery escalation flag and does not constitute a statutory NBFC NPA declaration.
            </p>
          </div>

          {/* Quick Action Workflows */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div
              onClick={() => setActiveSection('servicing')}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-brand-500/50 cursor-pointer transition-all space-y-2 group shadow-xs"
            >
              <div className="w-8 h-8 rounded-lg bg-brand-500/20 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold">
                <Layers className="w-4 h-4" />
              </div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                Repayment Waterfall Allocator
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Execute verified repayments across Charges $\to$ Interest $\to$ Principal $\to$ Remainder with zero paise leakage.
              </p>
            </div>

            <div
              onClick={() => setActiveSection('collections')}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 cursor-pointer transition-all space-y-2 group shadow-xs"
            >
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                <PhoneCall className="w-4 h-4" />
              </div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                Fair Practices Collections Queue
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Assign recovery officers, log contact actions (08:00–19:00 IST compliance), and track Promise-to-Pay (PTP) commitments.
              </p>
            </div>

            <div
              onClick={() => setActiveSection('financial_ops')}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-violet-500/50 cursor-pointer transition-all space-y-2 group shadow-xs"
            >
              <div className="w-8 h-8 rounded-lg bg-violet-500/20 text-violet-600 dark:text-violet-400 flex items-center justify-center font-bold">
                <Landmark className="w-4 h-4" />
              </div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors">
                5-Way Financial Reconciliation
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Run daily automated cross-verification of receipts, waterfall allocations, GL entries, subledger shares, and outbox lag.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* SECTION 2: LOAN SERVICING & REPAYMENT ALLOCATION                    */}
      {/* ------------------------------------------------------------------- */}
      {activeSection === 'servicing' && (
        <div className="space-y-6">
          {/* Servicing Controls Bar */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-3 flex-1">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by Loan ID or Account #..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-brand-500"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-700 dark:text-slate-300 focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="OVERDUE">OVERDUE</option>
                <option value="DELINQUENT">DELINQUENT</option>
                <option value="SETTLED">SETTLED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </div>

            <div className="text-xs text-slate-400 font-mono">
              Displaying {filteredLoans.length} of {loans.length} active servicing accounts
            </div>
          </div>

          {/* Servicing Loans Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 uppercase font-bold tracking-wider text-[10px]">
                    <th className="py-3.5 px-4">Account #</th>
                    <th className="py-3.5 px-4">Loan ID</th>
                    <th className="py-3.5 px-4">Principal Bal</th>
                    <th className="py-3.5 px-4">DPD</th>
                    <th className="py-3.5 px-4">Bucket</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Next Due Date</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {filteredLoans.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6">
                        <EmptyState
                          icon={<Filter className="w-6 h-6 text-slate-400" />}
                          title={loans.length === 0 ? 'No Active Servicing Accounts Recorded' : 'No Servicing Accounts Match Filters'}
                          description={
                            loans.length === 0
                              ? 'There are currently 0 active loan servicing accounts in this staging database. Absence of accounts does not imply closed or settled loans.'
                              : 'No servicing accounts match your active search query or status filter. Reset filters to view all servicing accounts.'
                          }
                          action={
                            loans.length > 0 ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSearchQuery('');
                                  setStatusFilter('ALL');
                                }}
                              >
                                Reset All Filters
                              </Button>
                            ) : (
                              <Button variant="outline" size="sm" onClick={fetchServicingLoans} leftIcon={<RefreshCw className="w-3.5 h-3.5" />}>
                                Refresh Servicing Book
                              </Button>
                            )
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredLoans.map((loan) => (
                      <tr
                        key={loan.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                          selectedLoanId === Number(loan.loan_id) ? 'bg-brand-50/60 dark:bg-brand-500/10' : ''
                        }`}
                      >
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">{loan.account_number}</td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 dark:text-slate-400">#{loan.loan_id}</td>
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                          ₹{((Number(loan.current_principal_outstanding_paise)) / 100).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <span className={loan.current_dpd > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-emerald-600 dark:text-emerald-400'}>
                            {loan.current_dpd} DPD
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-bold">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] ${
                              loan.dpd_bucket === 'CURRENT'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                                : loan.dpd_bucket === 'SMA_0'
                                ? 'bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400'
                                : 'bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-400'
                            }`}
                          >
                            {loan.dpd_bucket}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              loan.status === 'ACTIVE'
                                ? 'bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 dark:bg-emerald-500/20 dark:text-emerald-400'
                                : loan.status === 'OVERDUE'
                                ? 'bg-amber-500/10 text-amber-700 border border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-400'
                                : loan.status === 'DELINQUENT'
                                ? 'bg-rose-500/10 text-rose-700 border border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-400'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {loan.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 font-mono">{loan.next_installment_due_date || 'N/A'}</td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => fetchLoanDetails(Number(loan.loan_id))}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all border border-slate-300 dark:border-slate-700"
                          >
                            Inspect Schedule
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Selected Loan Inspector */}
          {loanDetails && (
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-6">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">Loan #{loanDetails.servicingAccount?.loanId}</span>
                    <span className="text-slate-400 dark:text-slate-600">•</span>
                    <span className="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                      {loanDetails.servicingAccount?.accountNumber}
                    </span>
                  </div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">Itemized Monthly Amortisation & Waterfall Schedule</h3>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setShowAllocateModal(true)}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition-all shadow-md shadow-emerald-600/20 flex items-center gap-2"
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                    Simulate Waterfall Repayment
                  </button>

                  <button
                    onClick={() => handleGenerateQuote(loanDetails.servicingAccount?.loanId)}
                    className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all border border-slate-300 dark:border-slate-700"
                  >
                    Early Settlement Payoff Quote
                  </button>
                </div>
              </div>

              {/* Installment Schedules Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px]">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3">Principal Due</th>
                      <th className="py-2.5 px-3">Interest Due</th>
                      <th className="py-2.5 px-3">Total Installment</th>
                      <th className="py-2.5 px-3">Principal Paid</th>
                      <th className="py-2.5 px-3">Interest Paid</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                    {loanDetails.repaymentSchedule?.map((sched: any) => (
                      <tr key={sched.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{sched.installment_number}</td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{sched.due_date?.split('T')[0]}</td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                          ₹{((Number(sched.principal_due_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                          ₹{((Number(sched.interest_due_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-200">
                          ₹{((Number(sched.total_installment_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400 font-semibold">
                          ₹{((Number(sched.principal_paid_paise || 0)) / 100).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400 font-semibold">
                          ₹{((Number(sched.interest_paid_paise || 0)) / 100).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              sched.status === 'PAID'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                                : sched.status === 'PARTIALLY_PAID'
                                ? 'bg-blue-500/10 text-blue-700 dark:bg-blue-500/20 dark:text-blue-400'
                                : sched.status === 'OVERDUE'
                                ? 'bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-400'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {sched.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* SECTION 3: FAIR PRACTICES COLLECTIONS CASE MANAGEMENT               */}
      {/* ------------------------------------------------------------------- */}
      {activeSection === 'collections' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-4 h-4" />
              <span>
                <strong>RBI Fair Practices Code Enforcement:</strong> Collections contact permitted strictly between 08:00–19:00 IST.
                Staff cannot alter loan balances or ledger entries.
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">Delinquent Collections Case Queue</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Cases assigned to recovery personnel with tracked Promise-to-Pay (PTP) commitments.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px]">
                    <th className="py-3 px-4">Case UUID</th>
                    <th className="py-3 px-4">Loan ID</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4">DPD</th>
                    <th className="py-3 px-4">Total Overdue</th>
                    <th className="py-3 px-4">Assigned Officer</th>
                    <th className="py-3 px-4">Case Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                  {collectionCases.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400 dark:text-slate-500">
                        Zero open collection cases in the portfolio. All accounts performing.
                      </td>
                    </tr>
                  ) : (
                    collectionCases.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{c.case_uuid?.slice(0, 8)}...</td>
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">#{c.loan_id}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              c.priority === 'CRITICAL'
                                ? 'bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-400'
                                : c.priority === 'HIGH'
                                ? 'bg-orange-500/10 text-orange-700 dark:bg-orange-500/20 dark:text-orange-400'
                                : 'bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400'
                            }`}
                          >
                            {c.priority}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-bold text-rose-600 dark:text-rose-400">{c.current_dpd} DPD</td>
                        <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                          ₹{((Number(c.total_overdue_paise)) / 100).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{c.assigned_officer_id || 'UNASSIGNED'}</td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 text-[10px] font-bold">
                            {c.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => setSelectedCase(c)}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all border border-slate-300 dark:border-slate-700"
                          >
                            Manage Case
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* SECTION 4: 5-WAY FINANCIAL RECONCILIATION                           */}
      {/* ------------------------------------------------------------------- */}
      {activeSection === 'financial_ops' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">5-Way Financial Reconciliation Engine</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-xl">
                  Cross-verifies 5 independent financial legs: Collection Receipts $\leftrightarrow$ Repayment Allocations $\leftrightarrow$
                  General Ledger Journals $\leftrightarrow$ Subledger Co-Lender Shares $\leftrightarrow$ Fineract Outbox Queue.
                </p>
              </div>

              <button
                onClick={handleRunReconciliation}
                disabled={runningRecon}
                className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-black transition-all shadow-md shadow-violet-600/20 flex items-center gap-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${runningRecon ? 'animate-spin' : ''}`} />
                {runningRecon ? 'Running 5-Way Matching...' : 'Run Daily 5-Way Audit'}
              </button>
            </div>

            {reconResultMsg && (
              <div className="p-4 rounded-lg bg-violet-500/10 border border-violet-500/30 text-violet-700 dark:text-violet-300 text-xs font-mono">
                {reconResultMsg}
              </div>
            )}
          </div>

          {/* Reconciliation Audit Batches */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800">
              <h4 className="text-sm font-black text-slate-900 dark:text-white">Audit History & Historical Reconciliation Batches</h4>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px]">
                    <th className="py-3 px-4">Batch UUID</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Receipts Verified</th>
                    <th className="py-3 px-4">Allocated Principal</th>
                    <th className="py-3 px-4">Allocated Interest</th>
                    <th className="py-3 px-4">Lender Disbursed</th>
                    <th className="py-3 px-4">Settlement Stage</th>
                    <th className="py-3 px-4 text-right">Discrepancies</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                  {reconBatches.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400 dark:text-slate-500">
                        No reconciliation batches executed yet today.
                      </td>
                    </tr>
                  ) : (
                    reconBatches.map((batch) => (
                      <tr key={batch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{batch.batch_uuid?.slice(0, 8)}...</td>
                        <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{batch.reconciliation_date}</td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          ₹{((Number(batch.total_collections_verified_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          ₹{((Number(batch.total_allocated_principal_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          ₹{((Number(batch.total_allocated_interest_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          ₹{((Number(batch.total_lender_disbursed_paise)) / 100).toFixed(2)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              batch.is_5way_balanced
                                ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                                : 'bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400'
                            }`}
                          >
                            {batch.settlement_stage || (batch.is_5way_balanced ? 'INTERNAL_MATCHED' : 'DISCREPANCY')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-bold">
                          <span className={batch.discrepancy_count > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
                            {batch.discrepancy_count} Exceptions
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* SECTION 5: COMPLIANCE & SAFETY GATES                                */}
      {/* ------------------------------------------------------------------- */}
      {activeSection === 'compliance' && (
        <div className="space-y-6">
          <ComplianceAmlWorkspace />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Statutory Limits Monitor */}
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">RBI Master Directions Statutory Limits</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Strict structural guardrails enforced at database level.</p>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-slate-800 dark:text-slate-300">Borrower Exposure Cap (Paragraph 27)</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-mono">₹10,00,000</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Aggregate loan amount across all P2P platforms must not exceed ₹10 Lakh per borrower.
                  </p>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-slate-800 dark:text-slate-300">Single Lender Slice Limit (Paragraph 28)</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-mono">₹50,000</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Maximum exposure of a single lender to the same borrower across all P2Ps cannot exceed ₹50,000.
                  </p>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-slate-800 dark:text-slate-300">Aggregate Lender Cap (Paragraph 26)</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-mono">₹50,00,000</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Total investments by an individual lender across all P2Ps capped at ₹50 Lakh with CA net worth certificate.
                  </p>
                </div>
              </div>
            </div>

            {/* Live Financial Execution Gates */}
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center gap-3">
                <Lock className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">Fail-Closed Financial Execution Gates</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Sandbox boundary preventing accidental live money execution.</p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                {[
                  { name: 'Live Escrow Bank Transfer', active: stats?.safetyGates?.liveEscrowEnabled },
                  { name: 'Live Borrower Disbursement', active: stats?.safetyGates?.liveDisbursementEnabled },
                  { name: 'Live NACH / eNACH Debit Collections', active: stats?.safetyGates?.liveCollectionsEnabled },
                  { name: 'Live Legal NeSL eSign', active: false },
                  { name: 'Live Core Banking Posting', active: false },
                ].map((gate) => (
                  <div key={gate.name} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 flex items-center justify-between border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-800 dark:text-slate-300">{gate.name}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        gate.active
                          ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                          : 'bg-rose-500/10 text-rose-700 border border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-400'
                      }`}
                    >
                      {gate.active ? 'ACTIVE' : 'LOCKED (SANDBOX ONLY)'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Repayment Allocation Modal */}
      {showAllocateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white">Simulate Waterfall Repayment Allocation</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Allocates payment across 4 deterministic legs: Charges $\to$ Interest $\to$ Principal $\to$ Remainder.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Payment Amount (Paise)</label>
                <input
                  type="text"
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white font-mono"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  ₹{((Number(allocAmount) || 0) / 100).toFixed(2)}
                </span>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Charges Due (Paise)</label>
                <input
                  type="text"
                  value={allocCharges}
                  onChange={(e) => setAllocCharges(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>

            {allocSuccessMsg && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs">
                {allocSuccessMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setShowAllocateModal(false)}
                className="px-4 py-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteAllocation}
                disabled={allocLoading}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md shadow-emerald-600/30"
              >
                {allocLoading ? 'Allocating...' : 'Confirm Allocation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
