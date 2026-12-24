// Phase 95: one engine behind every staff list — search, filters, dates, sorting, paging, totals and CSV.
//
// The screen sends only keys defined in meta.ts; each API route maps those keys to SQL it wrote itself. Values are
// always bound parameters. Every list has a stable order (a unique tie-breaker), so no row is skipped or shown twice
// between pages. The CSV comes from the same query and the same masked rows as the screen, and each export is recorded.
// Files are served only at /api/v1/admin/exports/[kind], which passes the request to the list's own route.

import { NextRequest, NextResponse } from 'next/server';
import type { DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { SecurityCrypto } from '@/lib/security/crypto';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { EXPORT_ROW_CAP, ID_NUMBER_HINT, looksLikeIdNumber, MAX_SEARCH_LENGTH, PAGE_SIZES, type ListMeta } from './meta';
import { toCsv } from './csv';

/** A request value the list does not accept; answered with 400 and this text. */
export class ListInputError extends Error {}

/** Adds a bound parameter and returns its placeholder ($1, $2, …). */
export type Bind = (value: unknown) => string;
export interface ListContext { bind: Bind; viewerUserId: number; today: string }

export interface ListSpec<Row = any> {
  meta: ListMeta;
  select: string;
  /** Everything after FROM, joins included. */
  from: string;
  /** Conditions that always apply. */
  where?: string;
  /** Text expressions the search box looks in (contains, any case). */
  search: string[];
  /** Replaces the default search, e.g. for a keyed exact match. */
  searchSql?: (text: string, ctx: ListContext) => string;
  /** One entry per filter in meta: SQL compared with the value, or a function that writes the condition. */
  filters: Record<string, string | ((value: string, ctx: ListContext) => string)>;
  ids?: Record<string, string | ((value: string, ctx: ListContext) => string)>;
  /** Further conditions the route reads from the request itself. */
  extra?: (ctx: ListContext) => string[];
  /** Filters this list reads outside its meta, for the export's audit row. */
  extraFilters?: Record<string, string>;
  /** The date the "from / to" boxes use. `date` for DATE columns, `timestamp` for timestamps (compared on the Indian calendar day). */
  date?: { sql: string; type: 'date' | 'timestamp' };
  /** One entry per sort key in meta. */
  sorts: Record<string, string | ((ctx: ListContext) => string)>;
  /** Order inside equal values, e.g. newest first within "needs work". */
  thenBy?: string;
  /** Unique expression that settles ties. */
  tie: string;
  /** Turns raw rows into what the screen shows (masked). Also used for the CSV. */
  map?: (rows: any[], opts: { db: DatabaseClient; forExport: boolean }) => Promise<Row[]> | Row[];
  /** Columns of the export. Lists without them cannot be exported. */
  csv?: Array<[heading: string, value: (row: Row) => unknown]>;
}

/** The one address that serves CSV files. */
export const EXPORT_PATH = '/api/v1/admin/exports/';

export interface ListQuery {
  search: string; filters: Record<string, string>; ids: Record<string, string>; from: string; to: string;
  sort: string; dir: 'asc' | 'desc'; page: number; limit: number;
}

export function realDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function wholeNumber(raw: string | null, fallback: number, max: number): number {
  const n = raw && /^\d{1,9}$/.test(raw.trim()) ? Number(raw) : fallback;
  return Math.min(max, Math.max(1, n));
}

/** Reads and checks the request. Unknown filter values, sort keys and dates are refused, never passed on. */
export function parseListQuery(meta: ListMeta, sp: URLSearchParams): ListQuery {
  const get = (k: string) => (sp.get(k) || '').trim();
  const search = get('search').replace(/\s+/g, ' ');
  if (search.length > MAX_SEARCH_LENGTH) throw new ListInputError(`Search text can be at most ${MAX_SEARCH_LENGTH} characters.`);
  if (search && !meta.privateSearch && looksLikeIdNumber(search)) throw new ListInputError(ID_NUMBER_HINT);
  const filters: Record<string, string> = {};
  for (const f of meta.filters) {
    const v = get(f.key);
    if (!v) continue;
    if (!f.options.some((o) => o.value === v)) throw new ListInputError(`"${f.label}" cannot be filtered by that value. Clear the filters and choose from the list.`);
    filters[f.key] = v;
  }
  const ids: Record<string, string> = {};
  for (const f of meta.ids || []) {
    const v = get(f.key);
    if (!v) continue;
    if (!/^\d{1,18}$/.test(v)) throw new ListInputError(`${f.label} must be a number.`);
    ids[f.key] = v;
  }
  const from = meta.dateLabel ? get('from') : '';
  const to = meta.dateLabel ? get('to') : '';
  if ((from && !realDate(from)) || (to && !realDate(to))) throw new ListInputError('Enter real dates for "from" and "to".');
  if (from && to && from > to) throw new ListInputError('The "from" date must be on or before the "to" date.');
  const sort = get('sort') || meta.defaultSort;
  if (!meta.sorts.some((x) => x.key === sort)) throw new ListInputError('This list cannot be sorted that way. Clear the filters and try again.');
  const dir = get('dir') || (sort === meta.defaultSort ? meta.defaultDir : 'desc');
  if (dir !== 'asc' && dir !== 'desc') throw new ListInputError('This list cannot be sorted that way. Clear the filters and try again.');
  return { search, filters, ids, from, to, sort, dir, page: wholeNumber(sp.get('page'), 1, 1_000_000), limit: wholeNumber(sp.get('limit'), PAGE_SIZES[0], 100) };
}

const likeText = (t: string) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function buildWhere(spec: ListSpec, q: ListQuery, ctx: ListContext): string {
  const { bind } = ctx;
  const all: string[] = [spec.where || 'TRUE'];
  if (q.search) {
    if (spec.searchSql) all.push(spec.searchSql(q.search, ctx));
    else {
      const p = bind(likeText(q.search));
      all.push(`(${spec.search.map((x) => `COALESCE((${x})::text, '') ILIKE ${p}::text`).join(' OR ')})`);
    }
  }
  const add = (rule: string | ((v: string, c: ListContext) => string), v: string, cast: string) =>
    all.push(typeof rule === 'function' ? `(${rule(v, ctx)})` : `${rule} = ${bind(v)}::${cast}`);
  for (const [k, v] of Object.entries(q.filters)) add(spec.filters[k], v, 'text');
  for (const [k, v] of Object.entries(q.ids)) add((spec.ids || {})[k], v, 'bigint');
  if (spec.extra) all.push(...spec.extra(ctx));
  if (spec.date && (q.from || q.to)) {
    const { sql, type } = spec.date;
    // Timestamps: from midnight in India on the first day to midnight in India after the last.
    const day = (v: string, plus = 0) => (type === 'date' ? `(${bind(v)}::date + ${plus})` : `((${bind(v)}::date + ${plus})::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    if (q.from) all.push(`${sql} >= ${day(q.from)}`);
    if (q.to) all.push(`${sql} < ${day(q.to, 1)}`);
  }
  return all.join(' AND ');
}

export interface ListPage<Row> { rows: Row[]; total: number; page: number; limit: number }

async function runList<Row>(db: DatabaseClient, spec: ListSpec<Row>, q: ListQuery, viewerUserId: number, exporting: boolean): Promise<ListPage<Row>> {
  const params: unknown[] = [];
  const ctx: ListContext = { bind: (v) => { params.push(v); return `$${params.length}`; }, viewerUserId, today: istBusinessDate() };
  const where = buildWhere(spec, q, ctx);
  const whereParams = params.length;
  const total = Number((await db.query<any>(`SELECT COUNT(*)::int AS total FROM ${spec.from} WHERE ${where};`, params.slice(0, whereParams))).rows[0]?.total || 0);
  const sort = spec.sorts[q.sort];
  const dir = q.dir === 'asc' ? 'ASC' : 'DESC';
  const by = typeof sort === 'function' ? sort(ctx) : sort;
  const limit = exporting ? EXPORT_ROW_CAP : q.limit;
  // A page past the end (rows were removed, or an old link) shows the last page instead of an empty one.
  const page = exporting ? 1 : Math.min(q.page, Math.max(1, Math.ceil(total / limit)));
  const raw = total === 0 ? [] : (await db.query<any>(
    `SELECT ${spec.select} FROM ${spec.from} WHERE ${where}
      ORDER BY ${by} ${dir} NULLS LAST,${spec.thenBy ? ` ${spec.thenBy},` : ''} ${spec.tie} DESC
      LIMIT ${ctx.bind(limit)}::int OFFSET ${ctx.bind((page - 1) * limit)}::int;`,
    params
  )).rows;
  const rows = spec.map ? await spec.map(raw, { db, forExport: exporting }) : (raw as Row[]);
  return { rows, total, page, limit };
}

/** What the audit record keeps about a search: enough to tell two searches apart and to check a suspicion, never the text. */
export function searchTrace(text: string): { length: number; fingerprint: string } {
  return { length: text.length, fingerprint: SecurityCrypto.generateBlindIndex(`STAFF-SEARCH:${text}`).slice(0, 16) };
}

const bigIntSafe = (data: unknown) => JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));

/**
 * Answers a list request: JSON for the screen, or the filtered rows as a file when the request came in at the export
 * address. Call it after the route's own permission check, so an export needs exactly what the list needs.
 */
export async function listResponse<Row>(p: {
  req: NextRequest;
  auth: AuthContext;
  db: DatabaseClient;
  spec: ListSpec<Row>;
  json: (list: ListPage<Row>) => Record<string, unknown> | Promise<Record<string, unknown>>;
}): Promise<NextResponse> {
  const sp = p.req.nextUrl.searchParams;
  const noStore = { 'Cache-Control': 'no-store' };
  let q: ListQuery;
  try {
    q = parseListQuery(p.spec.meta, sp);
  } catch (e) {
    if (e instanceof ListInputError) return NextResponse.json({ success: false, code: 'INVALID_FILTER', error: e.message }, { status: 400, headers: noStore });
    throw e;
  }
  const viewer = Number(p.auth.authUserId || p.auth.userId) || 0;
  if (!p.req.nextUrl.pathname.startsWith(EXPORT_PATH)) {
    const list = await runList(p.db, p.spec, q, viewer, false);
    return NextResponse.json(bigIntSafe({
      success: true,
      pagination: { page: list.page, limit: list.limit, total: list.total, totalPages: Math.max(1, Math.ceil(list.total / list.limit)) },
      ...(await p.json(list)),
    }), { headers: noStore });
  }

  const columns = p.spec.csv;
  if (!columns) return NextResponse.json({ success: false, code: 'NOT_EXPORTABLE', error: 'This list cannot be exported.' }, { status: 400, headers: noStore });
  const list = await runList(p.db, p.spec, q, viewer, true);
  const truncated = list.total > list.rows.length;
  await recordAdminAuditEvent({
    auth: p.auth,
    actionType: 'ADMIN_CSV_EXPORT_DOWNLOADED',
    targetEntityType: 'EXPORT_REGISTER',
    targetEntityId: p.spec.meta.key,
    ipAddress: p.req.headers.get('x-real-ip') || undefined,
    userAgent: p.req.headers.get('user-agent') || undefined,
    details: {
      rowCount: list.rows.length, matchingRows: list.total, cutShort: truncated,
      filters: { ...q.filters, ...q.ids, ...p.spec.extraFilters, ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), sort: `${q.sort} ${q.dir}` },
      search: q.search ? searchTrace(q.search) : null,
    },
    client: p.db,
  });
  let body = toCsv(columns.map(([h]) => h), list.rows.map((r) => columns.map(([, value]) => value(r))));
  if (truncated) body += toCsv([`Only the first ${list.rows.length} of ${list.total} matching rows are in this file. Narrow the filters to export the rest.`], []);
  return new NextResponse(`\uFEFF${body}`, {
    headers: {
      ...noStore,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bankscart-${p.spec.meta.key}-${istBusinessDate()}.csv"`,
      'X-Content-Type-Options': 'nosniff',
      'X-Export-Rows': String(list.rows.length),
      'X-Export-Total': String(list.total),
    },
  });
}

/** Masked the same way on every staff screen: the last four digits only. */
export const maskMobile = (m?: string | null) => (m && m.length >= 4 ? `XXXXXX${m.slice(-4)}` : null);
