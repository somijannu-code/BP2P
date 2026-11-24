'use client';

// =============================================================================
// Bankscart Institutional P2P Lending Platform
// Lender Servicing & Attribution Dashboard
// Phase 26: Model A Direct Lender Attribution & Borrower Privacy
// =============================================================================

import React, { useState } from 'react';

export interface LenderAttribution {
  id: string;
  installment_id: string;
  share_bps: number;
  principal_share_paise: string;
  interest_share_paise: string;
  total_attributed_paise: string;
  attribution_status: string;
  created_at: string;
}

export interface LenderParticipation {
  agreementId: string;
  agreementNumber: string;
  borrowerPseudonym: string; // e.g. "Borrower #B-1089"
  shareBps: number;
  committedAmountPaise: string;
  attributedPrincipalPaise: string;
  attributedInterestPaise: string;
  totalAttributedPaise: string;
  attributions: LenderAttribution[];
}

export interface LenderDashboardProps {
  lenderId: string;
  initialData?: {
    simulationNotice: string;
    totalCommittedPaise: string;
    totalPrincipalReceivedPaise: string;
    totalInterestReceivedPaise: string;
    totalReturnsReceivedPaise: string;
    participations: LenderParticipation[];
  };
}

export const LenderServicingDashboard: React.FC<LenderDashboardProps> = ({
  lenderId,
  initialData,
}) => {
  const [data] = useState(initialData);
  const [selectedAgreementId, setSelectedAgreementId] = useState<string>(
    initialData?.participations[0]?.agreementId || ''
  );

  const formatRupees = (paiseStr: string | number | bigint) => {
    const paise = BigInt(paiseStr || 0);
    const rupees = Number(paise) / 100;
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(rupees);
  };

  const selectedPart =
    data?.participations.find((p) => p.agreementId === selectedAgreementId) ||
    data?.participations[0];

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Regulatory Banner */}
      <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded-r-lg shadow-sm">
        <div className="flex items-start">
          <div className="flex-shrink-0">
            <span className="text-amber-600 font-bold text-lg">⚠️</span>
          </div>
          <div className="ml-3">
            <p className="text-sm font-semibold text-amber-800">
              SIMULATED REPAYMENT ATTRIBUTION — NO LENDER PAYOUT EXECUTED
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              Attributions reflect your contractual fractional share under Model A explicit individual lender participation.
              In accordance with RBI directions, no platform pooling or guaranteed returns are provided. Borrower identities are privacy-protected.
            </p>
          </div>
        </div>
      </div>

      {/* Header & Stats */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Lender Portfolio Servicing</h1>
          <p className="text-sm text-slate-500 mt-1">
            Lender Participant ID: <span className="font-mono font-medium text-slate-700">#{lenderId}</span> &bull; Fractional Loan Returns
          </p>
        </div>

        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 text-right">
          <div className="text-xs font-medium text-emerald-700 uppercase tracking-wider">Total Simulated Returns</div>
          <div className="text-2xl font-bold text-emerald-900 mt-0.5">
            {formatRupees(data?.totalReturnsReceivedPaise || '0')}
          </div>
          <div className="text-xs text-emerald-700 mt-0.5">
            Principal: {formatRupees(data?.totalPrincipalReceivedPaise || '0')} &bull; Interest: {formatRupees(data?.totalInterestReceivedPaise || '0')}
          </div>
        </div>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Total Portfolio Committed</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {formatRupees(data?.totalCommittedPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Participating in {data?.participations.length || 0} Model A Loans
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Principal Recovered</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {formatRupees(data?.totalPrincipalReceivedPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Simulated Principal Attributed
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Interest Earned</div>
          <div className="text-2xl font-bold text-blue-700 mt-1">
            {formatRupees(data?.totalInterestReceivedPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Contractual Yield Component
          </div>
        </div>
      </div>

      {/* Participations List & Detail */}
      {data?.participations && data.participations.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 bg-slate-50">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-700">Select Agreement:</span>
              <div className="flex gap-2">
                {data.participations.map((p) => (
                  <button
                    key={p.agreementId}
                    onClick={() => setSelectedAgreementId(p.agreementId)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      selectedPart?.agreementId === p.agreementId
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {p.agreementNumber}
                  </button>
                ))}
              </div>
            </div>

            {selectedPart && (
              <div className="text-xs text-slate-600">
                Borrower: <span className="font-semibold">{selectedPart.borrowerPseudonym}</span> &bull;
                Your Share: <span className="font-semibold text-blue-600">{(selectedPart.shareBps / 100).toFixed(2)}%</span> &bull;
                Committed: <span className="font-semibold text-slate-900">{formatRupees(selectedPart.committedAmountPaise)}</span>
              </div>
            )}
          </div>

          {/* Attributions Table */}
          {selectedPart && (
            <div className="p-6">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Simulated Attributions for {selectedPart.agreementNumber}</h3>
              {selectedPart.attributions.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-sm bg-slate-50 rounded-lg border border-dashed border-slate-300">
                  No simulated repayments have been recorded for this loan yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                      <tr>
                        <th className="px-4 py-3">Attribution UUID</th>
                        <th className="px-4 py-3">Contractual Share</th>
                        <th className="px-4 py-3">Principal Share</th>
                        <th className="px-4 py-3">Interest Share</th>
                        <th className="px-4 py-3">Total Attributed</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white text-slate-700">
                      {selectedPart.attributions.map((attr) => (
                        <tr key={attr.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono text-slate-500">{attr.id}</td>
                          <td className="px-4 py-3 font-medium">{(attr.share_bps / 100).toFixed(2)}%</td>
                          <td className="px-4 py-3 font-mono text-emerald-700">{formatRupees(attr.principal_share_paise)}</td>
                          <td className="px-4 py-3 font-mono text-blue-700">{formatRupees(attr.interest_share_paise)}</td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-900">{formatRupees(attr.total_attributed_paise)}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                              attr.attribution_status === 'ATTRIBUTED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}>
                              {attr.attribution_status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-500">
                            {new Date(attr.created_at).toLocaleDateString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
