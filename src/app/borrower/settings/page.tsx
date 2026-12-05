'use client';

// =============================================================================
// Bankscart Borrower Account Settings & Statutory Consent Audit Logs
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import React, { useState } from 'react';
import Link from 'next/link';
import DpdpPrivacyPanel from '@/components/privacy/DpdpPrivacyPanel';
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
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [smsAlerts, setSmsAlerts] = useState(true);
  const [savedMessage] = useState<string | null>(null);

  // Phase 62: there is no preferences API yet, so nothing is saved and no success is claimed.
  const handleSavePreferences = (e: React.FormEvent) => {
    e.preventDefault();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="Settings & Privacy Governance"
        description="Manage notification channels, review statutory consent records, and audit active authorization sessions."
        breadcrumbs={[{ label: 'Settings' }]}
      />

      {savedMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{savedMessage}</span>
        </div>
      )}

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
        description="Choose how you receive repayment due dates, disbursement notices, and regulatory alerts."
      >
        <form onSubmit={handleSavePreferences} className="space-y-4 text-xs" aria-describedby="prefs-unavailable">
          <p id="prefs-unavailable" role="note" className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 leading-relaxed">
            Changing alert preferences is not available yet. Statutory communications — repayment due-date reminders,
            agreement copies and regulatory notices — are always sent to your verified email and mobile number.
          </p>
          <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <div className="flex items-center gap-3">
              <Bell className="w-4 h-4 text-slate-500" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">Email Notifications</span>
                <span className="text-[11px] text-slate-500">
                  Receive monthly statements, repayment receipts, and agreement copies via email.
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={emailAlerts}
              onChange={(e) => setEmailAlerts(e.target.checked)}
              disabled
              className="disabled:opacity-60 rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <div className="flex items-center gap-3">
              <Smartphone className="w-4 h-4 text-slate-500" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">SMS & WhatsApp Alerts</span>
                <span className="text-[11px] text-slate-500">
                  Receive critical EMI due date reminders and OTP authorizations on your phone.
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={smsAlerts}
              onChange={(e) => setSmsAlerts(e.target.checked)}
              disabled
              className="disabled:opacity-60 rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
            />
          </label>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Preferences (not available yet)</span>
            </button>
          </div>
        </form>
      </FormSection>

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
