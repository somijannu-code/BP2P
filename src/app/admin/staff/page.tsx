'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { SelectField } from '@/components/ui/SelectField';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel,
  StaffCode,
} from '@/components/admin/AdminComponents';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useStaffViewer, staffPost } from '@/components/admin/useStaffRole';
import { formatIndiaDate } from '@/lib/ui/format';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';

export default function AdminStaffControlPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('KYC_OFFICER');
  const [newName, setNewName] = useState('');
  // Display-name edits per staff row (Phase 65P); a row shows the saved name until edited.
  const [nameDrafts, setNameDrafts] = useState<Record<number, string>>({});
  // Phase 82 (K1): "Sign out everywhere" goes through /api/v1/auth/revoke, which only ADMIN may use
  // on another person and which stores the typed reason on every revoked session.
  const viewer = useStaffViewer();
  const isAdmin = viewer?.role === 'ADMIN';
  const [revokeTarget, setRevokeTarget] = useState<{ id: number; email: string } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeBusy, setRevokeBusy] = useState(false);
  // Phase 89 (A7): One-time authenticator setup shown immediately after creating a new staff account.
  const [mfaSetup, setMfaSetup] = useState<{ email: string; secret: string; otpAuthUri: string | null } | null>(null);
  const [mfaCopied, setMfaCopied] = useState(false);
  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevokeBusy(true);
    try {
      const j = await staffPost('/api/v1/auth/revoke', { targetAuthUserId: revokeTarget.id, reason: `ADMIN_REVOKE: ${revokeReason.trim()}` });
      setMsg(`Signed out ${revokeTarget.email} on ${j.revokedCount ?? 'all'} session(s).`);
      setRevokeTarget(null);
      setRevokeReason('');
      load();
    } catch (e) {
      setMsg(`Blocked: ${e instanceof Error ? e.message : 'request failed'}`);
    } finally {
      setRevokeBusy(false);
    }
  };

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/staff', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch('/api/v1/admin/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ email: newEmail, password: newPassword, role: newRole, enableMfa: true, displayName: newName.trim() || undefined }),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Provisioned staff user #${j.user.id} (${j.user.role}).` : `Blocked: ${j.error}`);
    if (res.ok && j.success) {
      if (j.mfaEnrollment?.secret) {
        setMfaCopied(false);
        setMfaSetup({
          email: j.user.email || newEmail,
          secret: j.mfaEnrollment.secret,
          otpAuthUri: j.mfaEnrollment.otpAuthUri || null,
        });
      }
      setNewEmail('');
      setNewPassword('');
      setNewName('');
      load();
    }
  };

  const patchStaff = async (targetAuthUserId: number, payload: Record<string, any>) => {
    setMsg(null);
    const res = await fetch('/api/v1/admin/staff', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ targetAuthUserId, ...payload }),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Updated staff account #${targetAuthUserId}.` : `Blocked: ${j.error}`);
    if (res.ok && j.success && payload.action === 'SET_DISPLAY_NAME') {
      setNameDrafts((d) => { const next = { ...d }; delete next[targetAuthUserId]; return next; });
    }
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Staff and access"
        description="Add staff and set their roles. No one can raise their own access, and changing someone's role signs them out."
        breadcrumbs={[{ label: 'Staff and access' }]}
      />

      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold">Provision Privileged Staff Account (ADMIN Only)</h3>
        <form onSubmit={handleProvision} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2">
          <input type="text" placeholder="Display name (e.g. Priya Sharma)" aria-label="Display name" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} className="min-h-[42px] px-3 py-2 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-sm text-[var(--bkc-ink)]" />
          <input type="email" placeholder="staff@bankscart.test" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required className="min-h-[42px] px-3 py-2 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-sm text-[var(--bkc-ink)]" />
          <input type="password" placeholder="Strong password (12+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required className="min-h-[42px] px-3 py-2 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-sm text-[var(--bkc-ink)]" />
          <SelectField value={newRole} onChange={(e) => setNewRole(e.target.value)} aria-label="Staff role">
            {(data.roleMatrix || []).map((r: any) => (
              <option key={r.role} value={r.role}>{r.label || adminLabel(r.role)}</option>
            ))}
          </SelectField>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold hover:bg-[var(--bkc-primary-hover)]">Provision Account</button>
        </form>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3">Staff</th>
              <th className="px-4 py-3">Display name (shown on approvals)</th>
              <th className="px-4 py-3">Role &amp; status</th>
              <th className="px-4 py-3">Active sessions</th>
              <th className="px-4 py-3 text-right">Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data.staff || []).map((u: any) => (
              <tr key={u.id}>
                <td className="px-4 py-3 font-medium">{u.email} (#{u.id})</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label={`Display name for staff #${u.id}`}
                      maxLength={80}
                      placeholder="Not set"
                      value={nameDrafts[u.id] ?? u.display_name ?? ''}
                      onChange={(e) => setNameDrafts((d) => ({ ...d, [u.id]: e.target.value }))}
                      className="w-44 px-2 py-1 rounded border bg-slate-50 dark:bg-slate-800"
                    />
                    {nameDrafts[u.id] !== undefined && nameDrafts[u.id] !== (u.display_name ?? '') && (
                      <button type="button" onClick={() => patchStaff(u.id, { action: 'SET_DISPLAY_NAME', displayName: nameDrafts[u.id] })} className="px-2 py-1 rounded bg-[var(--bkc-primary)] text-white font-semibold">Save</button>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3 space-x-1">
                  <AdminStatusBadge status={u.role} />
                  <AdminStatusBadge status={u.status} />
                </td>
                <td className="px-4 py-3">{u.active_sessions_count} active</td>
                <td className="px-4 py-3 text-right space-x-1.5">
                  {isAdmin && (
                    <button type="button" onClick={() => { setRevokeTarget({ id: u.id, email: u.email }); setRevokeReason(''); }} className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold">Sign out everywhere</button>
                  )}
                  {u.status === 'ACTIVE' ? (
                    <button type="button" onClick={() => patchStaff(u.id, { action: 'UPDATE_STATUS', status: 'SUSPENDED' })} className="px-2 py-1 rounded bg-rose-600 text-white font-semibold">Suspend</button>
                  ) : (
                    <button type="button" onClick={() => patchStaff(u.id, { action: 'UPDATE_STATUS', status: 'ACTIVE' })} className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold">Activate</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {Array.isArray(data.accessHistory) && data.accessHistory.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <h3 className="px-4 pt-4 text-sm font-bold">Recent sign-in and access events</h3>
          <table className="w-full text-left text-xs mt-2">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
              <tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Event</th><th className="px-4 py-2">Account</th><th className="px-4 py-2">Done by</th><th className="px-4 py-2">Result</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.accessHistory.map((ev: any) => (
                <tr key={ev.id}>
                  <td className="px-4 py-2">{formatIndiaDate(ev.created_at, { withTime: true })}</td>
                  <td className="px-4 py-2"><StaffCode code={ev.event_type} /></td>
                  <td className="px-4 py-2">#{ev.auth_user_id ?? '—'}</td>
                  <td className="px-4 py-2">{ev.actor_role ? adminLabel(ev.actor_role) : '—'}</td>
                  <td className="px-4 py-2"><AdminStatusBadge status={ev.outcome || 'UNKNOWN'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        isOpen={Boolean(revokeTarget)}
        onClose={() => { if (!revokeBusy) setRevokeTarget(null); }}
        title="Sign this person out everywhere?"
        description={revokeTarget ? `Every open session for ${revokeTarget.email} ends now. They will need to sign in again with their password and authenticator.` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRevokeTarget(null)} disabled={revokeBusy}>Cancel</Button>
            <Button variant="destructive" onClick={confirmRevoke} isLoading={revokeBusy} disabled={revokeBusy || revokeReason.trim().length < MIN_REVIEW_NOTE_LENGTH}>Sign out everywhere</Button>
          </div>
        }
      >
        <label className="block text-xs font-medium text-[var(--bkc-muted)]">
          Reason (kept with each ended session; at least {MIN_REVIEW_NOTE_LENGTH} characters)
          <textarea value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} rows={3} maxLength={200} className="mt-1 w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2 text-sm text-[var(--bkc-ink)]" />
        </label>
      </Modal>

      <Modal
        isOpen={Boolean(mfaSetup)}
        onClose={() => setMfaSetup(null)}
        title="One-time authenticator setup"
        description={mfaSetup ? `Share this setup key securely with ${mfaSetup.email}. It is shown only once and is not stored in logs.` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                if (!mfaSetup?.secret) return;
                navigator.clipboard?.writeText(mfaSetup.secret).then(() => setMfaCopied(true)).catch(() => {});
              }}
            >
              {mfaCopied ? 'Copied' : 'Copy setup key'}
            </Button>
            <Button onClick={() => setMfaSetup(null)}>Done</Button>
          </div>
        }
      >
        {mfaSetup && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-amber-900 dark:text-amber-200">
              This staff member cannot sign in until they add this key to an authenticator app (TOTP). Close this dialog only after recording it safely.
            </div>
            <div>
              <div className="font-semibold text-[var(--bkc-muted)] mb-1">Setup key (Base32)</div>
              <div className="font-mono text-sm break-all rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface-muted)] p-2.5 select-all">{mfaSetup.secret}</div>
            </div>
            {mfaSetup.otpAuthUri && (
              <div>
                <div className="font-semibold text-[var(--bkc-muted)] mb-1">Authenticator URI</div>
                <div className="font-mono text-[11px] break-all rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface-muted)] p-2.5 select-all">{mfaSetup.otpAuthUri}</div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
