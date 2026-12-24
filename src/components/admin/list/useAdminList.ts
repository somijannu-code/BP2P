'use client';

// Phase 95: state for a staff list. The page address holds the search, filters, sort and page, so a list can be
// reloaded, bookmarked, shared with a colleague, and returned to with the Back button.
//
// useSearchParams needs a Suspense boundary: wrap the page with <ListPage> (AdminList.tsx).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { PAGE_SIZES, type ListMeta } from '@/lib/admin/lists/meta';

export interface ListError { message: string; forbidden: boolean }
type Changes = Record<string, string | null>;

export interface AdminList<Row = any> {
  meta: ListMeta;
  rows: Row[];
  /** The whole answer, for notices and summary figures. Null until the first load. */
  data: any;
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  error: ListError | null;
  value: (key: string) => string;
  set: (changes: Changes, how?: 'push' | 'replace') => void;
  clear: () => void;
  /** Search, filters and dates in use (not sort or page). */
  active: Array<{ key: string; label: string; value: string }>;
  sort: string;
  dir: 'asc' | 'desc';
  sortBy: (key: string) => void;
  reload: () => void;
  /** For AdminCsvExportButton: the search, filters and order in use, so the file matches the screen. */
  exportProps: { query: string; disabled: boolean };
}

const EMPTY = { key: '', data: null as any, error: null as ListError | null };

export function useAdminList<Row = any>(meta: ListMeta, api: string, rowsKey: string, fixed?: Record<string, string>): AdminList<Row> {
  const url = useSearchParams();
  const [privateText, setPrivateText] = useState('');
  const [version, setVersion] = useState(0);
  const [state, setState] = useState(EMPTY);

  const keys = useMemo(
    () => ['search', ...meta.filters.map((f) => f.key), ...(meta.ids || []).map((f) => f.key), ...(meta.dateLabel ? ['from', 'to'] : [])],
    [meta]
  );
  const value = useCallback((key: string) => (key === 'search' && meta.privateSearch ? privateText : url.get(key) || ''), [url, meta, privateText]);

  const sort = meta.sorts.some((s) => s.key === url.get('sort')) ? String(url.get('sort')) : meta.defaultSort;
  const dirParam = url.get('dir');
  const dir: 'asc' | 'desc' = dirParam === 'asc' || dirParam === 'desc' ? dirParam : sort === meta.defaultSort ? meta.defaultDir : 'desc';
  const limit = (PAGE_SIZES as readonly number[]).includes(Number(url.get('limit'))) ? Number(url.get('limit')) : PAGE_SIZES[0];
  const page = Math.max(1, Number(url.get('page')) || 1);
  const fixedText = new URLSearchParams(fixed).toString();

  const query = useMemo(() => {
    const qs = new URLSearchParams(fixedText);
    for (const k of keys) {
      const v = value(k);
      if (v) qs.set(k, v);
    }
    qs.set('sort', sort);
    qs.set('dir', dir);
    return qs;
  }, [keys, value, sort, dir, fixedText]);
  const requestKey = `${api}?${query}&page=${page}&limit=${limit}#${version}`;

  useEffect(() => {
    let alive = true;
    staffGet(requestKey.split('#')[0])
      .then((data) => { if (alive) setState({ key: requestKey, data, error: null }); })
      .catch((e) => { if (alive) setState((s) => ({ key: requestKey, data: s.data, error: { message: e?.message || '', forbidden: e instanceof StaffApiError && e.forbidden } })); });
    return () => { alive = false; };
  }, [requestKey]);

  const write = useCallback((next: URLSearchParams, how: 'push' | 'replace') => {
    const target = `${window.location.pathname}${next.size ? `?${next}` : ''}`;
    // Next.js keeps useSearchParams in step with the History API, without a round trip for the page itself.
    if (how === 'push') window.history.pushState(null, '', target);
    else window.history.replaceState(null, '', target);
  }, []);

  const set = useCallback((changes: Changes, how: 'push' | 'replace' = 'push') => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(changes)) {
      if (k === 'search' && meta.privateSearch) setPrivateText(v || '');
      else if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in changes)) next.delete('page');
    write(next, how);
  }, [meta, write]);

  const clear = useCallback(() => {
    const next = new URLSearchParams(window.location.search);
    for (const k of [...keys, 'page', 'sort', 'dir']) next.delete(k);
    setPrivateText('');
    write(next, 'push');
  }, [keys, write]);

  const labelOf = (k: string) =>
    k === 'search' ? 'Search' : k === 'from' ? `${meta.dateLabel} from` : k === 'to' ? `${meta.dateLabel} to`
      : [...meta.filters, ...(meta.ids || [])].find((f) => f.key === k)?.label || k;
  const pages = state.data?.pagination;
  return {
    meta,
    rows: (state.data?.[rowsKey] as Row[]) || [],
    data: state.data,
    total: Number(pages?.total || 0),
    page: Number(pages?.page || page),
    totalPages: Number(pages?.totalPages || 1),
    limit,
    loading: state.key !== requestKey,
    error: state.key === requestKey ? state.error : null,
    value, set, clear,
    active: keys.map((k) => ({ key: k, label: labelOf(k), value: value(k) })).filter((x) => x.value),
    sort, dir,
    sortBy: (key) => set({ sort: key, dir: sort === key ? (dir === 'desc' ? 'asc' : 'desc') : 'desc' }),
    reload: () => setVersion((v) => v + 1),
    exportProps: { query: query.toString(), disabled: state.key !== requestKey || !Number(pages?.total) },
  };
}
