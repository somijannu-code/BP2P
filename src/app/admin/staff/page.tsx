'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';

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
    return <AdminErrorState title="Staff &amp; Access Control Restricted" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Staff Directory &amp; Role-Based Access Control"
        description="Manage privileged operators via StagingAuthService. Self-privilege escalation is blocked; role modifications revoke active target sessions immediately."
        breadcrumbs={[{ label: 'Staff & Access Control' }]}
      />

      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold">Provision Privileged Staff Account (ADMIN Only)</h3>
        <form onSubmit={handleProvision} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input type="text" placeholder="Display name (e.g. Priya Sharma)" aria-label="Display name" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800" />
          <input type="email" placeholder="staff@bankscart.test" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800" />
          <input type="password" placeholder="Strong password (12+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800" />
          <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800">
            {(data.roleMatrix || []).map((r: any) => (
              <option key={r.role} value={r.role}>{r.role} — {r.label}</option>
            ))}
          </select>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700">Provision Account</button>
        </form>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Staff</th>
              <th className="px-4 py-3">Display name (shown on approvals)</th>
              <th className="px-4 py-3">Role &amp; Status</th>
              <th className="px-4 py-3">Active Sessions</th>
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
                      <button type="button" onClick={() => patchStaff(u.id, { action: 'SET_DISPLAY_NAME', displayName: nameDrafts[u.id] })} className="px-2 py-1 rounded bg-indigo-600 text-white font-semibold">Save</button>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3 space-x-1">
                  <AdminStatusBadge status={u.role} />
                  <AdminStatusBadge status={u.status} />
                </td>
                <td className="px-4 py-3">{u.active_sessions_count} active</td>
                <td className="px-4 py-3 text-right space-x-1.5">
                  <button onClick={() => patchStaff(u.id, { action: 'REVOKE_SESSIONS' })} className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold">Revoke Sessions</button>
                  {u.status === 'ACTIVE' ? (
                    <button onClick={() => patchStaff(u.id, { action: 'UPDATE_STATUS', status: 'SUSPENDED' })} className="px-2 py-1 rounded bg-rose-600 text-white font-semibold">Suspend</button>
                  ) : (
                    <button onClick={() => patchStaff(u.id, { action: 'UPDATE_STATUS', status: 'ACTIVE' })} className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold">Activate</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
