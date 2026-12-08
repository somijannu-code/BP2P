'use client';

// =============================================================================
// Bankscart Borrower Account Settings & Statutory Consent Audit Logs
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import React from 'react';
import NotificationPreferencesPanel from '@/components/notifications/NotificationPreferencesPanel';
import Link from 'next/link';
import DpdpPrivacyPanel from '@/components/privacy/DpdpPrivacyPanel';
import BorrowerIdentityConsentPanel from '@/components/borrower/BorrowerIdentityConsentPanel';
import {
  BorrowerPageHeader,
  FormSection,
} from '@/components/borrower/BorrowerComponents';
import {
  Settings,
  ShieldCheck,
  Lock,
  Bell,
  Eye,
  CheckCircle2,
  Calendar,
  LogOut,
  Smartphone,
  Save,
} from 'lucide-react';

export default function BorrowerSettingsPage() {
  // Phase 65K: notification preferences are saved through /api/v1/me/notification-preferences; the panel
  // reports success only after the server confirms. Mandatory notices are shown locked.

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="Settings & Privacy Governance"
        description="Manage notification channels, review statutory consent records, and audit active authorization sessions."
        breadcrumbs={[{ label: 'Settings' }]}
      />

      {/* Statutory Consent Audit Trail */}
      <FormSection
        title="Statutory Consent Audit Ledger"
        description="Legal records of affirmative consents provided during onboarding and loan origination."
      >
        <div className="space-y-3">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  Credit Information Companies (CIC) Data Pull Consent
                </span>
                <span className="text-[11px] text-slate-500">
                  TransUnion CIBIL, Equifax, Experian, CRIF High Mark • Valid for 180 Days
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              Active Consent
            </span>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  Model A Operating Model Disclosure Affirmation
                </span>
                <span className="text-[11px] text-slate-500">
                  Affirmative confirmation of decentralized manual lender funding & zero platform guarantee
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              Affirmed
            </span>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <Lock className="w-4 h-4 text-blue-600 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  Document Vault Cryptographic Storage Consent
                </span>
                <span className="text-[11px] text-slate-500">
                  AES-256-GCM envelope encryption and SHA-256 verification storage for KYC records
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              Active
            </span>
          </div>
        </div>
      </FormSection>

      {/* Communications Preferences */}
      <FormSection
        title="Communication & Alert Preferences"
        description="Choose which optional messages you receive and how. Repayment, agreement, security and regulatory notices are always sent."
      >
        <NotificationPreferencesPanel />
      </FormSection>

      {/* Identity disclosure to committed lenders (RBI Para 40(1)(i)) — F65-27 */}
      <BorrowerIdentityConsentPanel context="settings" />

      {/* DPDP Data Rights & PMLA Retention */}
      <DpdpPrivacyPanel />

      {/* Security & Sessions */}
      <FormSection
        title="Security & Active Session"
        description="Current authenticated browser session details and sign-out controls."
      >
        <div className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
          <div>
            <span className="font-bold text-slate-900 dark:text-white block">
              Current Active Session
            </span>
            <span className="text-[11px] text-slate-500">
              Authenticated via HTTP-only secure cookie • Role: BORROWER
            </span>
          </div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </Link>
        </div>
      </FormSection>
    </div>
  );
}
