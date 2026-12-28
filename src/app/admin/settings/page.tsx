'use client';

// System settings in plain words. Phase 92: the staff console notice can be changed, with a second person's approval.
// Regulatory limits and how lending works are shown but can never be changed here.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatusBadge, getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { ActionNotice, ApproverNote, ReasonField, inputCls, reasonOk } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet } from '@/components/admin/useStaffRole';
import { TextField } from '@/components/admin/SettingField';
import type { DetailField } from '@/lib/company/details';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface FormField extends DetailField { value: string | boolean }
interface Setting { form: FormField[] | null; key: string; label: string; about: string; canChange: boolean; updatedAt: string | null; lines: Array<{ label: string; paise?: string; text?: string }> }
interface Data { settings: Setting[]; schemaReady: boolean; canAsk: boolean; approvers: Array<{ id: string; label: string }>; providers: Array<{ providerKey: string; displayName: string; status: string }> }

export default function AdminSystemConfigPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [edit, setEdit] = useState<Setting | null>(null);
  const [text, setText] = useState('');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [takeDown, setTakeDown] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    staffGet('/api/v1/admin/config').then((d) => { setData(d); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (error) return <AdminErrorState title="Couldn't load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;

  const ask = async () => {
    if (!edit) return;
    setBusy(true);
    setFailed(null);
    try {
      const r = await fetch('/api/v1/admin/config', {
        method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        body: JSON.stringify({ configKey: edit.key, configValue: edit.form ? (takeDown ? { remove: true } : values) : { message: text.trim() }, reason: reason.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new StaffApiError(j.error || `HTTP ${r.status}`, r.status);
      setNotice({ ok: true, text: edit.form ? 'Asked for. The public pages change once a different person approves it under Access requests.' : 'Asked for. The new text appears once a different person approves it under Access requests.' });
      setEdit(null);
    } catch (e) {
      setFailed(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader title="System settings" description="How the platform is set up and which outside providers are connected. RBI limits are shown for reference and cannot be changed here." breadcrumbs={[{ label: 'System settings' }]} />
      <ActionNotice notice={notice} />
      <p className="text-sm text-[var(--bkc-body)]">Your own password, authenticator, recovery codes and signed-in devices are in <Link href="/admin/my-security" className="font-semibold text-[var(--bkc-primary)] underline-offset-2 hover:underline">My security</Link>.</p>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          {data.settings.map((s) => (
            <Card key={s.key} className="space-y-3 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[var(--bkc-ink)]">{s.label}</h2>
                  <p className="text-sm text-[var(--bkc-muted)]">{s.about}</p>
                </div>
                {s.canChange && data.canAsk && data.schemaReady
                  ? <Button size="sm" variant="outline" onClick={() => { setEdit(s); setText(s.lines[0]?.text === 'None yet' ? '' : s.lines[0]?.text || ''); setValues(Object.fromEntries((s.form || []).map((f) => [f.name, f.value]))); setTakeDown(false); setReason(''); setFailed(null); }}>Change</Button>
                  : !s.canChange && <span className="rounded-full bg-[var(--bkc-surface-alt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--bkc-body)]">Locked</span>}
              </div>
              <dl className="divide-y divide-[var(--bkc-rule)] text-sm">
                {s.lines.map((l) => (
                  <div key={l.label} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
                    <dt className="text-[var(--bkc-muted)]">{l.label}</dt>
                    <dd className="min-w-0 break-words font-medium text-[var(--bkc-ink)]">{l.paise !== undefined ? formatInrFromPaise(l.paise) : l.text}</dd>
                  </div>
                ))}
              </dl>
              {s.canChange && !data.schemaReady && <p className="text-xs text-[var(--bkc-caution)]">Changing this needs a database update (migration 078).</p>}
              {s.updatedAt && <p className="text-xs text-[var(--bkc-muted)]">Last changed {formatIndiaDate(s.updatedAt, { withTime: true })}</p>}
            </Card>
          ))}
        </div>
        <Card className="self-start p-5">
          <h2 className="text-base font-bold text-[var(--bkc-ink)]">Outside providers</h2>
          <p className="text-sm text-[var(--bkc-muted)]">Services this platform uses, and whether each is connected.</p>
          <ul className="mt-2 divide-y divide-[var(--bkc-rule)] text-sm">
            {data.providers.map((p) => (
              <li key={p.providerKey} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="min-w-0 break-words text-[var(--bkc-ink)]">{p.displayName}</span>
                <AdminStatusBadge status={p.status} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Modal
        isOpen={edit !== null}
        onClose={() => { if (!busy) setEdit(null); }}
        title={edit ? `Change the ${edit.label.toLowerCase()}` : ''}
        description={edit?.form ? 'A different person must approve these details before anyone outside sees them.' : 'A different person must approve the new text before staff see it.'}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setEdit(null)} disabled={busy}>Cancel</Button>
            <Button variant="brand" onClick={ask} isLoading={busy} disabled={busy || !reasonOk(reason) || (edit?.form ? !takeDown && edit.form.some((f) => f.required && (f.type === 'confirm' ? values[f.name] !== true : !String(values[f.name] || '').trim())) : text.trim().length < 10)}>Ask for approval</Button>
          </div>
        }
      >
        <div className="space-y-4">
          {edit?.form ? (
            <>
              {edit.lines.length > 1 && (
                <label className="flex items-start gap-2 text-sm text-[var(--bkc-body)]">
                  <input type="checkbox" className="mt-1" checked={takeDown} onChange={(e) => setTakeDown(e.target.checked)} />
                  Take these details down instead
                </label>
              )}
              {!takeDown && edit.form.map((f) => <TextField key={f.name} field={f} value={values[f.name] ?? ''} onChange={(v) => setValues((o) => ({ ...o, [f.name]: v }))} />)}
            </>
          ) : <label className="block text-sm font-medium text-[var(--bkc-body)]">
            New text
            <input value={text} maxLength={160} onChange={(e) => setText(e.target.value)} className={inputCls} />
            <span className="block text-xs font-normal text-[var(--bkc-muted)]">Up to 160 characters. It must say that this is a sandbox.</span>
          </label>}
          <ReasonField label="Why" value={reason} onChange={setReason} />
          <ApproverNote approvers={data.approvers.map((a) => a.label)} />
          {failed && <ActionNotice notice={{ ok: false, text: failed }} />}
        </div>
      </Modal>
    </div>
  );
}
