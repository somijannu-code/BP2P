'use client';

import React from 'react';
import { ShieldCheck, CheckCircle2, Clock, AlertTriangle, Lock, UserCheck } from 'lucide-react';

interface VerificationTrackerProps {
  status: string;
  panMasked?: string;
  bankMasked?: string;
  riskCategory?: 'LOW' | 'MEDIUM' | 'HIGH';
  isEddActive?: boolean;
}

export default function CustomerVerificationTracker({
  status,
  panMasked = 'ABCDE****F',
  bankMasked = 'XXXXXXXX1234',
  riskCategory = 'LOW',
  isEddActive = false,
}: VerificationTrackerProps) {
  const isVerified = status === 'KYC_VERIFIED';
  const isPending = ['KYC_PENDING', 'KYC_IN_PROGRESS', 'KYC_REVIEW_REQUIRED'].includes(status);
  const isRejected = status === 'KYC_REJECTED';

  return (
    <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className={`w-5 h-5 ${isVerified ? 'text-emerald-400' : isPending ? 'text-amber-400' : 'text-slate-400'}`} />
          <h4 className="text-sm font-bold text-white">KYC & Compliance Lifecycle Tracker</h4>
        </div>
        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono ${
          isVerified ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' :
          isPending ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30' :
          isRejected ? 'bg-red-500/10 text-red-400 border border-red-500/30' :
          'bg-slate-800 text-slate-400'
        }`}>
          {status}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 bg-slate-800/50 rounded-xl border border-slate-700/60">
          <span className="text-slate-400 text-[10px] block mb-1">PAN Format & Check</span>
          <span className="font-mono text-white font-bold block">{panMasked}</span>
          <span className="text-[10px] text-emerald-400 flex items-center gap-1 mt-1">
            <CheckCircle2 className="w-3 h-3" /> Format Validated (Sandbox)
          </span>
        </div>

        <div className="p-3 bg-slate-800/50 rounded-xl border border-slate-700/60">
          <span className="text-slate-400 text-[10px] block mb-1">Bank Penny-Drop</span>
          <span className="font-mono text-white font-bold block">{bankMasked}</span>
          <span className="text-[10px] text-emerald-400 flex items-center gap-1 mt-1">
            <CheckCircle2 className="w-3 h-3" /> IMPS Simulated (Sandbox)
          </span>
        </div>

        <div className="p-3 bg-slate-800/50 rounded-xl border border-slate-700/60">
          <span className="text-slate-400 text-[10px] block mb-1">Aadhaar (UIDAI Sec 29)</span>
          <span className="font-mono text-white font-bold block">XXXX-XXXX-9012</span>
          <span className="text-[10px] text-blue-400 flex items-center gap-1 mt-1">
            <Lock className="w-3 h-3" /> Zero Raw Storage (Masked)
          </span>
        </div>

        <div className="p-3 bg-slate-800/50 rounded-xl border border-slate-700/60">
          <span className="text-slate-400 text-[10px] block mb-1">Risk Assessment</span>
          <span className={`font-bold block ${riskCategory === 'HIGH' ? 'text-red-400' : riskCategory === 'MEDIUM' ? 'text-amber-400' : 'text-emerald-400'}`}>
            {riskCategory} RISK
          </span>
          <span className="text-[10px] text-slate-400 mt-1 block">
            {isEddActive ? 'EDD Mandated' : 'Standard CDD'}
          </span>
        </div>
      </div>
    </div>
  );
}
