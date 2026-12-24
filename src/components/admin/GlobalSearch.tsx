'use client';

// Phase 95: search box in the staff header. Opens with the button, Ctrl K (⌘K on a Mac) or "/".
// The input is a combobox over grouped results: arrows move, Enter opens, Escape closes.

import React, { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Search, X } from 'lucide-react';
import { staffPost } from './useStaffRole';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import type { SearchGroup } from '@/lib/admin/global-search';

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
/** Long enough to ask the server: three characters, or a record number. */
const askable = (t: string) => t.length >= 3 || /^#?\d+$/.test(t);

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const shortcut = (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target));
      if (!shortcut || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) opener.current?.focus();
  };
  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)} aria-label="Search" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /"
        className="inline-flex items-center gap-2 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] p-2 text-sm text-[var(--bkc-muted)] hover:border-[var(--bkc-rule-strong)] hover:text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] md:w-56 md:px-3 md:py-1.5 lg:w-72">
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden flex-1 truncate text-left md:inline">Search</span>
        <kbd className="hidden rounded border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-1.5 font-sans text-[11px] md:inline">Ctrl K</kbd>
      </button>
      {open && <SearchDialog onClose={close} />}
    </>
  );
}

function SearchDialog({ onClose }: { onClose: (refocus: boolean) => void }) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<{ q: string; groups: SearchGroup[]; error: string | null } | null>(null);
  const [at, setAt] = useState(0);
  const q = text.trim();

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (!askable(q)) return;
    let alive = true;
    const t = window.setTimeout(() => {
      staffPost('/api/v1/admin/search', { q })
        .then((j) => { if (alive) { setAnswer({ q, groups: j.groups || [], error: null }); setAt(0); } })
        .catch((e) => { if (alive) setAnswer({ q, groups: [], error: friendlyErrorMessage(e) }); });
    }, 350);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q]);

  const current = askable(q) && answer?.q === q ? answer : null;
  const groups = current?.groups || [];
  const hits = groups.flatMap((g) => g.hits);
  const waiting = askable(q) && !current;
  const optionId = (i: number) => `${id}-option-${i}`;
  const go = (href: string) => {
    onClose(false);
    router.push(href);
  };
  const move = (i: number) => {
    setAt(i);
    document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(true); }
    else if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); move((at + 1) % hits.length); }
    else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); move((at - 1 + hits.length) % hits.length); }
    else if (e.key === 'Enter' && hits[at]) { e.preventDefault(); go(hits[at].href); }
  };
  // Tab stays inside the dialog.
  const onTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('input, button, a[href]')];
    const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus(); }
  };

  const status = !q ? 'Search by name, email, customer number, PAN, mobile, loan request, listing, agreement or complaint number.'
    : !askable(q) ? 'Type at least 3 characters, or a record number.'
    : waiting ? 'Searching…'
    : current?.error ? current.error
    : hits.length === 0 ? 'Nothing found. Check the spelling, or try another detail.'
    : `${hits.length} ${hits.length === 1 ? 'result' : 'results'}`;
  // Position of each group's first result in the whole list, for the arrow keys.
  const startOf = (key: string) => groups.slice(0, groups.findIndex((g) => g.key === key)).reduce((sum, g) => sum + g.hits.length, 0);
  return (
    <div role="dialog" aria-modal="true" aria-label="Search" className="fixed inset-0 z-[60] flex items-start justify-center p-3 pt-[8vh]" onKeyDown={onTab}>
      <div className="absolute inset-0 bg-[#08111b]/60" aria-hidden="true" onClick={() => onClose(true)} />
      <div className="relative flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[var(--bkc-shadow-lg)]">
        <div className="flex items-center gap-2 border-b border-[var(--bkc-rule)] px-4 focus-within:shadow-[inset_0_-2px_0_var(--bkc-primary)]">
          <Search className="h-4 w-4 shrink-0 text-[var(--bkc-muted)]" aria-hidden="true" />
          <input ref={input} type="text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} maxLength={100} autoComplete="off" spellCheck={false}
            role="combobox" aria-label="Search customers and records" aria-autocomplete="list" aria-expanded={hits.length > 0} aria-controls={`${id}-list`}
            aria-activedescendant={hits.length ? optionId(at) : undefined} aria-describedby={`${id}-status`} placeholder="Name, email, PAN, mobile or a record number"
            className="min-w-0 flex-1 border-0 bg-transparent py-3.5 text-base text-[var(--bkc-ink)] !shadow-none !outline-none placeholder:text-[var(--bkc-muted)]" />
          <button type="button" onClick={() => onClose(true)} aria-label="Close search" className="rounded-lg p-1.5 text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <p id={`${id}-status`} role="status" className={`px-4 py-2 text-xs ${current?.error ? 'text-rose-700 dark:text-rose-300' : 'text-[var(--bkc-muted)]'}`}>{status}</p>
        <div id={`${id}-list`} role="listbox" aria-label="Results" className="overflow-y-auto pb-2">
          {groups.map((g) => (
            <div key={g.key} role="group" aria-labelledby={`${id}-${g.key}`} className="px-2 pb-2">
              <div id={`${id}-${g.key}`} className="px-2 py-1 text-xs font-semibold text-[var(--bkc-muted)]">{g.label}</div>
              {g.hits.map((h, k) => {
                const i = startOf(g.key) + k;
                return (
                  <div key={h.id} id={optionId(i)} role="option" aria-selected={i === at} onMouseMove={() => i !== at && setAt(i)} onClick={() => go(h.href)}
                    className={`cursor-pointer rounded-xl px-3 py-2 ${i === at ? 'bg-[var(--bkc-primary-soft)]' : ''}`}>
                    <div className="truncate text-sm font-semibold text-[var(--bkc-ink)]">{h.title}</div>
                    <div className="truncate text-xs text-[var(--bkc-body)]">{h.detail}</div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {groups.some((g) => g.allHref) && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--bkc-rule)] px-4 py-2 text-xs">
            {groups.filter((g) => g.allHref).map((g) => <Link key={g.key} href={g.allHref as string} onClick={() => onClose(false)} className="font-semibold text-[var(--bkc-primary)] hover:underline">See all {g.label.toLowerCase()}</Link>)}
          </p>
        )}
      </div>
    </div>
  );
}
