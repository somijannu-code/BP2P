'use client';

import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  AlertTriangle, 
  UserCheck, 
  FileCheck, 
  Scale, 
  HelpCircle, 
  CheckCircle2, 
  Clock, 
  ArrowRight, 
  Lock,
  RefreshCw,
  Eye,
  Check,
  X
} from 'lucide-react';

export default function ComplianceAmlWorkspace() {
  const [metrics, setMetrics] = useState<any>(null);
  const [cases, setCases] = useState<any[]>([]);
  const [grievances, setGrievances] = useState<any[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<'queue' | 'aml' | 'grievances' | 'regulatory'>('queue');
  const [loading, setLoading] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [resolvingTicket, setResolvingTicket] = useState<any | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [isSubmittingResolution, setIsSubmittingResolution] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [mRes, cRes, gRes] = await Promise.all([
        fetch('/api/v1/admin/compliance/metrics', { credentials: 'same-origin' }),
        fetch('/api/v1/admin/compliance/cases', { credentials: 'same-origin' }),
        fetch('/api/v1/compliance/grievances', { credentials: 'same-origin' }),
      ]);

      if (mRes.ok) {
        const mData = await mRes.json();
        setMetrics(mData);
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        setCases(cData.cases || []);
      }
      if (gRes.ok) {
        const gData = await gRes.json();
        setGrievances(gData.tickets || []);
      }
    } catch (err: any) {
      console.error('Failed to load compliance data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const sub = params.get('subtab');
      if (sub && ['queue', 'aml', 'grievances', 'regulatory'].includes(sub)) {
        setActiveSubTab(sub as any);
      }
    }
  }, []);

  const handleMakerRecommend = async (caseId: string, recommendation: string) => {
    try {
      const res = await fetch('/api/v1/admin/compliance/cases', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'RECOMMEND',
          caseId,
          makerUserId: 101,
          recommendation,
          notes: `Maker evaluated customer coordinates and recommended ${recommendation}.`,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setActionFeedback(`Maker recommendation '${recommendation}' submitted for Case ${caseId.slice(0, 8)}.`);
      fetchData();
    } catch (err: any) {
      setActionFeedback(`Error: ${err.message}`);
    }
  };

  const handleCheckerDecision = async (caseId: string, decision: string, checkerUserId: number = 202) => {
    try {
      const res = await fetch(`/api/v1/admin/compliance/cases/${caseId}/decision`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          checkerUserId,
          decision,
          decisionNotes: `Checker evaluated recommendation and issued ${decision}. Dual control segregation verified.`,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setActionFeedback(`Checker decision '${decision}' successfully applied to Case ${caseId.slice(0, 8)}.`);
      fetchData();
    } catch (err: any) {
      setActionFeedback(`Checker Error: ${err.message}`);
    }
  };

  const handleResolveTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingTicket || !resolutionNotes.trim()) return;
    setIsSubmittingResolution(true);
    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'RESOLVE',
          ticketId: resolvingTicket.id,
          resolutionSummary: resolutionNotes.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setActionFeedback(`Ticket ${resolvingTicket.ticket_number} marked as RESOLVED.`);
        setResolvingTicket(null);
        setResolutionNotes('');
        await fetchData();
      } else {
        setActionFeedback(`Failed: ${data.error || 'Could not resolve ticket'}`);
      }
    } catch (err: any) {
      setActionFeedback(`Error: ${err.message}`);
    } finally {
      setIsSubmittingResolution(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                Institutional AML & Compliance Hub
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20">
                Sandbox Mode (Simulated CoR Testbed)
              </span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">Compliance, AML Screening & Regulatory Governance</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Dual-Control Maker-Checker • Sanctions Sources Register • RBI Directions 2025 Paragraphs 26, 51–53 • DPDP Phased Commencement
            </p>
          </div>
          <button
            onClick={fetchData}
            disabled={loading}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium flex items-center gap-1.5 transition shrink-0 border border-slate-300 dark:border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Telemetry
          </button>
        </div>

        {/* Live Operational Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-5">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/60">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block">Maker-Checker Queue</span>
            <span className="text-lg font-bold font-mono text-slate-900 dark:text-white mt-0.5 block">
              {metrics ? (metrics.cases?.pendingChecker ?? 0) : '--'}
            </span>
            <span className="text-[10px] text-amber-600 dark:text-amber-400">Awaiting Checker</span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/60">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block">Approved Cases</span>
            <span className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block">
              {metrics ? (metrics.cases?.checkerApproved ?? 0) : '--'}
            </span>
            <span className="text-[10px] text-slate-500">Dual-Control Cleared</span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/60">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block">High-Risk Profiles</span>
            <span className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5 block">
              {metrics ? (metrics.risk?.high ?? 0) : '--'}
            </span>
            <span className="text-[10px] text-amber-600 dark:text-amber-400">Mandatory EDD</span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/60">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block">Watchlist Alerts</span>
            <span className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5 block">
              {metrics ? ((metrics.sanctions?.confirmedMatches ?? 0) + (metrics.sanctions?.potentialMatches ?? 0)) : '--'}
            </span>
            <span className="text-[10px] text-rose-600 dark:text-rose-400">UNSC & UAPA</span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/60 col-span-2 sm:col-span-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block">Grievance Tickets</span>
            <span className="text-lg font-bold font-mono text-slate-900 dark:text-white mt-0.5 block">
              {grievances.length}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">1-Month Statutory Max</span>
          </div>
        </div>

        {actionFeedback && (
          <div className="mt-4 p-3 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs flex justify-between items-center">
            <span>{actionFeedback}</span>
            <button onClick={() => setActionFeedback(null)} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Navigation Subtabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 space-x-1">
        <button
          onClick={() => setActiveSubTab('queue')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition ${
            activeSubTab === 'queue'
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Maker-Checker Dual Control Queue ({cases.length})
        </button>
        <button
          onClick={() => setActiveSubTab('aml')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition ${
            activeSubTab === 'aml'
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Sanctions & PEP Screening Ledger
        </button>
        <button
          onClick={() => setActiveSubTab('grievances')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition ${
            activeSubTab === 'grievances'
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Customer Grievance & Ombudsman Queue ({grievances.length})
        </button>
        <button
          onClick={() => setActiveSubTab('regulatory')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition ${
            activeSubTab === 'regulatory'
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Authoritative Regulatory Register
        </button>
      </div>

      {/* Tab Content 1: Maker-Checker Queue */}
      {activeSubTab === 'queue' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Dual-Control Case Adjudication</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">Enforcing Segregation of Duties: Maker ≠ Checker (Self-approval strictly rejected)</p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Total Cases: {cases.length}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-3">Case ID</th>
                  <th className="p-3">Applicant Name</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Risk Tier</th>
                  <th className="p-3">Assigned Maker</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Adjudication Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {cases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      Zero pending maker-checker tasks. Clean compliance queue.
                    </td>
                  </tr>
                ) : (
                  cases.map(c => (
                    <tr key={c.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-white">{c.id.slice(0, 8)}...</td>
                      <td className="p-3 font-medium text-slate-200">{c.applicant_name}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800 border border-slate-700 text-slate-300 font-mono">
                          {c.case_type}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.risk_category === 'HIGH' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                          c.risk_category === 'MEDIUM' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                          'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        }`}>
                          {c.risk_category || 'LOW'}
                        </span>
                      </td>
                      <td className="p-3 text-slate-400 font-mono">User #{c.maker_id}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.status === 'CHECKER_APPROVED' ? 'text-emerald-400' :
                          c.status === 'CHECKER_REJECTED' ? 'text-rose-400' :
                          c.status === 'PENDING_CHECKER' ? 'text-amber-400' :
                          'text-slate-400'
                        }`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        {c.status === 'PENDING_MAKER' ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleMakerRecommend(c.id, 'APPROVE')}
                              className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-[11px] font-medium"
                            >
                              Maker Recommend Approve
                            </button>
                            <button
                              onClick={() => handleMakerRecommend(c.id, 'REJECT')}
                              className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-medium"
                            >
                              Maker Reject
                            </button>
                          </div>
                        ) : c.status === 'PENDING_CHECKER' ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleCheckerDecision(c.id, 'APPROVED', 202)}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-medium flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" /> Checker Approve
                            </button>
                            <button
                              onClick={() => handleCheckerDecision(c.id, 'APPROVED', 101)} // Simulates illegal self-approval!
                              title="Test Maker-Checker Self-Approval Block"
                              className="px-1.5 py-1 bg-slate-800 hover:bg-red-900/40 text-red-400 rounded text-[10px] border border-red-500/30"
                            >
                              Test Self-Approve Block
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-emerald-400 font-semibold">Decision Locked</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content 2: AML Sanctions & Watchlist */}
      {activeSubTab === 'aml' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 transition-colors">
          <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Statutory Sanctions & PEP Screening Source Register</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">UNSC 1267, 1988, 1718, and MHA UAPA Schedule IV designated lists with fail-safe monitoring</p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
              Active Sources: UN-1267 • UN-1988 • UN-1718 • MHA-UAPA • PEP
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-300 block mb-1">UN Security Council 1267/1988/1718</span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Official consolidated sanctions list for designated terrorist individuals and entities.</p>
              <div className="mt-2 text-xs font-mono text-emerald-600 dark:text-emerald-400">Simulator Status: SCREENING_ACTIVE (Fail-Safe Guarded)</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-300 block mb-1">MHA UAPA Fourth Schedule</span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Ministry of Home Affairs domestic notifications under Unlawful Activities (Prevention) Act §35 & §51A.</p>
              <div className="mt-2 text-xs font-mono text-emerald-600 dark:text-emerald-400">Simulator Status: REGISTER_ACTIVE</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-300 block mb-1">Politically Exposed Persons (PEP)</span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Domestic & foreign public officials under RBI KYC §41. Mandates EDD & Senior Approval (Non-automatic rejection).</p>
              <div className="mt-2 text-xs font-mono text-blue-600 dark:text-blue-400">Mandatory Protocol: EDD Required</div>
            </div>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400">
            <strong>Fail-Safe Invariant:</strong> Any query failure or stale source (&gt;24h refresh gap) automatically blocks automated approval and routes the participant to manual compliance review.
          </div>
        </div>
      )}

      {/* Tab Content 3: Grievance Redressal */}
      {activeSubTab === 'grievances' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden transition-colors">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Customer Grievance Redressal Queue</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">RBI NBFC-P2P Directions 2025 Paragraphs 51–53 (Statutory Max: 30 Days • Grievance Redressal Officer Disposal)</p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{grievances.length} Tickets</span>
          </div>

          <div className="p-3 bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200 dark:border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 flex justify-between items-center">
            <span>
              <strong>Grievance Officer SLA:</strong> Complaints are acknowledged within the 48-hour internal service target (non-statutory) and must be disposed within the statutory maximum of one month (30 calendar days) pursuant to Paragraph 51. Unresolved complaints beyond one month may be escalated to the RBI Regional Office (Paragraph 52) or, where eligible under scheme jurisdiction criteria, to the Reserve Bank – Integrated Ombudsman Scheme (Paragraph 53).
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-3">Ticket #</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Subject</th>
                  <th className="p-3">Priority</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Statutory Due</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                {grievances.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500 font-sans">
                      No active grievance tickets. Zero customer complaints pending.
                    </td>
                  </tr>
                ) : (
                  grievances.map(g => (
                    <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 text-slate-900 dark:text-white font-bold">{g.ticket_number}</td>
                      <td className="p-3 font-sans">{g.category}</td>
                      <td className="p-3 font-sans text-slate-700 dark:text-slate-300">{g.subject}</td>
                      <td className="p-3">{g.priority}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          g.status === 'RESOLVED' ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-transparent' : 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-transparent'
                        }`}>
                          {g.status}
                        </span>
                      </td>
                      <td className="p-3 text-slate-500 dark:text-slate-400">
                        {new Date(g.resolution_due_at).toLocaleDateString()}
                      </td>
                      <td className="p-3 text-right">
                        {g.status !== 'RESOLVED' ? (
                          <button
                            onClick={() => {
                              setResolvingTicket(g);
                              setResolutionNotes('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                          >
                            Resolve
                          </button>
                        ) : (
                          <span className="text-slate-400 font-sans text-[11px]">Disposed</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* GRO Ticket Resolution Modal */}
          {resolvingTicket && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
                <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Resolve Grievance Ticket
                    </h3>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      {resolvingTicket.ticket_number} • {resolvingTicket.category}
                    </p>
                  </div>
                  <button
                    onClick={() => setResolvingTicket(null)}
                    className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="text-slate-500 font-semibold uppercase tracking-wider block">Subject</span>
                    <p className="text-slate-800 dark:text-slate-200 font-medium">{resolvingTicket.subject}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold uppercase tracking-wider block">Customer Grievance</span>
                    <p className="text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                      {resolvingTicket.description}
                    </p>
                  </div>
                </div>

                <form onSubmit={handleResolveTicket} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      GRO Resolution Summary & Remedial Action <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={resolutionNotes}
                      onChange={(e) => setResolutionNotes(e.target.value)}
                      placeholder="Detail the investigation findings, corrective adjustments made, and customer communication..."
                      className="w-full text-xs p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setResolvingTicket(null)}
                      className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingResolution || !resolutionNotes.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition"
                    >
                      {isSubmittingResolution && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      Confirm Resolution & Close Ticket
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab Content 4: Regulatory Sources */}
      {activeSubTab === 'regulatory' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs transition-colors">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Authoritative Regulatory Source Register</h4>
            <p className="text-slate-500 dark:text-slate-400">Exact paragraph mappings of governing statutory authorities (RBI 2025 Master Directions, PMLA 2002 & DPDP Phased Commencement)</p>
          </div>

          <div className="space-y-3 text-slate-700 dark:text-slate-300">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white block">1. RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)</span>
              <span className="text-slate-600 dark:text-slate-400">
                • <strong>Paragraph 12 &amp; 13</strong>: Mandatory Certificate of Registration (CoR, Para 12) and Minimum Net Owned Fund of ₹2 Crore (NOF, Para 13).
                <br />• <strong>Paragraph 23(1) &amp; 23(2)</strong>: Participant due diligence and borrower credit assessment.
                <br />• <strong>Paragraph 23(3)</strong>: Direct statutory requirement for prior and explicit participant consent to access credit information.
                <br />• <strong>Paragraph 37</strong>: Dual escrow account mechanism and participant bank-account verification/identification with suitable safeguards.
                <br />• <strong>Paragraph 39</strong>: Credit Information Company (CIC) reporting &amp; mandatory agreement consent clauses under CICRA §15(1) <em>(Sandbox/Staging: Simulated providers only; live bureau reporting NOT_TESTED)</em>.
                <br />• <strong>Paragraph 40 &amp; 40(1)(i)</strong>: Transparency &amp; participant disclosures (marketplace risk profile and explicit consent for borrower personal identity disclosure to lenders).
                <br />• <strong>Paragraph 44–46</strong>: Broader Fair Practices Code obligations &amp; explicit lender risk declaration (Para 46).
                <br />• <strong>Paragraph 47</strong>: Code of Conduct for Recovery (08:00–19:00 IST contact window, prohibition of harassment; distinct from complete Fair Practices Code).
                <br />• <strong>Paragraph 51–53</strong>: Board-approved grievance policy &amp; 1-month disposal max (Para 51), public GRO &amp; RBI escalation notice (Para 52), and RB-IOS Ombudsman applicability (Para 53).
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white block">2. RBI Master Direction – KYC Directions, 2025 (RBI/DOR/2025-26/361)</span>
              <span className="text-slate-600 dark:text-slate-400">
                • <strong>Section 15–16</strong>: CIP procedures, masked Aadhaar storage, and OVD validation.
                <br />• <strong>Paragraph 17(10)</strong>: Conditional verification of PAN if obtained through issuing authority facility (Income-tax Act, 2025 §262).
                <br />• <strong>Section 33</strong>: Entity-specific beneficial ownership thresholds (Company/Partnership/LLP: &gt;10%, Trust: &ge;10%).
                <br />• <strong>Section 41–42</strong>: Non-automatic rejection of PEPs, mandatory EDD & Senior Management approval.
                <br />• <strong>Section 58</strong>: 5-year post-cessation record retention.
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white block">3. Prevention of Money Laundering Act, 2002 (PMLA) & Rules 2005</span>
              <span className="text-slate-600 dark:text-slate-400">
                • <strong>Section 12(1)(a)</strong>: Transaction records retention clock (5 years from transaction execution date).
                <br />• <strong>Section 12(1)(c) & (e)</strong>: Identity and relationship records retention clock (5 years from LATER of relationship cessation or account closure).
                <br />• <strong>PML Rules Rule 9(3)</strong>: Entity-specific beneficial ownership determination.
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white block">4. Digital Personal Data Protection Act, 2023 (Gazette Notification G.S.R. 843(E))</span>
              <span className="text-slate-600 dark:text-slate-400">
                • <strong>13 Nov 2025</strong>: Phase 1 Preliminary provisions & DPBI setup (IN_FORCE).
                <br />• <strong>13 Nov 2026</strong>: Phase 2 Section 6(9) Consent Manager Registration & Section 27(1)(d) DPBI voluntary undertakings (IN_FORCE).
                <br />• <strong>13 May 2027</strong>: Phase 3 Sections 3–5, 6(1)–(8) [including Section 6(4)–(6) Consent Withdrawal], 7–17 (FUTURE_COMMENCEMENT - Internal privacy controls operating proactively).
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white block">5. Purpose Legal-Basis Governance & Regulatory Reference Corrections (Phase 7.2.4)</span>
              <span className="text-slate-600 dark:text-slate-400">
                • <strong>Corrected Citations</strong>: RBI Para 23(3) for bureau inquiry consent; CICRA §20 for privacy principles; RBI Para 46 for lender risk declaration; RBI Para 37 for escrow/bank account verification.
                <br />• <strong>Income-tax Act, 2025 §262</strong>: Replaces 1961 Act; conditional PAN verification under RBI KYC Para 17(10) if obtained.
                <br />• <strong>Entity Applicability</strong>: Distinguishes Licensed NBFC-P2P, Software Operator, Escrow Trustee Bank, and CICs; applies ENTITY_APPLICABILITY_UNVERIFIED for unverified platform roles.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
