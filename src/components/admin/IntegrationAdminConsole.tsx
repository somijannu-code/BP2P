'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  ShieldCheck, Lock, CheckCircle2, AlertTriangle, RefreshCw, 
  FileText, Landmark, CreditCard, Layers, ExternalLink, ArrowRight, Activity
} from 'lucide-react';

export default function IntegrationAdminConsole() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [reconciling, setReconciling] = useState<boolean>(false);
  const [trialBalancing, setTrialBalancing] = useState<boolean>(false);
  const [reconResult, setReconResult] = useState<any>(null);
  const [trialReport, setTrialReport] = useState<any>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const getCsrfHeader = (): Record<string, string> => {
    if (typeof document === 'undefined') return {};
    const match = document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
    return match ? { 'x-csrf-token': match[1] } : {};
  };

  const fetchIntegrations = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/integrations', { credentials: 'same-origin' });
      const json = await res.json();
      if (json.success) {
        setData(json);
      } else {
        showNotification(json.error || 'Failed to load integration status', 'error');
      }
    } catch (err: any) {
      showNotification('Network error loading integration console', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchIntegrations();
  }, [fetchIntegrations]);

  const handleRunReconciliation = async () => {
    setReconciling(true);
    try {
      const res = await fetch('/api/v1/admin/integrations', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({ action: 'RUN_RECONCILIATION' }),
      });
      const json = await res.json();
      if (json.success) {
        setReconResult(json.summary);
        showNotification('Sandbox Escrow Reconciliation simulation completed (not live bank settlement).');
        await fetchIntegrations();
      } else {
        showNotification(json.error || 'Reconciliation failed', 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setReconciling(false);
    }
  };

  const handleCompareTrialBalance = async () => {
    setTrialBalancing(true);
    try {
      const res = await fetch('/api/v1/admin/integrations', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({ action: 'COMPARE_TRIAL_BALANCE' }),
      });
      const json = await res.json();
      if (json.success) {
        setTrialReport(json.report);
        const modeLabel = json.report?.mode === 'LIVE_FINERACT' ? 'Live Fineract' : 'Sandbox Simulator';
        showNotification(
          json.report?.allAccountsMatch
            ? `${modeLabel} GL trial balance check completed (internal ledger balanced).`
            : `${modeLabel} GL variance detected: ${json.report?.exceptionsRaised || 1} exception(s) recorded.`,
          json.report?.allAccountsMatch ? 'success' : 'error'
        );
      } else {
        showNotification(json.error || 'Trial balance check failed', 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setTrialBalancing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 space-y-4">
        <RefreshCw className="w-8 h-8 text-brand-600 animate-spin" />
        <p className="text-sm font-semibold text-slate-500">Querying Institutional Integrations & Safety Gate Status...</p>
      </div>
    );
  }

  const gate = data?.gateStatus || {
    environment: 'sandbox',
    liveEscrowEnabled: false,
    liveDisbursementEnabled: false,
    liveCollectionsEnabled: false,
    liveESignEnabled: false,
    liveFineractPostingEnabled: false,
    isCompletelyLocked: true,
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {notification && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-lg shadow-xl border flex items-center gap-3 transition-all ${
            notification.type === 'success'
              ? 'bg-emerald-950 text-emerald-200 border-emerald-800'
              : 'bg-rose-950 text-rose-200 border-rose-800'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-400" />
          )}
          <span className="text-xs font-bold">{notification.message}</span>
        </div>
      )}

      {/* Central Financial Safety Gate Banner */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/40 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                Live Financial Execution Gate Locked (Fail-Closed)
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">ENV: {gate.environment.toUpperCase()}</span>
            </div>
            <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              Institutional Integration Administration
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-2xl leading-relaxed">
              Enforcing RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370), Digital Lending Guidelines & fail-closed live execution gates. All financial operations in Phase 5 run under strict sandbox simulation.
            </p>
          </div>

          <button
            onClick={fetchIntegrations}
            className="self-start md:self-center px-4 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
          >
            <RefreshCw className="w-4 h-4 text-brand-600 dark:text-brand-400" />
            Refresh Telemetry
          </button>
        </div>

        {/* Gate Matrix Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6 pt-6 border-t border-slate-200 dark:border-slate-800">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">Escrow Transfer</span>
            <div className="flex items-center gap-1.5 mt-1 font-extrabold text-xs text-rose-600 dark:text-rose-400">
              <Lock className="w-3.5 h-3.5" />
              {gate.liveEscrowEnabled ? 'LIVE ENABLED' : 'LOCKED (SANDBOX)'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">Disbursement</span>
            <div className="flex items-center gap-1.5 mt-1 font-extrabold text-xs text-rose-600 dark:text-rose-400">
              <Lock className="w-3.5 h-3.5" />
              {gate.liveDisbursementEnabled ? 'LIVE ENABLED' : 'LOCKED (SANDBOX)'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">eNACH Collection</span>
            <div className="flex items-center gap-1.5 mt-1 font-extrabold text-xs text-rose-600 dark:text-rose-400">
              <Lock className="w-3.5 h-3.5" />
              {gate.liveCollectionsEnabled ? 'LIVE ENABLED' : 'LOCKED (SANDBOX)'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">NeSL eSign</span>
            <div className="flex items-center gap-1.5 mt-1 font-extrabold text-xs text-rose-600 dark:text-rose-400">
              <Lock className="w-3.5 h-3.5" />
              {gate.liveESignEnabled ? 'LIVE ENABLED' : 'LOCKED (SANDBOX)'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">Fineract GL Post</span>
            <div className="flex items-center gap-1.5 mt-1 font-extrabold text-xs text-rose-600 dark:text-rose-400">
              <Lock className="w-3.5 h-3.5" />
              {gate.liveFineractPostingEnabled ? 'LIVE ENABLED' : 'LOCKED (SANDBOX)'}
            </div>
          </div>
        </div>
      </div>

      {/* 4 Pillars Integration Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Pillar 1: Trustee Escrow Infrastructure */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <Landmark className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Trustee Escrow (Dual Account)
                </h3>
                <p className="text-[11px] text-slate-500">ICICI Trusteeship Services Limited</p>
              </div>
            </div>

            <button
              onClick={handleRunReconciliation}
              disabled={reconciling}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              Run 3-Way Recon
            </button>
          </div>

          <div className="space-y-3">
            {data?.escrowAccounts?.map((acc: any) => (
              <div
                key={acc.id}
                className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">{acc.account_number}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                      {acc.account_type}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">IFSC: {acc.ifsc_code} • {acc.bank_name}</span>
                </div>

                <div className="text-right">
                  <span className="text-xs text-slate-400 block font-medium">Reported Balance</span>
                  <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                    ₹{(Number(acc.reported_balance_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {reconResult && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-white text-xs space-y-2 mt-4">
              <div className="flex items-center justify-between font-bold">
                <span className="text-slate-600 dark:text-slate-300">Reconciliation Date: {reconResult.reconciliationDate}</span>
                <span className={`px-2 py-0.5 rounded font-extrabold ${reconResult.status === 'MATCHED' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>
                  {reconResult.status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>Matched Records: <strong className="text-emerald-600 dark:text-emerald-400">{reconResult.matchedCount}</strong></div>
                <div>Discrepancies Flagged: <strong className="text-amber-600 dark:text-amber-400">{reconResult.unmatchedCount}</strong></div>
              </div>
            </div>
          )}
        </div>

        {/* Pillar 2: Digital Loan Agreements & eSign */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-purple-50 dark:bg-purple-950 flex items-center justify-center text-purple-600 dark:text-purple-400">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Digital Loan Agreements & eSign
                </h3>
                <p className="text-[11px] text-slate-500">NeSL / Aadhaar OTP Target Adapter</p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">
              IT Act 2000 § 10A
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Generated</span>
              <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
                {data?.esignCounts?.['GENERATED'] || 0}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-amber-500 uppercase">Sent for Sign</span>
              <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-1">
                {data?.esignCounts?.['SENT_FOR_SIGNATURE'] || 0}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-emerald-500 uppercase">Fully Signed</span>
              <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                {data?.esignCounts?.['FULLY_SIGNED'] || 0}
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Active Template:</span>
              <strong className="font-mono text-[11px]">AGR_TPL_P2P_2025_V1</strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Cryptographic Digest:</span>
              <strong className="text-emerald-600 dark:text-emerald-400">SHA-256 Document Hashing</strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Webhook Replay Guard:</span>
              <strong className="text-emerald-600 dark:text-emerald-400">HMAC-SHA256 & 5m Freshness</strong>
            </div>
          </div>
        </div>

        {/* Pillar 3: Repayment Collections & Mandates */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Repayment Collections & Mandates
                </h3>
                <p className="text-[11px] text-slate-500">NPCI eNACH Autopay & UPI Autopay</p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              NPCI Compliant
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Active Mandates</span>
              <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                {data?.mandateCounts?.['ACTIVE'] || 0}
              </div>
              <span className="text-[10px] text-slate-500">eNACH Netbanking / Debit Card</span>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Pending Mandates</span>
              <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
                {data?.mandateCounts?.['PENDING_VERIFICATION'] || 0}
              </div>
              <span className="text-[10px] text-slate-500">Awaiting Bank Verification</span>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Amortization Formula:</span>
              <strong className="text-slate-800 dark:text-slate-200">Integer-Paise Reducing Balance</strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Scheduled Installments:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {data?.scheduleStats?.find((s: any) => s.status === 'SCHEDULED' || s.status === 'PENDING')?.count || 0}
              </strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Paid Installments:</span>
              <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                {data?.scheduleStats?.find((s: any) => s.status === 'PAID')?.count || 0}
              </strong>
            </div>
          </div>
        </div>

        {/* Pillar 4: Apache Fineract Synchronization */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Apache Fineract Synchronization
                </h3>
                <p className="text-[11px] text-slate-500">Core Banking General Ledger Mirror</p>
              </div>
            </div>

            <button
              onClick={handleCompareTrialBalance}
              disabled={trialBalancing}
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-500/20 flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${trialBalancing ? 'animate-spin' : ''}`} />
              Check Trial Balance
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-emerald-500 uppercase">Published</span>
              <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                {data?.outboxCounts?.['PUBLISHED'] || 0}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-amber-500 uppercase">Pending</span>
              <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-1">
                {data?.outboxCounts?.['PENDING'] || 0}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-rose-500 uppercase">Dead Letter</span>
              <div className="text-xl font-black text-rose-600 dark:text-rose-400 mt-1">
                {data?.outboxCounts?.['DEAD_LETTER'] || 0}
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Mapped GL Accounts:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {data?.glMappings?.length || 6} Accounts Configured
              </strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Fineract Platform Tenant:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">default</strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Outbox Event Pattern:</span>
              <strong className="text-emerald-600 dark:text-emerald-400">Transactional Outbox Consumer</strong>
            </div>
          </div>

          {trialReport && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-white text-xs space-y-2 mt-4">
              <div className="flex items-center justify-between font-bold">
                <span className="text-slate-600 dark:text-slate-300">GL Trial Balance Reconciliation</span>
                <span className="px-2 py-0.5 rounded font-extrabold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  {trialReport.allAccountsMatch ? '100% BALANCED' : 'MISMATCH'}
                </span>
              </div>
              <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                {trialReport.accounts.slice(0, 4).map((acc: any) => (
                  <div key={acc.accountCode} className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{acc.accountCode} ({acc.accountName.substring(0, 24)}...):</span>
                    <span className="text-emerald-600 dark:text-emerald-400">Diff: ₹{(Number(acc.differencePaise) / 100).toFixed(2)} ✓</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
