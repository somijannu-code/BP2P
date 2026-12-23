'use client';

// Phase 91: Self-service sign-in security card for staff members on /admin/settings.
// Talks strictly to /api/v1/admin/me/security (keeps staff and customer security isolated).
// Staff MFA is mandatory: authenticator apps can be rotated safely via pending secret, never disabled.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminStatusBadge, getAdminCsrfHeaders, adminLabel } from '@/components/admin/AdminComponents';
import { formatIndiaDate } from '@/lib/ui/format';

export function StaffSecurityCard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // MFA rotation state
  const [mfaPassword, setMfaPassword] = useState('');
  const [pendingEnrollment, setPendingEnrollment] = useState<{ secret: string; otpauthUri?: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // MFA recovery codes state (shown once on generation)
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const load = useCallback(() => {
    fetch('/api/v1/admin/me/security', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.success) setData(j);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const callApi = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/v1/admin/me/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) {
        setMsg({ kind: 'err', text: j.error || `Request failed (HTTP ${r.status})` });
        return null;
      }
      return j;
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callApi({ action: 'CHANGE_PASSWORD', currentPassword, newPassword });
    if (res) {
      setCurrentPassword('');
      setNewPassword('');
      setMsg({ kind: 'ok', text: `Password updated. ${res.otherSessionsSignedOut ?? 0} other session(s) signed out.` });
      load();
    }
  };

  const handleSignOutOthers = async () => {
    const res = await callApi({ action: 'SIGN_OUT_OTHERS' });
    if (res) {
      setMsg({ kind: 'ok', text: `Signed out ${res.signedOut ?? 0} other session(s).` });
      load();
    }
  };

  const handleSignOutOne = async (ref: string) => {
    const res = await callApi({ action: 'SIGN_OUT_SESSION', ref });
    if (res) {
      setMsg({ kind: 'ok', text: res.signedOutCurrent ? 'Current session signed out. Reload to sign in again.' : 'Session signed out.' });
      load();
    }
  };

  const handleStartMfaRotation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callApi({ action: 'TWO_STEP_START', currentPassword: mfaPassword });
    if (res?.secret) {
      setMfaPassword('');
      setPendingEnrollment({ secret: res.secret, otpauthUri: res.otpauthUri });
      setMsg({ kind: 'ok', text: 'Add the new setup key to your authenticator app and confirm with a 6-digit code.' });
      load();
    }
  };

  const handleConfirmMfaRotation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callApi({ action: 'TWO_STEP_CONFIRM', code: totpCode.trim() });
    if (res) {
      setPendingEnrollment(null);
      setTotpCode('');
      setMsg({ kind: 'ok', text: 'Authenticator app rotated. Your old setup key is no longer accepted.' });
      load();
    }
  };

  const handleGenerateRecoveryCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callApi({ action: 'GENERATE_RECOVERY_CODES', currentPassword: recoveryPassword });
    if (res?.codes) {
      setRecoveryPassword('');
      setFreshRecoveryCodes(res.codes);
      setCopiedCodes(false);
      setMsg({ kind: 'ok', text: `Generated ${res.codes.length} single-use recovery codes. Save them somewhere safe now — they will not be shown again.` });
      load();
    }
  };

  const handleCopyCodes = async () => {
    if (!freshRecoveryCodes) return;
    try {
      await navigator.clipboard.writeText(freshRecoveryCodes.join('\n'));
      setCopiedCodes(true);
    } catch {
      // Clipboard may be blocked; codes remain selectable.
    }
  };

  if (loading || !data) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">My sign-in security</h3>
          <p className="text-slate-500">Manage your own password, active sessions, and authenticator app. Two-step sign-in is mandatory for staff and cannot be turned off.</p>
        </div>
        <AdminStatusBadge status={data.twoStepEnabled ? 'MFA_ENABLED' : 'MFA_PENDING'} />
      </div>

      {msg && (
        <div
          className={`p-2.5 rounded-lg border ${
            msg.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleChangePassword} className="space-y-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
          <div className="font-semibold text-slate-900 dark:text-white">Change password</div>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            aria-label="Current password"
            required
            className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New strong password (12+ chars)"
            aria-label="New password"
            required
            className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-3.5 py-2 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold disabled:opacity-40 hover:bg-[var(--bkc-primary-hover)]"
          >
            Update password
          </button>
        </form>

        <div className="space-y-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
          <div className="font-semibold text-slate-900 dark:text-white">Rotate authenticator app</div>
          {!pendingEnrollment ? (
            <form onSubmit={handleStartMfaRotation} className="space-y-2.5">
              <p className="text-slate-500">Your current authenticator stays active until you confirm the new one.</p>
              <input
                type="password"
                value={mfaPassword}
                onChange={(e) => setMfaPassword(e.target.value)}
                placeholder="Confirm current password"
                aria-label="Confirm current password for authenticator rotation"
                required
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Generate new setup key
              </button>
            </form>
          ) : (
            <form onSubmit={handleConfirmMfaRotation} className="space-y-2">
              <div className="font-mono text-xs break-all p-2 rounded bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 select-all">
                {pendingEnrollment.secret}
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code from new app entry"
                aria-label="6-digit authenticator code"
                required
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy || totpCode.length !== 6}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-40 hover:bg-emerald-700"
                >
                  Confirm &amp; activate
                </button>
                <button
                  type="button"
                  onClick={() => { setPendingEnrollment(null); setTotpCode(''); }}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 font-semibold"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="space-y-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 dark:text-white">Recovery codes (single-use)</div>
          <span className="text-[11px] font-semibold text-slate-500">
            {Number(data.recoveryCodesRemaining ?? 0)} unused remaining
          </span>
        </div>
        <p className="text-slate-500">
          Use a recovery code if you lose access to your authenticator app. Generating a new set replaces any previous unused codes.
        </p>
        <form onSubmit={handleGenerateRecoveryCodes} className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={recoveryPassword}
            onChange={(e) => setRecoveryPassword(e.target.value)}
            placeholder="Confirm current password"
            aria-label="Confirm current password for recovery codes"
            required
            className="flex-1 min-w-[200px] min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <button
            type="submit"
            disabled={busy || !data.twoStepEnabled}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Generate new recovery codes
          </button>
        </form>
        {freshRecoveryCodes && (
          <div className="mt-2 p-3 rounded-lg border border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/30 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-amber-900 dark:text-amber-200">Save these codes now — shown once only</span>
              <button
                type="button"
                onClick={handleCopyCodes}
                className="px-2.5 py-1 rounded border border-amber-400 bg-white dark:bg-slate-900 font-semibold text-amber-900 dark:text-amber-200"
              >
                {copiedCodes ? 'Copied' : 'Copy all'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs text-slate-900 dark:text-slate-100 select-all">
              {freshRecoveryCodes.map((c) => (
                <div key={c} className="px-2 py-1.5 rounded bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 text-center">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 dark:text-white">Active sessions ({(data.sessions || []).length})</div>
          {(data.sessions || []).length > 1 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSignOutOthers}
              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Sign out other devices
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-3 py-2">Device</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2">Signed in</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data.sessions || []).map((s: any) => (
                <tr key={s.ref}>
                  <td className="px-3 py-2 font-medium">{s.device}{s.current ? ' (this device)' : ''}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{s.location}</td>
                  <td className="px-3 py-2 text-slate-500">{formatIndiaDate(s.signedInAt, { withTime: true })}</td>
                  <td className="px-3 py-2 text-right">
                    {!s.current && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSignOutOne(s.ref)}
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        Sign out
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {Array.isArray(data.activity) && data.activity.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-semibold text-slate-900 dark:text-white">Recent sign-in activity</div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.activity.slice(0, 6).map((a: any, idx: number) => (
              <li key={idx} className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                <span>{adminLabel(a.event)} · {a.location}</span>
                <span className="text-slate-500">{formatIndiaDate(a.at, { withTime: true })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
