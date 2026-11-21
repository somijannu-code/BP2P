'use client';

// =============================================================================
// Bankscart Underwriting Assessment View
// Phase 19: Explainable Credit Assessment, Internal Scoring & Rule Traceability
// Statutory Notice: Bankscart Internal Assessment — Not a Credit Bureau Score
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
  RefreshCw,
  FileText,
  Activity,
  Calendar,
  Sliders,
  DollarSign,
  Scale,
} from 'lucide-react';

interface UnderwritingAssessmentViewProps {
  applicationId: string;
  onReassessmentRequested?: () => void;
}

export const UnderwritingAssessmentView: React.FC<UnderwritingAssessmentViewProps> = ({
  applicationId,
  onReassessmentRequested,
}) => {
  const [loading, setLoading] = useState(true);
  const [reassessing, setReassessing] = useState(false);
  const [appData, setAppData] = useState<any>(null);
  const [assessment, setAssessment] = useState<any>(null);
  const [reviewHistory, setReviewHistory] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAssessment();
  }, [applicationId]);

  const fetchAssessment = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/underwriting/assess?applicationId=${applicationId}`);
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to fetch assessment');
      }
      const data = await res.json();
      setAppData(data.application);
      setAssessment(data.assessment);
      setReviewHistory(data.reviewHistory || []);
    } catch (err: any) {
      setError(err.message || 'Error loading assessment');
    } finally {
      setLoading(false);
    }
  };

  const handleTriggerReassessment = async () => {
    setReassessing(true);
    try {
      const res = await fetch('/api/v1/underwriting/assess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId,
          triggerReason: 'Borrower requested reassessment with updated profile data',
        }),
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to execute reassessment');
      }
      await fetchAssessment();
      if (onReassessmentRequested) {
        onReassessmentRequested();
      }
    } catch (err: any) {
      alert(`Reassessment Error: ${err.message}`);
    } finally {
      setReassessing(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center space-x-3 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span>Loading underwriting assessment...</span>
      </div>
    );
  }

  if (error || !assessment) {
    return (
      <div className="p-6 rounded-xl border border-slate-700 bg-slate-900/60 text-center space-y-4 max-w-xl mx-auto">
        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
        <h4 className="text-base font-semibold text-slate-100">Assessment Unavailable</h4>
        <p className="text-xs text-slate-400">{error || 'No assessment recorded for this application yet.'}</p>
        <button
          onClick={handleTriggerReassessment}
          disabled={reassessing}
          className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
        >
          {reassessing ? 'Evaluating...' : 'Run Initial Assessment'}
        </button>
      </div>
    );
  }

  // Format currency helpers
  const fmtInr = (paiseVal: any) => {
    const num = Math.round(Number(paiseVal || 0) / 100);
    return `₹${num.toLocaleString('en-IN')}`;
  };

  // Determine Risk Badge Colors
  const getRiskStyle = (risk: string) => {
    switch (risk) {
      case 'LOW_RISK':
        return 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50';
      case 'MODERATE_RISK':
        return 'bg-amber-950/80 text-amber-300 border-amber-500/50';
      case 'HIGH_RISK':
        return 'bg-rose-950/80 text-rose-300 border-rose-500/50';
      case 'MANUAL_REVIEW_REQUIRED':
        return 'bg-purple-950/80 text-purple-300 border-purple-500/50';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'DECISION_RECORDED':
        return { label: 'Final Decision Recorded', color: 'bg-blue-950 text-blue-300 border-blue-800' };
      case 'UNDERWRITER_RECOMMENDED':
        return { label: 'Maker Recommended (Pending Checker)', color: 'bg-purple-950 text-purple-300 border-purple-800' };
      case 'MANUAL_REVIEW':
        return { label: 'In Manual Underwriter Review', color: 'bg-amber-950 text-amber-300 border-amber-800' };
      case 'DATA_COLLECTION':
        return { label: 'Additional Information Requested', color: 'bg-orange-950 text-orange-300 border-orange-800' };
      default:
        return { label: status, color: 'bg-slate-800 text-slate-300 border-slate-700' };
    }
  };

  const statusBadge = getStatusBadge(appData?.status || 'UNKNOWN');

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Prominent Mandatory Scorecard Invariant Banner */}
      <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-5 h-5 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold tracking-wide uppercase">
              BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE
            </span>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900/80 border border-amber-500/40 text-amber-300">
            Policy: {assessment.policyVersionId}
          </span>
        </div>
        <p className="text-[11px] text-slate-300 mt-1.5">
          This assessment represents Bankscart’s internal risk evaluation under RBI Master Direction – NBFC-P2P
          Directions, 2025. It evaluates applicant capacity, verified affordability, and platform risk criteria. It is
          strictly an internal eligibility rating and not a substitute for statutory bureau reports.
        </p>
      </div>

      {/* Overview Card: Score, Risk, Recommendation */}
      <div className="p-6 rounded-xl border border-slate-700 bg-slate-900/80 shadow-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="font-bold text-lg text-slate-100">Underwriting Assessment Overview</h3>
              <span className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border ${statusBadge.color}`}>
                {statusBadge.label}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Application ID: <span className="font-mono text-slate-300">{assessment.applicationId}</span> (Assessment v
              {assessment.assessmentVersion})
            </p>
          </div>

          <button
            onClick={handleTriggerReassessment}
            disabled={reassessing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reassessing ? 'animate-spin' : ''}`} />
            <span>Request Reassessment</span>
          </button>
        </div>

        {/* 3 Metric Hero Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Internal Score */}
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/60 flex flex-col justify-between">
            <span className="text-xs text-slate-400 font-medium">Internal Assessment Score</span>
            <div className="my-2">
              <span className="text-3xl font-extrabold font-mono text-cyan-400">
                {assessment.internalScore || 'N/A'}
              </span>
              <span className="text-xs text-slate-500 font-mono"> / 900</span>
            </div>
            <span className="text-[11px] font-semibold text-slate-300">{assessment.scoreLabel}</span>
          </div>

          {/* Risk Classification */}
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/60 flex flex-col justify-between">
            <span className="text-xs text-slate-400 font-medium">Risk Classification</span>
            <div className="my-2">
              <span
                className={`inline-block px-3 py-1 rounded-md border text-xs font-bold tracking-wide ${getRiskStyle(
                  assessment.riskClassification
                )}`}
              >
                {assessment.riskClassification.replace(/_/g, ' ')}
              </span>
            </div>
            <span className="text-[11px] text-slate-400">Deterministic Rule Evaluation</span>
          </div>

          {/* Recommendation */}
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/60 flex flex-col justify-between">
            <span className="text-xs text-slate-400 font-medium">Underwriting Recommendation</span>
            <div className="my-2">
              <span className="text-sm font-bold text-slate-200">
                {assessment.recommendation.replace(/_/g, ' ')}
              </span>
            </div>
            <span className="text-[11px] text-slate-400">Subject to Maker-Checker Dual Control</span>
          </div>
        </div>

        {/* Affordability Metrics Breakdown */}
        {assessment.affordability && (
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/40 space-y-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-cyan-400" />
              <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                Affordability & Debt Capacity Verification
              </h4>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Verified Monthly Income</span>
                <span className="font-mono font-semibold text-slate-200 mt-0.5 block">
                  {fmtInr(assessment.affordability.totalVerifiedMonthlyIncomePaise)}
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Declared Living Expenses</span>
                <span className="font-mono font-semibold text-slate-200 mt-0.5 block">
                  {fmtInr(assessment.affordability.totalMonthlyExpensesPaise)}
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Existing Debt Obligations</span>
                <span className="font-mono font-semibold text-purple-300 mt-0.5 block">
                  {fmtInr(assessment.affordability.existingMonthlyDebtObligationsPaise)}
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Proposed Indicative EMI</span>
                <span className="font-mono font-semibold text-cyan-300 mt-0.5 block">
                  {fmtInr(assessment.affordability.indicativeProposedMonthlyEmiPaise)}
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Current DTI Ratio</span>
                <span className="font-mono font-semibold text-slate-200 mt-0.5 block">
                  {Math.round((assessment.affordability.dtiRatioBps || 0) / 100)}%
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Post-Loan DTI Ratio</span>
                <span
                  className={`font-mono font-semibold mt-0.5 block ${
                    assessment.affordability.postLoanDtiRatioBps <= 4500
                      ? 'text-emerald-400'
                      : assessment.affordability.postLoanDtiRatioBps <= 6000
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {Math.round((assessment.affordability.postLoanDtiRatioBps || 0) / 100)}%
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Current Disposable Income</span>
                <span className="font-mono font-semibold text-slate-200 mt-0.5 block">
                  {fmtInr(assessment.affordability.currentDisposableIncomePaise)}
                </span>
              </div>

              <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Post-Loan Disposable</span>
                <span
                  className={`font-mono font-semibold mt-0.5 block ${
                    Number(assessment.affordability.postLoanDisposableIncomePaise || 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {fmtInr(assessment.affordability.postLoanDisposableIncomePaise)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Underwriting Rules & Regulatory Mandates Evaluation */}
        {assessment.ruleResults && assessment.ruleResults.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                Underwriting Rules & Regulatory Mandates Evaluation
              </h4>
              <span className="text-[10px] text-slate-400">
                {assessment.ruleResults.filter((r: any) => r.passed).length} / {assessment.ruleResults.length} Passed
              </span>
            </div>

            <div className="space-y-2">
              {assessment.ruleResults.map((rule: any, idx: number) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    rule.passed
                      ? 'bg-slate-950/40 border-slate-800'
                      : rule.isKnockout
                      ? 'bg-rose-950/30 border-rose-800/60'
                      : 'bg-amber-950/30 border-amber-800/60'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-slate-200">{rule.ruleId}</span>
                      <span className="text-slate-200 font-medium">{rule.name}</span>
                      <span
                        className={`text-[9px] font-semibold px-2 py-0.5 rounded ${
                          rule.ruleKind === 'STATUTORY_MANDATE'
                            ? 'bg-blue-950 text-blue-300 border border-blue-800'
                            : 'bg-purple-950 text-purple-300 border border-purple-800'
                        }`}
                      >
                        {rule.ruleKind === 'STATUTORY_MANDATE' ? 'RBI STATUTORY MANDATE' : 'INTERNAL POLICY'}
                      </span>
                      {rule.isKnockout && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800">
                          KNOCKOUT
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">{rule.description}</p>
                    {rule.authority && (
                      <p className="text-[10px] text-slate-500 font-mono">Authority: {rule.authority}</p>
                    )}
                  </div>

                  <div className="flex sm:flex-col items-end justify-between sm:justify-center gap-1 shrink-0">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        rule.passed
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-rose-950 text-rose-300 border border-rose-800'
                      }`}
                    >
                      {rule.passed ? 'PASSED' : 'FAILED'}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Actual: {rule.actualValue} | Limit: {rule.thresholdValue}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Explainability Breakdown: Positive & Negative Factors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Positive Factors */}
          <div className="p-4 rounded-lg border border-emerald-900/50 bg-emerald-950/20 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>Positive Risk Factors ({assessment.positiveFactors?.length || 0})</span>
            </div>

            {assessment.positiveFactors && assessment.positiveFactors.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-slate-300">
                {assessment.positiveFactors.map((factor: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-emerald-400 mt-0.5">•</span>
                    <span>{factor}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500 italic">No significant positive factors identified.</p>
            )}
          </div>

          {/* Negative Factors */}
          <div className="p-4 rounded-lg border border-rose-900/50 bg-rose-950/20 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-400">
              <XCircle className="w-4 h-4" />
              <span>Negative Risk Factors ({assessment.negativeFactors?.length || 0})</span>
            </div>

            {assessment.negativeFactors && assessment.negativeFactors.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-slate-300">
                {assessment.negativeFactors.map((factor: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-rose-400 mt-0.5">•</span>
                    <span>{factor}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500 italic">No adverse risk factors identified.</p>
            )}
          </div>
        </div>

        {/* Missing Information / Pending Data */}
        {assessment.missingInformation && assessment.missingInformation.length > 0 && (
          <div className="p-4 rounded-lg border border-amber-900/50 bg-amber-950/20 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <AlertTriangle className="w-4 h-4" />
              <span>Required Information for Completeness</span>
            </div>
            <ul className="space-y-1 text-xs text-slate-300">
              {assessment.missingInformation.map((item: string, idx: number) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-amber-400">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Audit Trail / Review Events */}
        {reviewHistory && reviewHistory.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <h4 className="text-xs font-semibold text-slate-300">Decision & Assessment Audit Trail</h4>
            <div className="space-y-1.5">
              {reviewHistory.map((evt: any, idx: number) => (
                <div
                  key={idx}
                  className="p-2.5 rounded bg-slate-950/60 border border-slate-800 text-[11px] flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-cyan-400 font-semibold">{evt.actionType}</span>
                    <span className="text-slate-400">by {evt.actorRole}</span>
                    {evt.notes && <span className="text-slate-300 italic">— &ldquo;{evt.notes}&rdquo;</span>}
                  </div>
                  <span className="text-slate-500 font-mono text-[10px]">
                    {new Date(evt.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
