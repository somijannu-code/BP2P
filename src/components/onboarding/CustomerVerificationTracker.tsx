'use client';

import React from 'react';
import { ShieldCheck, CheckCircle2, Clock, AlertTriangle, Lock, UserCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';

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

  const badgeVariant = isVerified ? 'success' : isPending ? 'warning' : isRejected ? 'danger' : 'neutral';

  return (
    <Card>
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className={`w-5 h-5 ${isVerified ? 'text-emerald-600 dark:text-emerald-400' : isPending ? 'text-amber-600' : 'text-slate-400'}`} />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              KYC & Compliance Lifecycle Tracker
            </h4>
          </div>
          <Badge variant={badgeVariant} size="sm" dot>
            {status}
          </Badge>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-50 dark:bg-[#0B0F19]/60 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 text-[10px] uppercase font-semibold block mb-1">PAN Format</span>
            <span className="font-mono text-slate-900 dark:text-slate-100 font-semibold block">{panMasked}</span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1 font-medium">
              <CheckCircle2 className="w-3 h-3" /> Validated
            </span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-[#0B0F19]/60 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 text-[10px] uppercase font-semibold block mb-1">Bank Penny-Drop</span>
            <span className="font-mono text-slate-900 dark:text-slate-100 font-semibold block">{bankMasked}</span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1 font-medium">
              <CheckCircle2 className="w-3 h-3" /> IMPS Match
            </span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-[#0B0F19]/60 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 text-[10px] uppercase font-semibold block mb-1">Aadhaar (UIDAI §29)</span>
            <span className="font-mono text-slate-900 dark:text-slate-100 font-semibold block">XXXX-XXXX-9012</span>
            <span className="text-[10px] text-blue-600 dark:text-blue-400 flex items-center gap-1 mt-1 font-medium">
              <Lock className="w-3 h-3" /> Masked e-KYC
            </span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-[#0B0F19]/60 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 text-[10px] uppercase font-semibold block mb-1">AML Risk Tier</span>
            <span className={`font-bold block ${riskCategory === 'HIGH' ? 'text-rose-600 dark:text-rose-400' : riskCategory === 'MEDIUM' ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {riskCategory} RISK
            </span>
            <span className="text-[10px] text-slate-400 mt-1 block">
              {isEddActive ? 'EDD Mandated' : 'Standard CDD'}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
