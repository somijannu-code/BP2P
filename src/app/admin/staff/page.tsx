'use client';

// Staff and access. Phase 92: new staff are invited and set their own password and authenticator; a role change,
// turning an account back on and resetting an authenticator each need a second person (Access requests). Suspending
// someone or signing them out takes effect at once, with a reason.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatusBadge, StaffCode, adminLabel, getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { ActionNotice, ApproverNote, NeedsUpdate, ReasonField, inputCls, reasonOk } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet, staffPost, useStaffViewer } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { SelectField } from '@/components/ui/SelectField';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';
import { formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface Person { id: number; email: string; display_name: string | null; role: string; status: string; mfa_enabled: boolean; last_login_at: string | null; active_sessions_count: number }
interface SetupLink { id: string; purpose: 'NEW_STAFF' | 'AUTHENTICATOR_RESET'; email: string; displayName: string | null; roleLabel: string; state: 'NOT_SENT' | 'SENT' | 'EXPIRED' | 'TOO_LATE'; expiresAt: string | null; requestedByUserId: string }
interface Data {
  staff: Person[]; roleMatrix: Array<{ role: string; label: string; description: string }>; accessHistory: any[];
  schemaReady: boolean; viewerId: string; emailConfigured: boolean; setupLinks: SetupLink[]; approvers: Array<{ id: string; label: string }>;
}
type Action = { type: 'INVITE' } | { type: 'ROLE' | 'SUSPEND' | 'REACTIVATE' | 'RESET' | 'NAME'; who: Person } | { type: 'CANCEL_LINK'; link: SetupLink };

const nameOf = (u: Person) => u.display_name || u.email;
const LINK_STATE: Record<SetupLink['state'], string> = {
  NOT_SENT: 'Approved. The link has not been sent yet.', SENT: 'Link sent. Waiting for them to finish.', EXPIRED: 'The link has expired. Send a new one.',
  TOO_LATE: 'The approval is more than 7 days old. Cancel it and ask again.',
};

async function patchStaff(body: Record<string, unknown>) {
  const r = await fetch('/api/v1/admin/staff', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new StaffApiError(j.error || `HTTP ${r.status}`, r.status);
  return j;
}

export default function AdminStaffControlPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [form, setForm] = useState({ name: '', email: '', role: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [shownLink, setShownLink] = useState<{ link: string; notice: string; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<{ id: number; email: string } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const viewer = useStaffViewer();
  const isAdmin = viewer?.role === 'ADMIN';
  const canReset = isAdmin || viewer?.role === 'COMPLIANCE';

  const load = useCallback(() => {
    staffGet('/api/v1/admin/staff').then((d) => { setData(d); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (error) return <AdminErrorState title="Couldn't load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;

  const start = (a: Action) => {
    setAction(a);
    setFailed(null);
    setForm({ name: a.type === 'NAME' ? a.who.display_name || '' : '', email: '', role: '', reason: '' });
  };
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setFailed(null);
    try { const text = await fn(); setNotice({ ok: true, text }); setAction(null); setRevokeTarget(null); load(); }
    catch (e) { setFailed(friendlyErrorMessage(e)); }
    finally { setBusy(false); }
  };
  const ASKED = 'Asked for. Nothing changes until a different person approves it under Access requests.';
  const submit = () => run(async () => {
    if (!action) return '';
    const reason = form.reason.trim();
    if (action.type === 'INVITE') {
      await staffPost('/api/v1/admin/staff', { action: 'INVITE', email: form.email.trim(), displayName: form.name.trim(), role: form.role, reason });
      return `${ASKED} Then they get a link to set their own password and authenticator.`;
    }
    if (action.type === 'CANCEL_LINK') {
      await staffPost(`/api/v1/admin/staff/setup-links/${action.link.id}`, { action: 'CANCEL', reason });
      return 'Cancelled. The link no longer works.';
    }
    const id = action.who.id;
    if (action.type === 'ROLE') { await patchStaff({ targetAuthUserId: id, action: 'ASSIGN_ROLE', role: form.role, reason }); return ASKED; }
    if (action.type === 'REACTIVATE') { await patchStaff({ targetAuthUserId: id, action: 'UPDATE_STATUS', status: 'ACTIVE', reason }); return ASKED; }
    if (action.type === 'RESET') { await staffPost('/api/v1/admin/access-requests', { kind: 'AUTHENTICATOR_RESET', targetAuthUserId: id, reason }); return `${ASKED} If they may be at risk now, sign them out everywhere as well.`; }
    if (action.type === 'NAME') { await patchStaff({ targetAuthUserId: id, action: 'SET_DISPLAY_NAME', displayName: form.name }); return 'Name saved.'; }
    await patchStaff({ targetAuthUserId: id, action: 'UPDATE_STATUS', status: 'SUSPENDED', reason });
    return `${nameOf(action.who)} is suspended and signed out. Turning the account back on needs a second person.`;
  });
  const confirmRevoke = () => run(async () => {
    if (!revokeTarget) return '';
    const j = await staffPost('/api/v1/auth/revoke', { targetAuthUserId: revokeTarget.id, reason: `ADMIN_REVOKE: ${revokeReason.trim()}` });
    return `${revokeTarget.email} was signed out on ${j.revokedCount ?? 'all'} device${j.revokedCount === 1 ? '' : 's'}.`;
  });
  const sendLink = async (l: SetupLink) => {
    setNotice(null);
    setBusy(true);
    try {
      const j = await staffPost(`/api/v1/admin/staff/setup-links/${l.id}`, { action: 'SEND' });
      if (j.link) { setCopied(false); setShownLink({ link: j.link, notice: j.sandboxNotice, email: l.email }); }
      else setNotice(j.emailDelivery === 'SENT' ? { ok: true, text: `The link was emailed to ${l.email}. Any earlier link stopped working.` } : { ok: false, text: 'The email could not be sent. Try again in a few minutes.' });
      load();
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const approvers = data.approvers.map((a) => a.label);
  const who = action && 'who' in action ? action.who : null;
  const roleInfo = data.roleMatrix.find((r) => r.role === form.role);
  const TITLE: Record<Action['type'], string> = {
    INVITE: 'Invite a new staff member', ROLE: `Change ${who ? nameOf(who) : ''}'s role`, SUSPEND: `Suspend ${who ? nameOf(who) : ''}?`, REACTIVATE: `Turn ${who ? nameOf(who) : ''}'s account back on`,
    RESET: `Reset ${who ? nameOf(who) : ''}'s authenticator`, NAME: 'Change the display name', CANCEL_LINK: 'Cancel this link',
  };
  const ABOUT: Record<Action['type'], string> = {
    INVITE: 'After a second person approves, they get a link that works once, for 24 hours. They choose their own password; nobody else ever sees it.',
    ROLE: 'After a second person approves, they are signed out and see their new screens when they sign in again.',
    SUSPEND: 'Takes effect now: they are signed out and cannot sign in.', REACTIVATE: 'They can sign in again once a second person approves.',
    RESET: 'For someone who has lost their phone. Check it is really them, for example by a call you make to them. Once approved, the old authenticator stops working, they are signed out, and they get a link to set up a new one.',
    NAME: 'Shown to colleagues on approvals.', CANCEL_LINK: 'The link stops working at once.',
  };
  const ready = action && (action.type === 'NAME' || reasonOk(form.reason)) &&
    (action.type !== 'INVITE' || (form.name.trim().length > 1 && form.email.includes('@') && form.role)) && (action.type !== 'ROLE' || (form.role && form.role !== who?.role));
  const needsTwo = action && ['INVITE', 'ROLE', 'REACTIVATE', 'RESET'].includes(action.type);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Staff and access"
        description="Who can use the staff console and what they can do. No one can change their own role, and new access always needs two people."
        breadcrumbs={[{ label: 'Staff and access' }]}
        actions={isAdmin && data.schemaReady ? <Button variant="brand" onClick={() => start({ type: 'INVITE' })}>Invite staff</Button> : undefined}
      />
      {!data.schemaReady && <NeedsUpdate />}
      <ActionNotice notice={notice} />
      {isAdmin && data.schemaReady && approvers.length === 0 && <ApproverNote approvers={approvers} />}

      {canReset && data.setupLinks.length > 0 && (
        <section aria-labelledby="links-open" className="space-y-3">
          <h2 id="links-open" className="text-base font-bold text-[var(--bkc-ink)]">Set-up links not used yet</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {data.setupLinks.map((l) => {
              const mayManage = isAdmin || l.purpose === 'AUTHENTICATOR_RESET';
              const mayCollect = data.emailConfigured || l.requestedByUserId === data.viewerId;
              return (
                <Card key={l.id} className="space-y-2 p-4 text-sm">
                  <p className="break-words font-semibold text-[var(--bkc-ink)]">{l.displayName || l.email}</p>
                  <p className="break-words text-[var(--bkc-body)]">{l.purpose === 'NEW_STAFF' ? `New staff: ${l.roleLabel}` : 'New authenticator'} · {l.email}</p>
                  <p className="text-xs text-[var(--bkc-muted)]">{LINK_STATE[l.state]}{l.state === 'SENT' && l.expiresAt ? ` It expires ${formatIndiaDate(l.expiresAt, { withTime: true })}.` : ''}</p>
                  {mayManage && (
                    <div className="flex flex-wrap gap-2">
                      {l.state !== 'TOO_LATE' && mayCollect && <Button size="sm" variant="outline" disabled={busy} onClick={() => sendLink(l)}>{data.emailConfigured ? (l.state === 'NOT_SENT' ? 'Send link' : 'Send again') : (l.state === 'NOT_SENT' ? 'Get the link' : 'Get a new link')}</Button>}
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => start({ type: 'CANCEL_LINK', link: l })}>Cancel</Button>
                    </div>
                  )}
                  {mayManage && !mayCollect && l.state !== 'TOO_LATE' && <p className="text-xs text-[var(--bkc-muted)]">Email is not set up, so only the person who asked can collect this link.</p>}
                </Card>
              );
            })}
          </div>
        </section>
      )}

      <section aria-labelledby="staff-list" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="staff-list" className="text-base font-bold text-[var(--bkc-ink)]">Staff ({data.staff.length})</h2>
          {canReset && <Link href="/admin/access-requests" className="text-sm font-semibold text-[var(--bkc-primary)] underline underline-offset-2">See access requests</Link>}
        </div>
        {data.staff.length === 0 ? <AdminEmptyState title="No staff yet" description="Invite the first person to get started." /> : (
          <ul className="space-y-3">
            {data.staff.map((u) => {
              const me = String(u.id) === data.viewerId;
              const on = u.status === 'ACTIVE';
              return (
                <li key={u.id}>
                  <Card className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                    <div className="min-w-0 space-y-1 text-sm">
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-[var(--bkc-ink)]"><span className="break-words">{nameOf(u)}{me ? ' (you)' : ''}</span>{!on && <AdminStatusBadge status={u.status} />}</p>
                      {u.display_name && <p className="text-[var(--bkc-muted)] [overflow-wrap:anywhere]">{u.email}</p>}
                      <p className="text-[var(--bkc-body)]">{data.roleMatrix.find((r) => r.role === u.role)?.label || adminLabel(u.role)}</p>
                      <p className="text-xs text-[var(--bkc-muted)]">
                        {u.last_login_at ? `Last signed in ${formatIndiaDate(u.last_login_at, { withTime: true })}` : 'Has not signed in yet'} · {u.active_sessions_count === 0 ? 'not signed in now' : `signed in on ${u.active_sessions_count} device${u.active_sessions_count === 1 ? '' : 's'}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 md:justify-end">
                      {me && <Link href="/admin/my-security" className="inline-flex min-h-[34px] items-center text-sm font-semibold text-[var(--bkc-primary)] underline underline-offset-2">My security</Link>}
                      {isAdmin && <Button size="sm" variant="ghost" onClick={() => start({ type: 'NAME', who: u })}>Edit name</Button>}
                      {canReset && !me && on && data.schemaReady && <Button size="sm" variant="outline" onClick={() => start({ type: 'RESET', who: u })}>Reset authenticator</Button>}
                      {isAdmin && (
                        <>
                          {!me && data.schemaReady && <Button size="sm" variant="outline" onClick={() => start({ type: 'ROLE', who: u })}>Change role</Button>}
                          {!me && on && <Button size="sm" variant="outline" onClick={() => { setRevokeTarget({ id: u.id, email: u.email }); setRevokeReason(''); setFailed(null); }}>Sign out everywhere</Button>}
                          {!me && on && <Button size="sm" variant="destructive" onClick={() => start({ type: 'SUSPEND', who: u })}>Suspend</Button>}
                          {!me && !on && data.schemaReady && <Button size="sm" variant="outline" onClick={() => start({ type: 'REACTIVATE', who: u })}>Turn back on</Button>}
                        </>
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {data.accessHistory?.length > 0 && (
        <details className="rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--bkc-ink)]">Recent sign-in and access events</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-[var(--bkc-muted)]"><tr><th className="py-2 pr-4">When</th><th className="py-2 pr-4">Event</th><th className="py-2 pr-4">Account</th><th className="py-2 pr-4">Role</th><th className="py-2">Result</th></tr></thead>
              <tbody className="divide-y divide-[var(--bkc-rule)]">
                {data.accessHistory.map((ev) => (
                  <tr key={ev.id}>
                    <td className="whitespace-nowrap py-2 pr-4">{formatIndiaDate(ev.created_at, { withTime: true })}</td>
                    <td className="py-2 pr-4"><StaffCode code={ev.event_type} /></td>
                    <td className="py-2 pr-4">#{ev.auth_user_id ?? '—'}</td>
                    <td className="py-2 pr-4">{ev.actor_role ? adminLabel(ev.actor_role) : '—'}</td>
                    <td className="py-2"><AdminStatusBadge status={ev.outcome || 'UNKNOWN'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <Modal
        isOpen={action !== null}
        onClose={() => { if (!busy) setAction(null); }}
        title={action ? TITLE[action.type] : ''}
        description={action ? ABOUT[action.type] : undefined}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setAction(null)} disabled={busy}>Cancel</Button>
            <Button variant={action?.type === 'SUSPEND' || action?.type === 'CANCEL_LINK' ? 'destructive' : 'brand'} onClick={submit} isLoading={busy} disabled={busy || !ready}>
              {needsTwo ? 'Ask for approval' : action?.type === 'SUSPEND' ? 'Suspend now' : action?.type === 'CANCEL_LINK' ? 'Cancel the link' : 'Save'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {(action?.type === 'INVITE' || action?.type === 'NAME') && (
            <label className="block text-sm font-medium text-[var(--bkc-body)]">Full name<input value={form.name} maxLength={80} autoComplete="off" onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} /></label>
          )}
          {action?.type === 'INVITE' && (
            <label className="block text-sm font-medium text-[var(--bkc-body)]">Work email<input type="email" value={form.email} autoComplete="off" onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
              <span className="block text-xs font-normal text-[var(--bkc-muted)]">It must not already have a Bankscart login, including a customer one.</span></label>
          )}
          {(action?.type === 'INVITE' || action?.type === 'ROLE') && (
            <div>
              <label htmlFor="staff-role" className="mb-1 block text-sm font-medium text-[var(--bkc-body)]">{action.type === 'ROLE' ? 'New role' : 'Role'}</label>
              <SelectField id="staff-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} aria-label="Staff role">
                <option value="">Choose a role</option>
                {data.roleMatrix.filter((r) => r.role !== who?.role).map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
              </SelectField>
              {roleInfo && <p className="mt-1 text-xs text-[var(--bkc-muted)]">{roleInfo.description}</p>}
            </div>
          )}
          {action?.type !== 'NAME' && <ReasonField label="Reason" value={form.reason} onChange={(v) => setForm({ ...form, reason: v })} />}
          {needsTwo && <ApproverNote approvers={who ? data.approvers.filter((a) => a.id !== String(who.id)).map((a) => a.label) : approvers} />}
          {failed && <ActionNotice notice={{ ok: false, text: failed }} />}
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(revokeTarget)}
        onClose={() => { if (!busy) setRevokeTarget(null); }}
        title="Sign this person out everywhere?"
        description={revokeTarget ? `Every open session for ${revokeTarget.email} ends now. They can sign in again with their password and authenticator.` : undefined}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setRevokeTarget(null)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={confirmRevoke} isLoading={busy} disabled={busy || revokeReason.trim().length < MIN_REVIEW_NOTE_LENGTH}>Sign out everywhere</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <ReasonField label="Reason" value={revokeReason} onChange={setRevokeReason} />
          {failed && <ActionNotice notice={{ ok: false, text: failed }} />}
        </div>
      </Modal>

      <Modal
        isOpen={shownLink !== null}
        onClose={() => setShownLink(null)}
        title="Set-up link"
        description={shownLink?.notice}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => { if (shownLink) navigator.clipboard?.writeText(shownLink.link).then(() => setCopied(true)).catch(() => setCopied(false)); }}>{copied ? 'Copied' : 'Copy link'}</Button>
            <Button variant="brand" onClick={() => setShownLink(null)}>Done</Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--bkc-body)]">For <strong className="break-all">{shownLink?.email}</strong>:</p>
        <p className="mt-2 select-all break-all rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] p-3 font-mono text-xs text-[var(--bkc-ink)]">{shownLink?.link}</p>
      </Modal>
    </div>
  );
}
