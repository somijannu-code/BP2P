'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  ShieldCheck, AlertCircle, CheckCircle2, Clock, RefreshCw, 
  PauseCircle, PlayCircle, Eye, ArrowUpRight, Filter, ChevronRight, UserCheck, Layers
} from 'lucide-react';
import IntegrationAdminConsole from './IntegrationAdminConsole';

export default function OperationsConsole() {
  const [activeTab, setActiveTab] = useState<'TASKS' | 'LISTINGS' | 'INTEGRATIONS'>('TASKS');
  const [tasks, setTasks] = useState<any[]>([]);
  const [approvedLoans, setApprovedLoans] = useState<any[]>([]);
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [reviewerNotes, setReviewerNotes] = useState<Record<string, string>>({});
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch review tasks
      const tasksRes = await fetch('/api/v1/admin/tasks');
      const tasksData = await tasksRes.json();
      if (tasksData.success) {
        setTasks(tasksData.tasks || []);
      }

      // 2. Fetch marketplace management state
      const mktRes = await fetch('/api/v1/admin/marketplace');
      const mktData = await mktRes.json();
      if (mktData.success) {
        setApprovedLoans(mktData.approvedLoans || []);
        setListings(mktData.listings || []);
      }
    } catch (err: any) {
      console.error('Failed to load operations data:', err);
      showNotification('Failed to fetch operations console state', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handle Maker-Checker task resolution
  const handleResolveTask = async (taskId: string, action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO') => {
    setActionLoading(`task_${taskId}_${action}`);
    try {
      const res = await fetch(`/api/v1/admin/tasks/${taskId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          reviewerId: 'ops_manager_01',
          notes: reviewerNotes[taskId] || `Operations ${action.toLowerCase()} decision`,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update task');
      }

      showNotification(`Task #${taskId} successfully updated: ${action}`);
      await fetchData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Marketplace Listing Actions
  const handleListingAction = async (id: string, action: 'PUBLISH' | 'PAUSE' | 'RESUME') => {
    setActionLoading(`listing_${id}_${action}`);
    try {
      const res = await fetch(`/api/v1/admin/marketplace/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          adminId: 'ops_manager_01',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to perform listing action');
      }

      showNotification(`Marketplace action ${action} executed successfully`);
      await fetchData();
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const pendingTasksCount = tasks.filter((t) => t.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {notification && (
        <div className={`p-4 rounded-lg border text-xs font-bold flex items-center gap-2 ${
          notification.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
            : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {notification.message}
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-black uppercase tracking-wider text-brand-600 dark:text-brand-400">Operations & Credit Risk</span>
            <span className="text-slate-400 dark:text-slate-500">•</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">Maker-Checker Authority (Sandbox)</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">Institutional Operations Console</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-xl">
            Supervise credit decision queues, resolve maker-checker tasks, publish verified loan listings (BL-XXXX), and enforce RBI statutory compliance.
          </p>
        </div>

        <button
          onClick={fetchData}
          disabled={loading}
          className="self-start md:self-auto px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-2 transition-all border border-slate-300 dark:border-slate-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Console
        </button>
      </div>

      {/* Quick Statistics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Pending Review Tasks</span>
          <p className="text-2xl font-black text-amber-500 mt-1">{pendingTasksCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Ready For Marketplace</span>
          <p className="text-2xl font-black text-blue-500 mt-1">{approvedLoans.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Active Listings</span>
          <p className="text-2xl font-black text-emerald-500 mt-1">
            {listings.filter((l) => l.status === 'ACTIVE').length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Fully Funded Loans</span>
          <p className="text-2xl font-black text-purple-500 mt-1">
            {listings.filter((l) => l.status === 'FULLY_FUNDED').length}
          </p>
        </div>
      </div>

      {/* Primary Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-4">
        <button
          onClick={() => setActiveTab('TASKS')}
          className={`pb-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'TASKS'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Maker-Checker Review Queue
          {pendingTasksCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400">
              {pendingTasksCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('LISTINGS')}
          className={`pb-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'LISTINGS'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Marketplace Listings Operations
          {approvedLoans.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-400">
              {approvedLoans.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('INTEGRATIONS')}
          className={`pb-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'INTEGRATIONS'
              ? 'border-brand-500 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Institutional Integrations & Safety Gates
        </button>
      </div>

      {/* TAB 1: MAKER-CHECKER CREDIT QUEUE */}
      {activeTab === 'TASKS' && (
        <div className="space-y-4">
          {tasks.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 p-8 rounded-xl border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Review Queue is Clear</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                No pending credit assessment tasks require manual intervention at this time. All incoming applications are within automated decision thresholds.
              </p>
            </div>
          ) : (
            tasks.map((task) => {
              const isPending = task.status === 'PENDING';
              return (
                <div
                  key={task.id}
                  className={`bg-white dark:bg-slate-900 p-6 rounded-xl border transition-all shadow-sm ${
                    isPending
                      ? 'border-amber-300 dark:border-amber-800/80'
                      : 'border-slate-200 dark:border-slate-800 opacity-80'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black font-mono text-slate-900 dark:text-white">
                          TASK #{task.id}
                        </span>
                        <span className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-full ${
                          task.status === 'PENDING'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400'
                            : task.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-400'
                        }`}>
                          {task.status}
                        </span>
                        <span className="text-xs text-slate-400">
                          App: APP-{task.applicationId}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Purpose: <strong className="text-slate-800 dark:text-slate-200">{task.purpose}</strong> • Created: {new Date(task.createdAt).toLocaleString('en-IN')}
                      </p>
                    </div>

                    <div className="flex items-center gap-4 text-right">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Requested Principal</span>
                        <p className="text-lg font-black text-slate-900 dark:text-white">
                          ₹{task.requestedAmount?.toLocaleString('en-IN')}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Tenure</span>
                        <p className="text-lg font-black text-slate-900 dark:text-white">
                          {task.tenureMonths} Mo
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Underwriting Evaluation Grid */}
                  <div className="bg-slate-50 dark:bg-slate-950/60 p-4 rounded-lg border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-4">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Underwriting Score</span>
                      <p className="text-sm font-black text-brand-600 dark:text-brand-400">{task.score} / 1000</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Risk Grade</span>
                      <p className="text-sm font-black text-slate-800 dark:text-slate-200">Grade {task.riskGrade}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Bureau CIBIL</span>
                      <p className="text-sm font-black text-slate-800 dark:text-slate-200">{task.bureauScore}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Calculated FOIR</span>
                      <p className={`text-sm font-black ${task.foirPercentage > 50 ? 'text-amber-500' : 'text-emerald-500'}`}>
                        {task.foirPercentage}%
                      </p>
                    </div>
                  </div>

                  {/* Operational Action Controls */}
                  {isPending ? (
                    <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                      <input
                        type="text"
                        placeholder="Add operational review notes / justification..."
                        value={reviewerNotes[task.id] || ''}
                        onChange={(e) => setReviewerNotes({ ...reviewerNotes, [task.id]: e.target.value })}
                        className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleResolveTask(task.id, 'APPROVE')}
                          disabled={!!actionLoading}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm disabled:opacity-50"
                        >
                          {actionLoading === `task_${task.id}_APPROVE` ? 'Approving...' : 'Approve for Listing'}
                        </button>
                        <button
                          onClick={() => handleResolveTask(task.id, 'REJECT')}
                          disabled={!!actionLoading}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-sm disabled:opacity-50"
                        >
                          {actionLoading === `task_${task.id}_REJECT` ? 'Rejecting...' : 'Reject Application'}
                        </button>
                        <button
                          onClick={() => handleResolveTask(task.id, 'REQUEST_INFO')}
                          disabled={!!actionLoading}
                          className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold transition-all disabled:opacity-50"
                        >
                          Request More Information
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80">
                      <span>Reviewed by: <strong className="text-slate-600 dark:text-slate-300">{task.assignedTo || 'ops_manager_01'}</strong></span>
                      <span>Resolved At: {task.resolvedAt ? new Date(task.resolvedAt).toLocaleString('en-IN') : 'N/A'}</span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: MARKETPLACE LISTINGS OPERATIONS */}
      {activeTab === 'LISTINGS' && (
        <div className="space-y-6">
          {/* Section A: Approved Loans Awaiting Publishing */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Loans Approved for Marketplace Listing ({approvedLoans.length})
              </h3>
              <span className="text-xs text-slate-400">Model A: Requires affirmative operations publication</span>
            </div>

            {approvedLoans.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-400 text-center">
                No approved loans are currently awaiting marketplace publication.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {approvedLoans.map((loan) => (
                  <div
                    key={loan.loanId}
                    className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[10px] font-black uppercase text-blue-500">Loan #{loan.loanId}</span>
                        <h4 className="text-sm font-black text-slate-900 dark:text-white mt-0.5">{loan.purpose}</h4>
                      </div>
                      <span className="px-2 py-0.5 text-[10px] font-black rounded-md bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-400">
                        Grade {loan.riskGrade}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 dark:bg-slate-950/60 p-3 rounded-lg text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase">Principal</span>
                        <p className="font-black text-slate-900 dark:text-white">₹{loan.principalAmount?.toLocaleString('en-IN')}</p>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase">Interest</span>
                        <p className="font-black text-brand-600 dark:text-brand-400">{loan.interestRatePercent}%</p>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase">Tenure</span>
                        <p className="font-black text-slate-900 dark:text-white">{loan.tenureMonths} Mo</p>
                      </div>
                    </div>

                    <button
                      onClick={() => handleListingAction(loan.loanId, 'PUBLISH')}
                      disabled={!!actionLoading}
                      className="w-full py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      {actionLoading === `listing_${loan.loanId}_PUBLISH` ? 'Publishing...' : 'Publish to Marketplace (BL-XXXX)'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section B: Existing Marketplace Listings */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Live & Historical Listings ({listings.length})
              </h3>
              <span className="text-xs text-slate-400">Direct lender discovery feed</span>
            </div>

            <div className="space-y-3">
              {listings.map((lst) => {
                const progressPct = lst.targetPrincipalAmount > 0
                  ? Math.min(100, Math.round((lst.fundedPrincipalAmount / lst.targetPrincipalAmount) * 100))
                  : 0;

                return (
                  <div
                    key={lst.id}
                    className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                          {lst.anonymizedBorrowerId}
                        </span>
                        <span className="text-xs text-slate-400">• Listing #{lst.id}</span>
                        <span className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-full ${
                          lst.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                            : lst.status === 'FULLY_FUNDED'
                            ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-400'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400'
                        }`}>
                          {lst.status}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {lst.purpose} • Grade {lst.riskGrade} • {lst.interestRatePercent}% p.a. • {lst.tenureMonths} Months
                      </p>
                      
                      {/* Funding Progress Bar */}
                      <div className="w-64 pt-1">
                        <div className="flex justify-between text-[10px] font-bold text-slate-400 mb-0.5">
                          <span>₹{lst.fundedPrincipalAmount?.toLocaleString('en-IN')} funded</span>
                          <span>{progressPct}%</span>
                        </div>
                        <div className="w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-brand-500 h-full rounded-full"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Operational Toggle Controls */}
                    <div className="flex items-center gap-2">
                      {lst.status === 'ACTIVE' && (
                        <button
                          onClick={() => handleListingAction(lst.id, 'PAUSE')}
                          disabled={!!actionLoading}
                          className="px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1 transition-all"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          Pause
                        </button>
                      )}
                      {lst.status === 'PAUSED' && (
                        <button
                          onClick={() => handleListingAction(lst.id, 'RESUME')}
                          disabled={!!actionLoading}
                          className="px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1 transition-all"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          Resume
                        </button>
                      )}
                      {lst.status === 'FULLY_FUNDED' && (
                        <span className="text-xs font-bold text-purple-600 dark:text-purple-400 flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" /> Ready for Phase 5 Disbursement
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INSTITUTIONAL INTEGRATIONS & SAFETY GATES */}
      {activeTab === 'INTEGRATIONS' && <IntegrationAdminConsole />}
    </div>
  );
}
