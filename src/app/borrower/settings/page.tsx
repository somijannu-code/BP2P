'use client';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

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
  const { tp } = useI18n();
  // Phase 65K: notification preferences are saved through /api/v1/me/notification-preferences; the panel
  // reports success only after the server confirms. Mandatory notices are shown locked.

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('Settings')}
        description={tp('Notifications, privacy, consents and your sign-in session.')}
        breadcrumbs={[{ label: tp('Settings') }]}
      />

      {/* Statutory Consent Audit Trail */}
      <FormSection
        title={tp('Consents we ask for')}
        description={tp('What you agree to when you sign up and apply, and why we need it.')}
      >
        <div className="space-y-3">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  {tp('Checking your credit report')}
                </span>
                <span className="text-xs text-slate-500">
                  {tp('With TransUnion CIBIL, Equifax, Experian or CRIF High Mark. Valid for 180 days.')}
                </span>
              </div>
            </div>

          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  {tp('How lending works here')}
                </span>
                <span className="text-xs text-slate-500">
                  <LegalPhrase text={'You confirm that each lender decides individually and that Bankscart does not guarantee funding.'} />
                </span>
              </div>
            </div>

          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <Lock className="w-4 h-4 text-blue-600 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  {tp('Storing your documents')}
                </span>
                <span className="text-xs text-slate-500">
                  {tp('Your KYC documents are stored encrypted and checked for tampering.')}
                </span>
              </div>
            </div>

          </div>
        </div>
      </FormSection>

      {/* Communications Preferences */}
      <FormSection
        title={tp('Notifications')}
        description={tp('Choose which optional messages you receive and how. Repayment, agreement, security and regulatory notices are always sent.')}
      >
        <NotificationPreferencesPanel />
      </FormSection>

      {/* Identity disclosure to committed lenders (RBI Para 40(1)(i)) — F65-27 */}
      <BorrowerIdentityConsentPanel context="settings" />

      {/* DPDP Data Rights & PMLA Retention */}
      <DpdpPrivacyPanel />

      {/* Security & Sessions */}
      <FormSection
        title={tp('Your session')}
        description={tp('The browser you are signed in on.')}
      >
        <div className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
          <div>
            <span className="font-bold text-slate-900 dark:text-white block">
              {tp('This browser')}
            </span>
            <span className="text-xs text-slate-500">
              {tp('Signed in on this browser')}
            </span>
          </div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{tp('Sign out')}</span>
          </Link>
        </div>
      </FormSection>
    </div>
  );
}
