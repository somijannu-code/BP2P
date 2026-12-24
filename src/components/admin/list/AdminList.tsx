'use client';

// Phase 95: the shared look of every staff list — search box, filters, sortable table, page controls, CSV export and
// the loading, empty and "nothing matches" states. Pair it with useAdminList.
//
//   const list = useAdminList(LISTS.borrowers, '/api/v1/admin/borrowers', 'borrowers');
//   <ListToolbar list={list}><AdminCsvExportButton kind="borrowers" {...list.exportProps} /></ListToolbar> <ListTable list={list} columns={…} /> <ListPager list={list} />

import React, { Suspense, useEffect, useId, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react';
import { AdminErrorState, AdminLoadingSkeleton, adminLabel } from '@/components/admin/AdminComponents';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SelectField } from '@/components/ui/SelectField';
import { formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { ID_NUMBER_HINT, looksLikeIdNumber, MAX_SEARCH_LENGTH, PAGE_SIZES } from '@/lib/admin/lists/meta';
import type { AdminList } from './useAdminList';

const count = (n: number) => n.toLocaleString('en-IN');
const control = 'min-h-[38px] w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3 py-1.5 text-sm text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:border-[var(--bkc-primary)] focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]/25';

/** Wraps a page that uses useAdminList (reading the page address needs a Suspense boundary). */
export function ListPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<AdminLoadingSkeleton />}>{children}</Suspense>;
}

function SearchBox({ list }: { list: AdminList }) {
  const id = useId();
  const current = list.value('search');
  const [text, setText] = useState(current);
  const [sent, setSent] = useState(current);
  const [seen, setSeen] = useState(current);
  // The address changed, and not because of what was typed here (Back button, "Clear"): show what it says now.
  if (current !== seen) {
    setSeen(current);
    if (current !== sent) {
      setSent(current);
      setText(current);
    }
  }
  const blocked = !list.meta.privateSearch && looksLikeIdNumber(text.trim());
  const send = (raw: string) => {
    const v = raw.trim();
    if (v === sent || (!list.meta.privateSearch && looksLikeIdNumber(v))) return;
    setSent(v);
    list.set({ search: v || null }, 'replace');
  };
  const sendLater = React.useRef(send);
  useEffect(() => { sendLater.current = send; });
  useEffect(() => {
    const t = window.setTimeout(() => sendLater.current(text), 350);
    return () => window.clearTimeout(t);
  }, [text]);
  return (
    <form role="search" className="min-w-0 flex-1 basis-64" onSubmit={(e) => { e.preventDefault(); send(text); }}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--bkc-muted)]">{list.meta.searchLabel}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bkc-muted)]" aria-hidden="true" />
        <input
          id={id} type="search" value={text} maxLength={MAX_SEARCH_LENGTH} autoComplete="off" spellCheck={false}
          onChange={(e) => setText(e.target.value)} placeholder={list.meta.searchHint}
          aria-describedby={blocked ? `${id}-hint` : undefined} className={`${control} pl-9`}
        />
      </div>
      {blocked && <p id={`${id}-hint`} role="alert" className="mt-1 text-xs text-amber-800 dark:text-amber-300">{ID_NUMBER_HINT}</p>}
    </form>
  );
}

function chipText(list: AdminList, key: string, value: string): string {
  if (key === 'from' || key === 'to') return formatIndiaDate(value);
  const f = list.meta.filters.find((x) => x.key === key);
  if (!f) return value;
  const o = f.options.find((x) => x.value === value);
  return o?.label || adminLabel(value);
}

/** Children sit at the right of the result count: the export button and any quick filter. */
export function ListToolbar({ list, children }: { list: AdminList; children?: React.ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { meta } = list;
  const extra = list.active.filter((a) => a.key !== 'search').length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox list={list} />
        <Button size="md" variant="outline" className="md:hidden" aria-expanded={open} aria-controls={`${id}-filters`} onClick={() => setOpen((v) => !v)} leftIcon={<SlidersHorizontal className="h-4 w-4" aria-hidden="true" />}>
          Filters{extra ? ` (${extra})` : ''}
        </Button>
        <div id={`${id}-filters`} className={`${open ? 'grid' : 'hidden'} w-full grid-cols-1 gap-3 sm:grid-cols-2 md:flex md:w-auto md:flex-wrap md:items-end`}>
          {meta.filters.map((f) => (
            <div key={f.key} className="min-w-0 md:w-44">
              <label htmlFor={`${id}-${f.key}`} className="mb-1 block text-xs font-medium text-[var(--bkc-muted)]">{f.label}</label>
              <SelectField id={`${id}-${f.key}`} size="sm" aria-label={f.label} value={list.value(f.key)} onValueChange={(v) => list.set({ [f.key]: v || null })}
                className="min-h-[38px] text-sm"
                options={[{ value: '', label: f.blank || 'All' }, ...f.options.map((o) => ({ value: o.value, label: o.label || adminLabel(o.value) }))]} />
            </div>
          ))}
          {meta.dateLabel && (['from', 'to'] as const).map((k) => (
            <div key={k} className="min-w-0 md:w-40">
              <label htmlFor={`${id}-${k}`} className="mb-1 block text-xs font-medium text-[var(--bkc-muted)]">{meta.dateLabel} {k}</label>
              <input id={`${id}-${k}`} type="date" className={control} value={list.value(k)} onChange={(e) => list.set({ [k]: e.target.value || null })} />
            </div>
          ))}
          {meta.sorts.length > 1 && (
            <div className="min-w-0 md:hidden">
              <label htmlFor={`${id}-sort`} className="mb-1 block text-xs font-medium text-[var(--bkc-muted)]">Sort by</label>
              <SelectField id={`${id}-sort`} size="sm" aria-label="Sort by" value={list.sort} onValueChange={(v) => list.set({ sort: v, dir: null })} className="min-h-[38px] text-sm"
                options={meta.sorts.map((s) => ({ value: s.key, label: s.label }))} />
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-[var(--bkc-body)]">
          <span role="status">{list.data ? `${count(list.total)} ${list.total === 1 ? meta.noun.replace(/ies$/, 'y').replace(/s$/, '') : meta.noun}` : 'Loading…'}</span>
          {list.active.map((a) => (
            <button key={a.key} type="button" onClick={() => list.set({ [a.key]: null })} aria-label={`Remove filter ${a.label}: ${chipText(list, a.key, a.value)}`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] px-2.5 py-1 text-xs text-[var(--bkc-ink)] hover:border-[var(--bkc-rule-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">
              <span className="truncate">{a.label}: {chipText(list, a.key, a.value)}</span><X className="h-3 w-3 shrink-0" aria-hidden="true" />
            </button>
          ))}
          {list.active.length > 0 && <button type="button" onClick={list.clear} className="text-xs font-semibold text-[var(--bkc-primary)] underline-offset-2 hover:underline">Clear all</button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  );
}

export interface ListColumn<Row> {
  key: string;
  header: string;
  /** Sort key from the list definition; makes the heading a button. */
  sort?: string;
  align?: 'right';
  /** A button column: stays at the right edge on wide screens, so the action is never scrolled out of sight. */
  action?: boolean;
  className?: string;
  cell: (row: Row) => React.ReactNode;
}

function Heading<Row>({ list, c, first }: { list: AdminList; c: ListColumn<Row>; first: boolean }) {
  const on = c.sort && list.sort === c.sort;
  const Icon = !on ? ArrowUpDown : list.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={on ? (list.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={`whitespace-nowrap px-3 py-2.5 font-medium first:pl-4 last:pr-4 ${c.align === 'right' ? 'text-right' : ''} ${first ? 'sticky left-0 z-10 bg-[var(--bkc-surface-alt)]' : ''} ${c.action ? 'lg:sticky lg:right-0 lg:z-10 lg:bg-[var(--bkc-surface-alt)]' : ''}`}>
      {c.sort ? (
        <button type="button" onClick={() => list.sortBy(c.sort as string)} className="inline-flex items-center gap-1 rounded hover:text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">
          {c.header}<Icon className={`h-3 w-3 ${on ? 'text-[var(--bkc-primary)]' : 'opacity-60'}`} aria-hidden="true" />
        </button>
      ) : c.header}
    </th>
  );
}

/** Loading, error, empty and "nothing matches" for any list body. Renders children only when there are rows. */
export function ListStates({ list, empty, children }: { list: AdminList; empty: { title: string; description: string }; children: React.ReactNode }) {
  if (list.error && !list.loading) {
    return (
      <div className="space-y-3">
        <AdminErrorState title={list.error.forbidden ? 'You can’t open this list' : 'Couldn’t load the list'} message={list.error.message} forbidden={list.error.forbidden} onRetry={list.reload} />
        {!list.error.forbidden && list.active.length > 0 && <Button size="sm" variant="outline" onClick={list.clear}>Clear the filters</Button>}
      </div>
    );
  }
  if (!list.data) return <div className="h-64 rounded-2xl bkc-skeleton" role="status" aria-label="Loading" />;
  if (list.rows.length === 0 && !list.loading) {
    return list.active.length > 0
      ? <EmptyState title="Nothing matches" description="Check the spelling, or remove a filter." action={{ label: 'Clear the filters', onClick: list.clear }} />
      : <EmptyState title={empty.title} description={empty.description} />;
  }
  return <div aria-busy={list.loading} className={list.loading ? 'opacity-60 transition-opacity' : undefined}>{children}</div>;
}

export function ListTable<Row>({ list, columns, rowKey, empty, expanded, caption }: {
  list: AdminList<Row>;
  columns: Array<ListColumn<Row>>;
  rowKey: (row: Row) => string;
  empty: { title: string; description: string };
  /** Extra full-width row under a record, e.g. an open form. */
  expanded?: (row: Row) => React.ReactNode;
  caption?: string;
}) {
  return (
    <ListStates list={list} empty={empty}>
      {/* relative: keeps the sticky first column and anything positioned inside a cell within the scroll area. */}
      <div className="relative overflow-x-auto rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] [container-type:inline-size]" tabIndex={0} role="region" aria-label={caption || list.meta.noun}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] text-xs text-[var(--bkc-muted)]">
            <tr>{columns.map((c, i) => <Heading key={c.key} list={list} c={c} first={i === 0} />)}</tr>
          </thead>
          <tbody className="divide-y divide-[var(--bkc-rule)]">
            {list.rows.map((row) => {
              const more = expanded?.(row);
              return (
                <React.Fragment key={rowKey(row)}>
                  <tr className="align-top">
                    {columns.map((c, i) => (
                      <td key={c.key} className={`px-3 py-3 first:pl-4 last:pr-4 ${c.align === 'right' ? 'text-right' : ''} ${i === 0 ? 'sticky left-0 z-10 min-w-[9.5rem] max-w-[11rem] border-r border-[var(--bkc-rule)] bg-[var(--bkc-surface)] sm:min-w-[13rem] sm:max-w-[20rem] xl:border-r-0' : ''} ${c.action ? 'lg:sticky lg:right-0 lg:z-10 lg:bg-[var(--bkc-surface)] lg:shadow-[-8px_0_8px_-8px_rgba(10,34,57,0.18)]' : ''} ${c.className || ''}`}>{c.cell(row)}</td>
                    ))}
                  </tr>
                  {/* An open panel is as wide as the visible area, not the whole table, and stays put when the table is scrolled. */}
                  {more && <tr><td colSpan={columns.length} className="bg-[var(--bkc-surface-alt)] py-4"><div className="sticky left-0 w-[100cqw] px-4">{more}</div></td></tr>}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </ListStates>
  );
}

export function ListPager({ list }: { list: AdminList }) {
  const id = useId();
  if (!list.data || list.total === 0) return null;
  const first = (list.page - 1) * list.limit + 1;
  const last = Math.min(list.total, first + list.rows.length - 1);
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--bkc-body)]">
      <p>{count(first)} to {count(last)} of {count(list.total)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-size`} className="text-xs text-[var(--bkc-muted)]">Rows per page</label>
        <SelectField id={`${id}-size`} size="sm" aria-label="Rows per page" value={String(list.limit)} onValueChange={(v) => list.set({ limit: v === String(PAGE_SIZES[0]) ? null : v })} className="w-20"
          options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))} />
        <Button size="sm" variant="outline" disabled={list.page <= 1 || list.loading} onClick={() => list.set({ page: list.page > 2 ? String(list.page - 1) : null })} leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}>Previous</Button>
        <span className="whitespace-nowrap">Page {count(list.page)} of {count(list.totalPages)}</span>
        <Button size="sm" variant="outline" disabled={list.page >= list.totalPages || list.loading} onClick={() => list.set({ page: String(list.page + 1) })} rightIcon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}>Next</Button>
      </div>
    </nav>
  );
}

/** Small tabs for a screen that holds two lists; the choice is kept in the page address as ?view=. */
export function ListTabs({ tabs, current, label }: { tabs: Array<{ key: string; label: string }>; current: string; label: string }) {
  const go = (key: string) => window.history.pushState(null, '', `${window.location.pathname}${key === tabs[0].key ? '' : `?view=${key}`}`);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <button key={t.key} type="button" aria-pressed={current === t.key} onClick={() => go(t.key)}
          className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] ${current === t.key ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary)] text-white' : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)]'}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
