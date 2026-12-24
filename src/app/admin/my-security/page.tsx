'use client';

// Phase 92: every staff member's own sign-in security — password, authenticator, and where they are signed in.
// Changing either sign-in factor needs a code from the authenticator in use now.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { AuthenticatorKey } from '@/components/admin/AuthenticatorKey';
import { StaffRecoveryCodes } from '@/components/admin/StaffRecoveryCodes';
import { ActionNotice, inputCls } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet, staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const API = '/api/v1/admin/me/security';
interface Overview {
  account: { email: string; displayName: string | null; roleLabel: string };
  twoStepEnabled: boolean;
  recoveryCodesRemaining: number;
  sessions: Array<{ ref: string; current: boolean; device: string; location: string; signedInAt: string }>;
  activity: Array<{ event: string; outcome: string; location: string; at: string }>;
}
const ACTIVITY: Record<string, string> = {
  LOGIN_SUCCESS: 'Signed in', LOGIN_FAILED: 'Wrong password entered', LOGIN_MFA_FAILED: 'Wrong authenticator code entered',
  LOGIN_ACCOUNT_LOCKED: 'Sign-in blocked after too many tries', PASSWORD_CHANGED: 'Password changed', PASSWORD_RECOVERY_COMPLETED: 'Password reset by email link',
  STAFF_MFA_ROTATED: 'New authenticator set up', STAFF_AUTHENTICATOR_RESET: 'Authenticator reset by two colleagues', STAFF_ACCOUNT_ACTIVATED: 'Account activated',
  ROLE_ASSIGNED: 'Role changed', MFA_RECOVERY_CODES_GENERATED: 'New recovery codes made', LOGIN_MFA_RECOVERY_CODE_USED: 'Signed in with a recovery code', SESSION_SIGNED_OUT_BY_USER: 'A device was signed out', OTHER_SESSIONS_SIGNED_OUT: 'Other devices signed out',
};

function CodeInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm text-[var(--bkc-body)]">
      {label}
      <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${inputCls} max-w-[11rem] font-mono tracking-[0.25em]`} />
    </label>
  );
}

export default function MySecurityPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: '', next: '', again: '', code: '' });
  const [swap, setSwap] = useState({ password: '', code: '', newCode: '' });
  const [key, setKey] = useState<{ secret: string; uri: string } | null>(null);

  const load = useCallback(() => {
    staffGet(API).then((d) => { setData(d); setError(null); }).catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const run = async (name: string, fn: () => Promise<string>) => {
    setBusy(name);
    setNotice(null);
    try { setNotice({ ok: true, text: await fn() }); load(); }
    catch (e) { setNotice({ ok: false, text: friendlyErrorMessage(e) }); }
    finally { setBusy(null); }
  };

  if (error) return <AdminErrorState title="Couldn't load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  const others = data.sessions.filter((s) => !s.current).length;

  return (
    <div className="space-y-6">
      <AdminPageHeader title="My security" description={`${data.account.displayName || data.account.email} · ${data.account.roleLabel}`} breadcrumbs={[{ label: 'My security' }]} />
      <ActionNotice notice={notice} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            if (pw.next !== pw.again) { setNotice({ ok: false, text: "The two new passwords don't match." }); return; }
            void run('pw', async () => {
              const r = await staffPost(API, { action: 'CHANGE_PASSWORD', currentPassword: pw.current, newPassword: pw.next, code: pw.code });
              setPw({ current: '', next: '', again: '', code: '' });
              return `Password changed. ${r.otherSessionsSignedOut ? `${r.otherSessionsSignedOut} other device${r.otherSessionsSignedOut === 1 ? ' was' : 's were'} signed out.` : ''}`.trim();
            });
          }}>
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">Change your password</h2>
            <label className="block text-sm text-[var(--bkc-body)]">Current password<input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={inputCls} /></label>
            <label className="block text-sm text-[var(--bkc-body)]">New password<input type="password" autoComplete="new-password" required minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={inputCls} /></label>
            <label className="block text-sm text-[var(--bkc-body)]">Type it again<input type="password" autoComplete="new-password" required minLength={12} value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} className={inputCls} /></label>
            <CodeInput label="Code from your authenticator" value={pw.code} onChange={(v) => setPw({ ...pw, code: v })} />
            <p className="text-xs text-[var(--bkc-muted)]">At least 12 characters, with upper-case and lower-case letters and a number. Your other devices are signed out.</p>
            <Button type="submit" variant="brand" isLoading={busy === 'pw'} disabled={busy !== null || pw.code.length !== 6}>Change password</Button>
          </form>
        </Card>

        <Card className="space-y-3 p-5">
          <h2 className="text-base font-bold text-[var(--bkc-ink)]">Your authenticator</h2>
          <p className="text-sm text-[var(--bkc-body)]">Every staff member signs in with a code from an authenticator app. It can&apos;t be turned off, but you can move it to a new phone while the old one still works.</p>
          {!key ? (
            <form className="space-y-3" onSubmit={(e) => {
              e.preventDefault();
              void run('swap', async () => {
                const r = await staffPost(API, { action: 'TWO_STEP_START', currentPassword: swap.password, code: swap.code });
                setKey({ secret: r.secret, uri: r.otpauthUri });
                setSwap({ password: '', code: '', newCode: '' });
                return 'Add the new key to your app, then enter the code it shows. Your current authenticator keeps working until you do.';
              });
            }}>
              <label className="block text-sm text-[var(--bkc-body)]">Your password<input type="password" autoComplete="current-password" required value={swap.password} onChange={(e) => setSwap({ ...swap, password: e.target.value })} className={inputCls} /></label>
              <label className="block text-sm text-[var(--bkc-body)]">Code from your current authenticator, or a recovery code
                <input autoComplete="one-time-code" maxLength={9} required value={swap.code} onChange={(e) => setSwap({ ...swap, code: e.target.value.toUpperCase().replace(/[^0-9A-Z-]/g, '') })} className={`${inputCls} max-w-[13rem] font-mono tracking-[0.15em]`} />
              </label>
              <Button type="submit" variant="outline" isLoading={busy === 'swap'} disabled={busy !== null || !swap.password || swap.code.length < 6}>Set up a new authenticator</Button>
              <p className="text-xs text-[var(--bkc-muted)]">Lost your phone and your recovery codes? Ask an administrator or compliance officer to request a reset. A second person approves it.</p>
            </form>
          ) : (
            <form className="space-y-3" onSubmit={(e) => {
              e.preventDefault();
              void run('confirm', async () => {
                await staffPost(API, { action: 'TWO_STEP_CONFIRM', code: swap.newCode });
                setKey(null);
                setSwap({ password: '', code: '', newCode: '' });
                return 'Your new authenticator is in use. Remove the old entry from your app. Your other devices were signed out.';
              });
            }}>
              <AuthenticatorKey secret={key.secret} otpauthUri={key.uri} account={data.account.email} />
              <CodeInput label="Code from the new authenticator" value={swap.newCode} onChange={(v) => setSwap({ ...swap, newCode: v })} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="brand" isLoading={busy === 'confirm'} disabled={busy !== null || swap.newCode.length !== 6}>Use this authenticator</Button>
                <Button variant="ghost" onClick={() => { setKey(null); setNotice(null); }}>Keep the old one</Button>
              </div>
            </form>
          )}
        </Card>

        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">Where you are signed in</h2>
            {others > 0 && (
              <Button size="sm" variant="outline" isLoading={busy === 'others'} disabled={busy !== null}
                onClick={() => run('others', async () => { const r = await staffPost(API, { action: 'SIGN_OUT_OTHERS' }); return `${r.signedOut} other device${r.signedOut === 1 ? ' was' : 's were'} signed out.`; })}>
                Sign out all others
              </Button>
            )}
          </div>
          <ul className="divide-y divide-[var(--bkc-rule)]">
            {data.sessions.map((s) => (
              <li key={s.ref} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="min-w-0 text-[var(--bkc-ink)]">{s.device}{s.current && <strong className="ml-2 text-xs text-[var(--bkc-primary)]">This device</strong>}
                  <span className="block text-xs text-[var(--bkc-muted)]">{s.location} · since {formatIndiaDate(s.signedInAt, { withTime: true })}</span></span>
                {!s.current && (
                  <Button size="sm" variant="ghost" disabled={busy !== null} aria-label={`Sign out ${s.device}`}
                    onClick={() => run(s.ref, async () => { await staffPost(API, { action: 'SIGN_OUT_SESSION', ref: s.ref }); return 'That device was signed out.'; })}>Sign out</Button>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <StaffRecoveryCodes recoveryCodesRemaining={data.recoveryCodesRemaining ?? 0} onChanged={load} />

        <Card className="space-y-3 p-5">
          <h2 className="text-base font-bold text-[var(--bkc-ink)]">Recent activity on your account</h2>
          {data.activity.length === 0 ? <p className="text-sm text-[var(--bkc-muted)]">Nothing recorded yet.</p> : (
            <ul className="divide-y divide-[var(--bkc-rule)]">
              {data.activity.map((a, i) => (
                <li key={`${a.at}-${i}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span className="text-[var(--bkc-ink)]">{ACTIVITY[a.event] || 'Security event'}</span>
                  <span className="text-xs text-[var(--bkc-muted)]">{formatIndiaDate(a.at, { withTime: true })}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-[var(--bkc-muted)]">Don&apos;t recognise something? Change your password now and tell your administrator.</p>
        </Card>
      </div>
    </div>
  );
}
