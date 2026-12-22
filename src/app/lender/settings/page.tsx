'use client';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Lender Account Settings & Security Management
// Route: /lender/settings
// Phase 20: Complete Lender Portal Modernization
// Wired to real backend routes: /api/v1/auth/session, /api/v1/auth/recovery,
// /api/v1/auth/logout, and /api/v1/onboarding/consents
// =============================================================================

import { humanizeCode } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import DpdpPrivacyPanel from '@/components/privacy/DpdpPrivacyPanel';
import NotificationPreferencesPanel from '@/components/notifications/NotificationPreferencesPanel';
import AccountSecurityPanel from '@/components/account/AccountSecurityPanel';
import {
  LenderPageHeader,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  ShieldCheck,
  Lock,
  Key,
  Bell,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  LogOut,
} from 'lucide-react';

export default function LenderSettingsPage() {
  const { tp, tpv } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState<string>('');
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);
  const [recoveryErr, setRecoveryErr] = useState<string | null>(null);
  const [requestingRecovery, setRequestingRecovery] = useState<boolean>(false);

  const [sessionMsg, setSessionMsg] = useState<string | null>(null);
  const [rotatingSession, setRotatingSession] = useState<boolean>(false);

  const [purposes, setPurposes] = useState<any[]>([]);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);
  const [consentErr, setConsentErr] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/v1/lender/profile', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.profile) {
          setEmail(data.profile.email || '');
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

  const handleRequestPasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryMsg(null);
    setRecoveryErr(null);
    setRequestingRecovery(true);
    try {
      const res = await fetch('/api/v1/auth/recovery', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'REQUEST', email }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, "Couldn't start the password reset. Please try again.");
      }
      setRecoveryMsg(data.message);
    } catch (err: any) {
      setRecoveryErr(errorTextInUiLang(err));
    } finally {
      setRequestingRecovery(false);
    }
  };

  const handleRotateSession = async () => {
    setRotatingSession(true);
    setSessionMsg(null);
    try {
      const res = await fetch('/api/v1/auth/session', {
        method: 'POST',
        headers: { ...getLenderCsrfHeaders() },
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, "Couldn't sign out your other devices. Please try again.");
      }
      setSessionMsg(tp('Done. You are signed in again on this device with a fresh session.'));
    } catch (err: any) {
      setRecoveryErr(errorTextInUiLang(err));
    } finally {
      setRotatingSession(false);
    }
  };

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

  const handleSignOut = async () => {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { ...getLenderCsrfHeaders() },
        credentials: 'same-origin',
      });
    } catch {
      // Redirect even on expired session
    } finally {
      router.push('/login');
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


      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Security & Session Management */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Lock className="w-4 h-4 text-[var(--bkc-primary)]" />
            {tp("Session security and password recovery")}
          </h2>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-slate-500">{tp('Signed in as')}</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">{tp('Lender')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{tp('Protection against forged requests')}</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">{tp('✓ On')}</span>
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleRotateSession}
                disabled={rotatingSession}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rotatingSession ? 'animate-spin' : ''}`} />
                {tp('Refresh your sign-in')}
              </button>
            </div>
          </div>

          {sessionMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{sessionMsg}</span>
            </div>
          )}

          {recoveryMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{recoveryMsg}</span>
            </div>
          )}

          {recoveryErr && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{recoveryErr}</span>
            </div>
          )}

          <form onSubmit={handleRequestPasswordRecovery} className="space-y-4 text-xs">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">
                {tp('Account Email for Single-Use Password Reset Token')}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={requestingRecovery || !email}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-bold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Key className="w-3.5 h-3.5" />
              {requestingRecovery ? 'Issuing Recovery Token...' : 'Request Single-Use Password Reset Token'}
            </button>
          </form>
        </div>

        {/* DPDP Act 2023 Consent Management */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Bell className="w-4 h-4 text-[var(--bkc-primary)]" />
            Your consents (DPDP Act 2023)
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

          <div className="space-y-3 text-xs">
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
                      {p.isMandatory ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-snug">{p.description}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleConsentAction(p.purposeCode, 'GRANT')}
                      className="px-2.5 py-1 rounded text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      Grant / Renew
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

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 px-4 rounded-lg text-xs font-bold text-rose-600 border border-rose-200 hover:bg-rose-50 dark:border-rose-900/60 dark:hover:bg-rose-950/40 transition-colors flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                {tp("Sign Out & Revoke Active Session")}
              </button>
            </div>
          </div>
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
