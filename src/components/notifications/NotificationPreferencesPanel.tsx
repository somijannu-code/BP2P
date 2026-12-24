'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Notification preferences panel (Phase 65K) — used on the borrower and lender settings pages.
// Optional categories can be switched per channel; mandatory notices are shown locked with the reason.
// Success is shown only after the server confirms the save.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { Lock, Save, CheckCircle2, AlertTriangle } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { PhoneAlertsSwitch } from './PhoneAlertsSwitch';

interface Category {
  code: string;
  label: string;
  description: string;
  mandatory: boolean;
  lockedReason: string | null;
  channels: Record<string, boolean>;
}
interface Prefs { channels: string[]; categories: Category[] }

const CHANNEL_LABEL: Record<string, string> = { EMAIL: 'Email', SMS: 'SMS', IN_APP: 'In app' };

export default function NotificationPreferencesPanel() {
  const { tp, tpv } = useI18n();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/me/notification-preferences', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw apiError(j, 'Could not load your notification preferences.');
        if (!cancelled) { setPrefs({ channels: j.channels, categories: j.categories }); setDraft({}); setError(null); }
      })
      .catch((e: Error) => { if (!cancelled) setError(friendlyErrorMessage(e)); });
    return () => { cancelled = true; };
  }, [version]);

  const value = (c: Category, ch: string) => {
    const k = `${c.code}|${ch}`;
    return k in draft ? draft[k] : Boolean(c.channels[ch]);
  };
  const changes = prefs
    ? prefs.categories.flatMap((c) => (c.mandatory ? [] : prefs.channels
        .filter((ch) => `${c.code}|${ch}` in draft && draft[`${c.code}|${ch}`] !== Boolean(c.channels[ch]))
        .map((ch) => ({ category: c.code, channel: ch, enabled: draft[`${c.code}|${ch}`] }))))
    : [];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changes.length === 0) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const r = await fetch('/api/v1/me/notification-preferences', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({ source: 'SETTINGS_UI', preferences: changes }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) { setError(j.error || 'Your preferences could not be saved.'); return; }
      setMessage(j.changed === 0 ? 'No changes to save.' : 'Your notification preferences were saved.');
      setVersion((v) => v + 1);
    } finally {
      setSaving(false);
    }
  };

  if (!prefs) {
    return <p className="text-xs text-slate-500" role="status">{error || 'Loading notification preferences…'}</p>;
  }

  return (
    <form onSubmit={save} className="space-y-3 text-xs">
      {message && (
        <p role="status" className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {message}
        </p>
      )}
      {error && (
        <p role="alert" className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900 text-rose-800 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </p>
      )}
      <PhoneAlertsSwitch />
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">{tp('Message type')}</th>
              {prefs.channels.map((ch) => <th key={ch} className="px-3 py-2 text-center">{tp(CHANNEL_LABEL[ch] || ch)}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {prefs.categories.map((c) => (
              <tr key={c.code}>
                <td className="px-3 py-2">
                  <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    {c.mandatory && <Lock className="w-3 h-3 text-slate-400" aria-hidden="true" />}{tp(c.label)}
                  </div>
                  <div className="text-xs text-slate-500">{tp(c.mandatory ? (c.lockedReason || '') : c.description)}</div>
                </td>
                {prefs.channels.map((ch) => (
                  <td key={ch} className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={tpv('{label} by {channel}', { label: tp(c.label), channel: tp(CHANNEL_LABEL[ch] || ch) }) + (c.mandatory ? ' ' + tp('(always on)') : '')}
                      checked={value(c, ch)}
                      disabled={c.mandatory || saving}
                      onChange={(ev) => setDraft((d) => ({ ...d, [`${c.code}|${ch}`]: ev.target.checked }))}
                      className="rounded w-4 h-4 disabled:opacity-60"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={saving || changes.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] text-white disabled:opacity-50 disabled:cursor-not-allowed">
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : changes.length ? `Save ${changes.length} change${changes.length > 1 ? 's' : ''}` : 'No changes'}
        </button>
      </div>
    </form>
  );
}
