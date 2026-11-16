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

  const fetchData = async () => {
    setLoading(true);
    try {
      const [mRes, cRes, gRes] = await Promise.all([
        fetch('/api/v1/admin/compliance/metrics', { headers: { 'x-user-role': 'ADMIN' } }),
        fetch('/api/v1/admin/compliance/cases', { headers: { 'x-user-role': 'ADMIN' } }),
        fetch('/api/v1/compliance/grievances', { headers: { 'x-user-role': 'ADMIN' } }),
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
  }, []);

  const handleMakerRecommend = async (caseId: string, recommendation: string) => {
    try {
      const res = await fetch('/api/v1/admin/compliance/cases', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'COMPLIANCE',
          'x-user-id': '101', // Maker User 101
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
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'ADMIN',
          'x-user-id': String(checkerUserId),
        },
        body: JSON.stringify({
          checkerUserId,
          decision,
          notes: `Checker independent review completed with decision: ${decision}.`,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setActionFeedback(`Checker decision '${decision}' executed successfully.`);
      fetchData();
    } catch (err: any) {
      setActionFeedback(`Checker Error: ${err.message}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Compliance Stats Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 block">Total Applications</span>
          <span className="text-xl font-bold font-mono text-white mt-1 block">
            {metrics?.onboarding?.total_applications || 0}
          </span>
          <span className="text-[10px] text-emerald-400 mt-1 block">
            {metrics?.onboarding?.kyc_verified || 0} Verified
          </span>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 block">KYC In Review</span>
          <span className="text-xl font-bold font-mono text-amber-400 mt-1 block">
            {metrics?.onboarding?.kyc_pending || 0}
          </span>
          <span className="text-[10px] text-slate-400 mt-1 block">Maker Queue</span>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 block">EDD Mandates</span>
          <span className="text-xl font-bold font-mono text-blue-400 mt-1 block">
            {metrics?.onboarding?.edd_cases || 0}
          </span>
          <span className="text-[10px] text-blue-300 mt-1 block">Enhanced Diligence</span>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 block">Watchlist Alerts</span>
          <span className="text-xl font-bold font-mono text-red-400 mt-1 block">
            {Number(metrics?.amlScreening?.potential_matches || 0) + Number(metrics?.amlScreening?.pep_matches || 0)}
          </span>
          <span className="text-[10px] text-slate-400 mt-1 block">PEP / Sanctions Matches</span>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 block">Open Grievances</span>
          <span className="text-xl font-bold font-mono text-amber-300 mt-1 block">
            {metrics?.grievances?.open_grievances || 0}
          </span>
          <span className="text-[10px] text-slate-400 mt-1 block">30-Day RBI Clock</span>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
          <span className="text-[11px] font-semibold text-slate-400 block">Regulatory Mode</span>
          <div className="mt-1 flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs font-mono font-bold text-emerald-400">SANDBOX</span>
          </div>
          <span className="text-[10px] text-slate-400 mt-1 block">Zero Live Calls</span>
        </div>
      </div>

      {actionFeedback && (
        <div className="p-3 bg-blue-500/10 border border-blue-500/30 rounded-xl text-xs text-blue-300 flex items-center justify-between">
          <span>{actionFeedback}</span>
          <button onClick={() => setActionFeedback(null)} className="text-slate-400 hover:text-white">✕</button>
        </div>
      )}

      {/* Subtab Navigation */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveSubTab('queue')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeSubTab === 'queue' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Maker-Checker Queue ({cases.length})
          </button>
          <button
            onClick={() => setActiveSubTab('aml')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeSubTab === 'aml' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Sanctions & PEP Screening
          </button>
          <button
            onClick={() => setActiveSubTab('grievances')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeSubTab === 'grievances' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Grievance Redressal ({grievances.length})
          </button>
          <button
            onClick={() => setActiveSubTab('regulatory')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeSubTab === 'regulatory' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Regulatory Sources & Statutes
          </button>
        </div>

        <button
          onClick={fetchData}
          disabled={loading}
          className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium flex items-center gap-1"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Tab Content 1: Maker-Checker Queue */}
      {activeSubTab === 'queue' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex justify-between items-center">
            <div>
              <h4 className="text-sm font-semibold text-white">Compliance Cases Dual-Control Queue</h4>
              <p className="text-xs text-slate-400">Maker review and independent Checker approval (Maker != Checker enforced)</p>
            </div>
            <span className="text-xs font-mono text-slate-400">{cases.length} Total Cases</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Case ID</th>
                  <th className="p-3">Participant</th>
                  <th className="p-3">Case Type</th>
                  <th className="p-3">Priority</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Maker Decision</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300 font-mono">
                {cases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500 font-sans">
                      No open compliance cases in queue. All customer applications are verified.
                    </td>
                  </tr>
                ) : (
                  cases.map(c => (
                    <tr key={c.id} className="hover:bg-slate-800/40">
                      <td className="p-3 text-white font-bold">{c.id.slice(0, 8)}...</td>
                      <td className="p-3 font-sans">
                        <div className="font-semibold text-white">{c.email}</div>
                        <div className="text-[11px] text-slate-500">{c.participant_type}</div>
                      </td>
                      <td className="p-3 font-sans">
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                          {c.case_type}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.priority === 'CRITICAL' ? 'bg-red-500/10 text-red-400 border border-red-500/30' :
                          c.priority === 'HIGH' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30' :
                          'bg-blue-500/10 text-blue-400'
                        }`}>
                          {c.priority}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.status === 'CHECKER_APPROVED' ? 'text-emerald-400' :
                          c.status === 'MAKER_RECOMMENDED' ? 'text-blue-400' : 'text-slate-400'
                        }`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="p-3 font-sans text-slate-400">
                        {c.maker_recommendation || 'Pending Evaluation'}
                      </td>
                      <td className="p-3 text-right space-x-1 font-sans">
                        {c.status === 'OPEN' || c.status === 'ASSIGNED' ? (
                          <div className="inline-flex gap-1">
                            <button
                              onClick={() => handleMakerRecommend(c.id, 'APPROVE')}
                              className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-[11px] font-medium"
                            >
                              Maker Recommend
                            </button>
                          </div>
                        ) : c.status === 'MAKER_RECOMMENDED' ? (
                          <div className="inline-flex gap-1">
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
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex justify-between items-center border-b border-slate-800 pb-3">
            <div>
              <h4 className="text-sm font-semibold text-white">Statutory Sanctions & PEP Screening Ledger</h4>
              <p className="text-xs text-slate-400">UNSC 1267, 1988, 1718, and MHA UAPA Schedule IV designated lists</p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              Active Lists: UN-1267 • UN-1988 • MHA-UAPA
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/80">
              <span className="text-xs font-semibold text-slate-300 block mb-1">UN Security Council 1267/1988</span>
              <p className="text-[11px] text-slate-400">Consolidated sanctions list for designated terrorist individuals and entities.</p>
              <div className="mt-2 text-xs font-mono text-emerald-400">Simulator Status: MATCHED_0_FALSE_POSITIVE</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/80">
              <span className="text-xs font-semibold text-slate-300 block mb-1">MHA UAPA Fourth Schedule</span>
              <p className="text-[11px] text-slate-400">Ministry of Home Affairs domestic notifications under Unlawful Activities (Prevention) Act.</p>
              <div className="mt-2 text-xs font-mono text-emerald-400">Simulator Status: SCREENING_ACTIVE</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/80">
              <span className="text-xs font-semibold text-slate-300 block mb-1">Politically Exposed Persons (PEP)</span>
              <p className="text-[11px] text-slate-400">Domestic & foreign public officials, family members, and close associates under RBI KYC §41.</p>
              <div className="mt-2 text-xs font-mono text-blue-400">Mandatory Action: EDD + Senior Approval</div>
            </div>
          </div>
        </div>
      )}

      {/* Tab Content 3: Grievance Redressal */}
      {activeSubTab === 'grievances' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex justify-between items-center">
            <div>
              <h4 className="text-sm font-semibold text-white">Customer Grievance & Ombudsman Escalation Queue</h4>
              <p className="text-xs text-slate-400">RBI NBFC-P2P Directions §13 & Integrated Ombudsman Scheme 2021</p>
            </div>
            <span className="text-xs font-mono text-slate-400">{grievances.length} Tickets</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Ticket #</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Subject</th>
                  <th className="p-3">Priority</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Resolution Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300 font-mono">
                {grievances.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-500 font-sans">
                      No active grievance tickets. Zero customer complaints pending.
                    </td>
                  </tr>
                ) : (
                  grievances.map(g => (
                    <tr key={g.id} className="hover:bg-slate-800/40">
                      <td className="p-3 text-white font-bold">{g.ticket_number}</td>
                      <td className="p-3 font-sans">{g.category}</td>
                      <td className="p-3 font-sans text-slate-300">{g.subject}</td>
                      <td className="p-3">{g.priority}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          g.status === 'RESOLVED' ? 'text-emerald-400' : 'text-amber-400'
                        }`}>
                          {g.status}
                        </span>
                      </td>
                      <td className="p-3 text-slate-400">
                        {new Date(g.resolution_due_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content 4: Regulatory Sources */}
      {activeSubTab === 'regulatory' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <div className="border-b border-slate-800 pb-3">
            <h4 className="text-sm font-semibold text-white">Authoritative Regulatory Source Register</h4>
            <p className="text-slate-400">Mapped statutory authorities governing customer onboarding and AML compliance</p>
          </div>

          <div className="space-y-3 text-slate-300">
            <div className="p-3 bg-slate-800/50 rounded-lg border border-slate-700">
              <span className="font-bold text-white block">1. RBI NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)</span>
              <span className="text-slate-400">§6 Borrower ₹10L Aggregate Cap • §7 Lender ₹50L Cap & CA Net-Worth Cert • §12 Model A Affirmative Consent • §13 Grievance Redressal</span>
            </div>
            <div className="p-3 bg-slate-800/50 rounded-lg border border-slate-700">
              <span className="font-bold text-white block">2. RBI KYC Directions, 2025 (RBI/DOR/2025-26/361)</span>
              <span className="text-slate-400">§15 Mandatory PAN Verification • §16 Masked Aadhaar Only (UIDAI Sec 29) • §38 Customer Risk Categorization • §41 PEP Governance</span>
            </div>
            <div className="p-3 bg-slate-800/50 rounded-lg border border-slate-700">
              <span className="font-bold text-white block">3. Prevention of Money-laundering Act, 2002 (PMLA) & Rules</span>
              <span className="text-slate-400">Rule 9(3) Beneficial Ownership Thresholds (&ge;10% for Companies, &ge;10% for Partnerships) • Section 12(1) Mandatory 5-Year Record Retention</span>
            </div>
            <div className="p-3 bg-slate-800/50 rounded-lg border border-slate-700">
              <span className="font-bold text-white block">4. Digital Personal Data Protection Act, 2023 (DPDP Act)</span>
              <span className="text-slate-400">§6 Purpose-Specific Unbundled Consent • §8 Data Minimization & Secure Vault • §11 Right to Access & Correction</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
