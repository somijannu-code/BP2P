'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileText,
  Landmark,
  CreditCard,
  Layers,
  Server,
} from 'lucide-react';

type OfficialProviderStatus =
  | 'CONNECTED_AND_VERIFIED'
  | 'CONNECTED_NOT_VERIFIED'
  | 'NOT_CONFIGURED'
  | 'DEGRADED'
  | 'SIMULATED'
  | 'NOT_TESTED';

interface ProviderStatusRow {
  providerKey: string;
  providerName: string;
  category: string;
  environment: string;
  status: OfficialProviderStatus;
  lastVerifiedAt: string | null;
  lastFailureAt: string | null;
  errorSummary: string | null;
  healthCheckResult: Record<string, string | number | boolean | null>;
  liveExecutionGateLocked: boolean;
}

function getStatusBadgeClasses(status: OfficialProviderStatus): string {
  switch (status) {
    case 'CONNECTED_AND_VERIFIED':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800';
    case 'CONNECTED_NOT_VERIFIED':
      return 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800';
    case 'SIMULATED':
      return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800';
    case 'DEGRADED':
      return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800';
    case 'NOT_CONFIGURED':
    case 'NOT_TESTED':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      dateStyle: 'short',
      timeStyle: 'medium',
    });
  } catch {
    return iso;
  }
}

export default function IntegrationAdminConsole() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [reconciling, setReconciling] = useState<boolean>(false);
  const [trialBalancing, setTrialBalancing] = useState<boolean>(false);
  const [reconResult, setReconResult] = useState<any>(null);
  const [trialReport, setTrialReport] = useState<any>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'info' | 'error' } | null>(null);

  const showNotification = (message: string, type: 'info' | 'error' = 'info') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 5000);
  };

  const getCsrfHeader = (): Record<string, string> => {
    if (typeof document === 'undefined') return {};
    const match =
      document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
      document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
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
    } catch {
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
        showNotification('SIMULATED Escrow Reconciliation completed (sandbox only — no live bank settlement).', 'info');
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
        const modeLabel = json.report?.mode === 'LIVE_FINERACT' ? 'Live Fineract' : 'SIMULATED Sandbox';
        showNotification(
          json.report?.allAccountsMatch
            ? `${modeLabel} GL trial balance check completed (internal ledger balanced).`
            : `${modeLabel} GL variance detected: ${json.report?.exceptionsRaised || 1} exception(s) recorded.`,
          json.report?.allAccountsMatch ? 'info' : 'error'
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

  const providers: ProviderStatusRow[] = Array.isArray(data?.providers) ? data.providers : [];
  const fineractProvider = providers.find((p) => p.providerKey === 'apache_fineract');

  return (
    <div className="space-y-6">
      {/* Toast Notification (neutral amber/slate for info, rose for errors; never misleading green for simulations) */}
      {notification && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-lg shadow-xl border flex items-center gap-3 transition-all ${
            notification.type === 'info'
              ? 'bg-slate-900 text-amber-200 border-amber-700/70'
              : 'bg-rose-950 text-rose-200 border-rose-800'
          }`}
        >
          <AlertTriangle className={`w-5 h-5 ${notification.type === 'info' ? 'text-amber-400' : 'text-rose-400'}`} />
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
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                ENV: {String(gate.environment || 'sandbox').toUpperCase()}
              </span>
            </div>
            <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              External Infrastructure &amp; Provider Connectivity Status
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-3xl leading-relaxed">
              Enforcing RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) &amp; fail-closed financial gates.
              Simulated and unconfigured providers are explicitly labeled below — live customer-money movement remains blocked pending RBI CoR, ₹2 Cr NOF, and trustee escrow execution.
            </p>
          </div>

          <button
            onClick={fetchIntegrations}
            className="self-start md:self-center px-4 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
          >
            <RefreshCw className="w-4 h-4 text-brand-600 dark:text-brand-400" />
            Refresh Live Probes
          </button>
        </div>

        {/* Gate Matrix Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6 pt-6 border-t border-slate-200 dark:border-slate-800">
          {[
            { label: 'Escrow Transfer', enabled: gate.liveEscrowEnabled },
            { label: 'Disbursement', enabled: gate.liveDisbursementEnabled },
            { label: 'eNACH Collection', enabled: gate.liveCollectionsEnabled },
            { label: 'NeSL eSign', enabled: gate.liveESignEnabled },
            { label: 'Fineract GL Post', enabled: gate.liveFineractPostingEnabled },
          ].map((g) => (
            <div key={g.label} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">{g.label}</span>
              <div className="flex items-center gap-1.5 mt-1 font-extrabold text-xs text-rose-600 dark:text-rose-400">
                <Lock className="w-3.5 h-3.5" />
                {g.enabled ? 'LIVE ENABLED' : 'LOCKED (SANDBOX)'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Authoritative 6-State Provider Connectivity Table (Phase 13.2 Section 11) */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                Provider Connectivity &amp; Verification Matrix
              </h3>
              <p className="text-[11px] text-slate-500">
                Strict statuses: CONNECTED_AND_VERIFIED, CONNECTED_NOT_VERIFIED, NOT_CONFIGURED, DEGRADED, SIMULATED, NOT_TESTED
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500">{providers.length} Providers Tracked</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-3">Provider</th>
                <th className="py-2.5 px-3">Env</th>
                <th className="py-2.5 px-3">Connection Status</th>
                <th className="py-2.5 px-3">Last Verified</th>
                <th className="py-2.5 px-3">Last Failure</th>
                <th className="py-2.5 pl-3">Health Check / Non-Sensitive Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {providers.map((p) => (
                <tr key={p.providerKey} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                  <td className="py-3 pr-3">
                    <div className="font-bold text-slate-900 dark:text-white">{p.providerName}</div>
                    <div className="text-[10px] text-slate-400 font-mono">{p.category}</div>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] uppercase text-slate-600 dark:text-slate-300">
                    {p.environment}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${getStatusBadgeClasses(
                        p.status
                      )}`}
                    >
                      {p.status === 'CONNECTED_AND_VERIFIED' && <CheckCircle2 className="w-3 h-3" />}
                      {p.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {formatTimestamp(p.lastVerifiedAt)}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {formatTimestamp(p.lastFailureAt)}
                  </td>
                  <td className="py-3 pl-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                    {p.errorSummary ? (
                      <span className="text-rose-600 dark:text-rose-400 font-medium">{p.errorSummary}</span>
                    ) : (
                      <span className="font-mono text-[10px] text-slate-500">
                        {Object.entries(p.healthCheckResult || {})
                          .filter(([, v]) => v !== null && v !== undefined)
                          .map(([k, v]) => `${k}=${String(v)}`)
                          .join(' · ')}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4 Pillars Integration Grid (Truthfully Labeled — Zero Misleading Green Indicators for Simulated Providers) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Pillar 1: Trustee Escrow Infrastructure */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Landmark className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Trustee Escrow (Dual Account)
                </h3>
                <p className="text-[11px] text-slate-500">ICICI Trusteeship Services — SIMULATED</p>
              </div>
            </div>

            <button
              onClick={handleRunReconciliation}
              disabled={reconciling}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              Run Sandbox Recon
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
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      SIMULATED · {acc.account_type}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">IFSC: {acc.ifsc_code} · {acc.bank_name}</span>
                </div>

                <div className="text-right">
                  <span className="text-xs text-slate-400 block font-medium">Sandbox Balance</span>
                  <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                    ₹{(Number(acc.reported_balance_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {reconResult && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-amber-300/60 dark:border-amber-800/60 text-slate-800 dark:text-white text-xs space-y-2 mt-4">
              <div className="flex items-center justify-between font-bold">
                <span className="text-slate-600 dark:text-slate-300">Sandbox Recon Date: {reconResult.reconciliationDate}</span>
                <span className="px-2 py-0.5 rounded font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  SIMULATED · {reconResult.status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>Matched Records: <strong>{reconResult.matchedCount}</strong></div>
                <div>Discrepancies Flagged: <strong className="text-amber-600 dark:text-amber-400">{reconResult.unmatchedCount}</strong></div>
              </div>
            </div>
          )}
        </div>

        {/* Pillar 2: Digital Loan Agreements & eSign */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Digital Loan Agreements &amp; eSign
                </h3>
                <p className="text-[11px] text-slate-500">NeSL / Aadhaar OTP Target Adapter</p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800">
              SIMULATED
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
              <span className="text-[10px] font-bold text-slate-500 uppercase">Sandbox Signed</span>
              <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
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
              <strong className="text-slate-800 dark:text-slate-200">SHA-256 Document Hashing</strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Live NeSL Gateway:</span>
              <strong className="text-amber-700 dark:text-amber-400">SIMULATED (LIVE GATE LOCKED)</strong>
            </div>
          </div>
        </div>

        {/* Pillar 3: Repayment Collections & Mandates */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  Repayment Collections &amp; Mandates
                </h3>
                <p className="text-[11px] text-slate-500">NPCI eNACH Autopay &amp; UPI Autopay</p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800">
              SIMULATED
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Sandbox Active Mandates</span>
              <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                {data?.mandateCounts?.['ACTIVE'] || 0}
              </div>
              <span className="text-[10px] text-slate-500">Live NPCI debit disabled</span>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[10px] font-bold text-amber-500 uppercase">Pending Mandates</span>
              <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
                {data?.mandateCounts?.['PENDING_VERIFICATION'] || 0}
              </div>
              <span className="text-[10px] text-slate-500">Awaiting Sandbox / Bank Approval</span>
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
              <span>Paid Installments (Synthetic):</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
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
                <p className="text-[11px] text-slate-500">
                  Status: {fineractProvider?.status || 'NOT_CONFIGURED'}
                </p>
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
              <span className="text-[10px] font-bold text-slate-500 uppercase">Published</span>
              <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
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
                {data?.glMappings?.length || 0} Accounts Configured
              </strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Fineract Platform Tenant:</span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {String(fineractProvider?.healthCheckResult?.tenantId || 'default')}
              </strong>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Live Fineract Connectivity:</span>
              <strong className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                {fineractProvider?.status || 'NOT_CONFIGURED'}
              </strong>
            </div>
          </div>

          {trialReport && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-white text-xs space-y-2 mt-4">
              <div className="flex items-center justify-between font-bold">
                <span className="text-slate-600 dark:text-slate-300">
                  GL Trial Balance ({trialReport.mode === 'LIVE_FINERACT' ? 'LIVE FINERACT' : 'SIMULATED SANDBOX'})
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-extrabold ${
                    !trialReport.allAccountsMatch
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : trialReport.mode === 'LIVE_FINERACT'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {!trialReport.allAccountsMatch
                    ? 'MISMATCH'
                    : trialReport.mode === 'LIVE_FINERACT'
                    ? 'VERIFIED BALANCED'
                    : 'SIMULATED BALANCED'}
                </span>
              </div>
              <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                {trialReport.accounts.slice(0, 4).map((acc: any) => (
                  <div key={acc.accountCode} className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {acc.accountCode} ({String(acc.accountName || '').substring(0, 24)}):
                    </span>
                    <span className={acc.isBalanced ? 'text-slate-700 dark:text-slate-200' : 'text-rose-600 dark:text-rose-400'}>
                      Diff: ₹{(Number(acc.differencePaise) / 100).toFixed(2)}
                    </span>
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
