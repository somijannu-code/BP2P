'use client';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Lender Account Settings & Security Management
// Route: /lender/settings
// Phase 20: Complete Lender Portal Modernization
// Wired to /api/v1/onboarding/consents, AccountSecurityPanel, NotificationPreferencesPanel & DpdpPrivacyPanel
// =============================================================================

import { humanizeCode } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import DpdpPrivacyPanel from '@/components/privacy/DpdpPrivacyPanel';
import NotificationPreferencesPanel from '@/components/notifications/NotificationPreferencesPanel';
import AccountSecurityPanel from '@/components/account/AccountSecurityPanel';
import {
  LenderPageHeader,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  ShieldCheck,
  Bell,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

export default function LenderSettingsPage() {
  const { tp } = useI18n();
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [purposes, setPurposes] = useState<any[]>([]);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);
  const [consentErr, setConsentErr] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/v1/lender/profile', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.profile) {
          setParticipantId(data.profile.participantId || null);
        }
      })
      .catch(() => {});

    fetch('/api/v1/onboarding/consents?party=LENDER', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (data.success && Array.isArray(data.purposes)) {
          setPurposes(data.purposes);
        }
      })
      .catch(() => {});
  }, []);

  const handleConsentAction = async (purposeCode: string, action: 'GRANT' | 'WITHDRAW') => {
    if (!participantId) return;
    setConsentMsg(null);
    setConsentErr(null);
    try {
      const res = await fetch('/api/v1/onboarding/consents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          participantId,
          purposeCode,
          action,
          // F65-33: the server records its own versioned consent text; send only an explicit flag.
          affirmative: action === 'GRANT',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, `Failed to ${action.toLowerCase()} consent.`);
      }
      setConsentMsg(action === 'GRANT' ? 'Consent given.' : 'Consent withdrawn.');
    } catch (err: any) {
      setConsentErr(errorTextInUiLang(err));
    }
  };

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Settings')}
        description={tp('Sign out of other devices, reset your password, and see or withdraw the consents you have given (DPDP Act 2023).')}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" /> {tp('Server-verified sessions')}
          </span>
        }
      />

      {/* DPDP Act 2023 Consent Management */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xs">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <Bell className="w-4 h-4 text-[var(--bkc-primary)]" />
          {tp('Your consents (DPDP Act 2023)')}
        </h2>

        {consentMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{consentMsg}</span>
          </div>
        )}

        {consentErr && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{consentErr}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {purposes.length === 0 ? (
            <p className="text-ink-muted">{tp('Loading your consents…')}</p>
          ) : (
            purposes.slice(0, 4).map((p: any) => (
              <div
                key={p.purposeCode}
                className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {p.title || humanizeCode(p.purposeCode)}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">
                    {p.isMandatory ? tp('Required') : tp('Optional')}
                  </span>
                </div>
                <p className="text-xs text-slate-500 leading-snug">{p.description}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleConsentAction(p.purposeCode, 'GRANT')}
                    className="px-2.5 py-1 rounded text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    {tp('Give or renew')}
                  </button>
                  {!p.isMandatory && (
                    <button
                      type="button"
                      onClick={() => handleConsentAction(p.purposeCode, 'WITHDRAW')}
                      className="px-2.5 py-1 rounded text-xs font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      {tp("Withdraw")}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Sign-in and security (Phase 84) */}
      <AccountSecurityPanel />

      {/* DPDP Data Rights & PMLA 5-Year Retention */}
      {/* Notification preferences (Phase 65K) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{tp('Notification preferences')}</h2>
          <p className="text-xs text-slate-500">{tp('Choose which optional messages you receive and how. Funding, repayment, agreement, security and regulatory notices are always sent.')}</p>
        </div>
        <NotificationPreferencesPanel />
      </div>

      <DpdpPrivacyPanel />
    </div>
  );
}
