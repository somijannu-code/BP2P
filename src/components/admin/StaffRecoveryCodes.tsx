'use client';

// Single-use recovery codes for staff, for signing in when the authenticator app is out of reach. They are shown once.
// Making new ones needs the password and a code from the authenticator, because the codes stand in for it.
import React, { useState } from 'react';
import { inputCls } from '@/components/admin/ReasonField';
import { staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export function StaffRecoveryCodes({ recoveryCodesRemaining, onChanged }: { recoveryCodesRemaining: number; onChanged: () => void }) {
  const [form, setForm] = useState({ password: '', code: '' });
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await staffPost('/api/v1/admin/me/security', { action: 'GENERATE_RECOVERY_CODES', currentPassword: form.password, code: form.code });
      setCodes(r.codes);
      setCopied(false);
      setForm({ password: '', code: '' });
      onChanged();
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-[var(--bkc-ink)]">Recovery codes</h2>
        <span className="text-xs text-[var(--bkc-muted)]">{recoveryCodesRemaining} left to use</span>
      </div>
      <p className="text-sm text-[var(--bkc-body)]">Each code signs you in once if you don&apos;t have your authenticator. Making a new set, or changing your authenticator, stops the old codes working.</p>
      {codes ? (
        <div className="space-y-3 rounded-xl bg-amber-50 p-3 dark:bg-amber-950/40">
          <p role="status" className="text-sm font-semibold text-amber-900 dark:text-amber-200">Save these now. They are not shown again.</p>
          <ul className="grid grid-cols-2 gap-1.5 font-mono text-sm text-[var(--bkc-ink)] sm:grid-cols-3">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(codes.join('\n')).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? 'Copied' : 'Copy all'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setCodes(null)}>I have saved them</Button>
          </div>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={create}>
          <label className="block text-sm text-[var(--bkc-body)]">Your password<input type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputCls} /></label>
          <label className="block text-sm text-[var(--bkc-body)]">Code from your authenticator<input inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '') })} className={`${inputCls} max-w-[11rem] font-mono tracking-[0.25em]`} /></label>
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
          <Button type="submit" variant="outline" isLoading={busy} disabled={busy || !form.password || form.code.length !== 6}>Make 10 new codes</Button>
        </form>
      )}
    </Card>
  );
}
