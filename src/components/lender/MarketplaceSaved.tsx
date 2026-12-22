'use client';
// =============================================================================
// Phase 84: saved searches (with optional new-listing alerts) and saved listings on the lender
// marketplace. Bookmarks and alerts only: nothing here commits money. Each loan is still opened,
// read and confirmed by the lender (Model A).
// =============================================================================
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, BellRing, BellOff, Trash2, Save } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { useI18n } from '@/lib/i18n/client';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';

export interface SavedCriteria {
  riskGrade?: string;
  tenureMonths?: number;
  minRateBps?: number;
  maxRateBps?: number;
  minAmountPaise?: number;
  maxAmountPaise?: number;
  incomeBracket?: string;
  purposeCategory?: string;
}
interface SavedSearch { id: string; name: string; criteria: SavedCriteria; alertsEnabled: boolean }

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong. Please try again.');
  return data;
}

// ---- watchlist (shared by every listing row on the page) ------------------------------------------
const WatchContext = createContext<{ saved: Set<string>; toggle: (id: string) => Promise<void>; ready: boolean }>({ saved: new Set(), toggle: async () => undefined, ready: false });

export function WatchlistProvider({ children }: { children: React.ReactNode }) {
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  useEffect(() => {
    fetch('/api/v1/lender/watchlist', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.success) setSaved(new Set((d.items || []).map((i: { listingId: string }) => String(i.listingId))));
        setReady(Boolean(d?.success));
      })
      .catch(() => setReady(false));
  }, []);
  const toggle = useCallback(async (id: string) => {
    const on = saved.has(id);
    if (on) await call(`/api/v1/lender/watchlist?listingId=${encodeURIComponent(id)}`, 'DELETE');
    else await call('/api/v1/lender/watchlist', 'POST', { listingId: id });
    setSaved((prev) => {
      const next = new Set(prev);
      if (on) next.delete(id); else next.add(id);
      return next;
    });
  }, [saved]);
  const value = useMemo(() => ({ saved, toggle, ready }), [saved, toggle, ready]);
  return <WatchContext.Provider value={value}>{children}</WatchContext.Provider>;
}

export function useWatchlist() {
  return useContext(WatchContext);
}

export function WatchToggle({ listingId, compact = false }: { listingId: string; compact?: boolean }) {
  const { tp } = useI18n();
  const { saved, toggle, ready } = useWatchlist();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ready) return null;
  const on = saved.has(String(listingId));
  const label = on ? tp('Remove from saved listings') : tp('Save listing for later');
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={busy}
        aria-pressed={on}
        aria-label={label}
        title={err || label}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try { await toggle(String(listingId)); } catch (e) { setErr(errorTextInUiLang(e)); } finally { setBusy(false); }
        }}
        className={`inline-flex items-center gap-1 rounded-lg p-1.5 text-xs font-semibold transition-colors ${on ? 'text-[var(--bkc-primary)]' : 'text-[var(--bkc-muted)] hover:text-[var(--bkc-ink)]'}`}
      >
        {on ? <BookmarkCheck className="w-4 h-4" aria-hidden="true" /> : <Bookmark className="w-4 h-4" aria-hidden="true" />}
        {!compact && <span>{on ? tp('Saved') : tp('Save')}</span>}
      </button>
      {err && <span role="alert" className="text-xs text-rose-700">{err}</span>}
    </span>
  );
}

// ---- saved searches ---------------------------------------------------------------------------------
export function SavedSearchesBar({ current, onApply }: { current: SavedCriteria; onApply: (c: SavedCriteria) => void }) {
  const { tp } = useI18n();
  const [items, setItems] = useState<SavedSearch[] | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch('/api/v1/lender/saved-searches', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setItems(d?.success ? d.searches : null))
      .catch(() => setItems(null));
  }, []);
  useEffect(() => { load(); }, [load]);

  const hasFilters = Object.keys(current).length > 0;
  if (items === null) return null;

  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      load();
    } catch (e) {
      setMsg({ ok: false, text: errorTextInUiLang(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" aria-label={tp('Saved searches')}>
      <div className="flex flex-wrap items-center gap-2">
        {items.map((s) => (
          <span key={s.id} className="inline-flex items-center rounded-full border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-xs">
            <button type="button" onClick={() => onApply(s.criteria)} className="px-3 py-1.5 font-semibold text-[var(--bkc-ink)] hover:text-[var(--bkc-primary)]">
              {s.name}
            </button>
            <button type="button" disabled={busy} aria-label={s.alertsEnabled ? tp('Turn off alerts for this search') : tp('Turn on alerts for this search')}
              title={s.alertsEnabled ? tp('Alerts on: we tell you about new matching listings') : tp('Alerts off')}
              onClick={() => void act(async () => {
                await call('/api/v1/lender/saved-searches', 'PATCH', { id: s.id, alertsEnabled: !s.alertsEnabled });
                return s.alertsEnabled ? tp('Alerts turned off for this search.') : tp('Alerts turned on. You still choose and confirm every loan yourself.');
              })}
              className="px-1.5 py-1.5 text-[var(--bkc-muted)] hover:text-[var(--bkc-primary)]">
              {s.alertsEnabled ? <BellRing className="w-3.5 h-3.5" aria-hidden="true" /> : <BellOff className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
            <button type="button" disabled={busy} aria-label={tp('Delete saved search')}
              onClick={() => void act(async () => {
                await call(`/api/v1/lender/saved-searches?id=${encodeURIComponent(s.id)}`, 'DELETE');
                return tp('Saved search deleted.');
              })}
              className="pl-1 pr-2.5 py-1.5 text-[var(--bkc-muted)] hover:text-rose-700">
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
        {hasFilters && !naming && (
          <button type="button" onClick={() => { setNaming(true); setName(''); setMsg(null); }}
            className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[var(--bkc-primary)]/60 px-3 py-1.5 text-xs font-semibold text-[var(--bkc-primary)]">
            <Save className="w-3.5 h-3.5" aria-hidden="true" />{tp('Save this search')}
          </button>
        )}
      </div>
      {naming && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await call('/api/v1/lender/saved-searches', 'POST', { name, criteria: current, alertsEnabled: true });
            setNaming(false);
            return tp('Search saved. We will tell you when a new listing matches; you still choose and confirm every loan yourself.');
          });
        }}>
          <label htmlFor="saved-search-name" className="sr-only">{tp('Name for this search')}</label>
          <input id="saved-search-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={tp('For example: Grade A, 12 months')}
            className="min-h-[36px] w-64 max-w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3 text-sm" />
          <button type="submit" disabled={busy} className="min-h-[36px] rounded-lg bg-[var(--bkc-primary)] px-3 text-sm font-semibold text-white disabled:opacity-50">{tp('Save')}</button>
          <button type="button" onClick={() => setNaming(false)} className="min-h-[36px] rounded-lg border border-[var(--bkc-rule)] px-3 text-sm">{tp('Cancel')}</button>
        </form>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700'}`}>{msg.text}</p>}
    </div>
  );
}
