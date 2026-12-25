// =============================================================================
// Phase 72: refresh of the UN Security Council consolidated sanctions list.
// Downloads the official XML (UN_SANCTIONS_XML_URL, default the UN's published URL) with a timeout
// and size limit, parses individuals and entities (names + aliases) without an XML dependency, and
// replaces the UNSC_* entries in aml_sanctions_entries in one transaction. aml_screening_sources
// gets the list's generation date, SHA-256 and refresh time for UNSC_1267 / UNSC_1988 / UNSC_1718.
// Fail closed: on any download / parse / database error nothing is replaced and the previous list
// stays in force (screening already refuses to clear anyone once a source is > 24 h old).
// The Home Ministry (UAPA) list has no data file: two people load it by hand (home-ministry-list.ts).
// =============================================================================
import crypto from 'crypto';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { nameShape, sameNameSpelledDifferently, type NameShape } from './name-variants';

export const UN_SANCTIONS_DEFAULT_URL = 'https://scsanctions.un.org/resources/xml/en/consolidated.xml';
const MAX_BYTES = 40 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const MIN_ENTRIES = 100; // the real list has ~1,000; anything tiny is treated as malformed

export interface SanctionsEntry {
  sourceCode: 'UNSC_1267' | 'UNSC_1988' | 'UNSC_1718' | 'UNSC_OTHER';
  listType: string | null;
  referenceNumber: string;
  entityType: 'INDIVIDUAL' | 'ENTITY';
  primaryName: string;
  aliases: string[];
  normalizedNames: string[];
}

export interface ParsedUnList {
  dateGenerated: string | null;
  entries: SanctionsEntry[];
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (u, i) => fetch(u, i);
/** Tests only: replace the network call. */
export function setSanctionsFetcherForTesting(f: Fetcher | null) {
  fetcher = f || ((u, i) => fetch(u, i));
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trim();
}

function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block);
  const v = m ? decode(m[1]) : '';
  return v ? v : null;
}

/** Upper-case, accents removed, punctuation to spaces, single spaces. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Why a person's name can't be compared with the lists in full: other scripts, letters such as \u00f8, digits, symbols. Null when it can. */
export function unreadableName(name: string): string | null {
  if (!normalizeName(name)) return 'The name on record is not in English letters';
  const bare = name.toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (/[^\P{L}A-Za-z]|\p{M}/u.test(bare)) return 'Part of the name on record is not in English letters';
  // Digits, symbols and broken characters split or change a word, so it would quietly match nothing.
  return /[^A-Za-z\s.,'’‘`´–—-]/.test(bare.replace(/\p{Cf}/gu, '')) ? 'The name on record has a number, symbol or damaged character in it' : null;
}

/** Both the name as written and with its words sorted, so "KHAN MOHAMMED" meets "MOHAMMED KHAN". */
export function nameKeys(name: string): string[] {
  const n = normalizeName(name);
  if (!n) return [];
  const sorted = n.split(' ').sort().join(' ');
  return n === sorted ? [n] : [n, sorted];
}

function sourceFor(listType: string | null): SanctionsEntry['sourceCode'] {
  const t = (listType || '').toLowerCase();
  if (/al-?qa[ei]da|isil|da.?esh/.test(t)) return 'UNSC_1267';
  if (/taliban/.test(t)) return 'UNSC_1988';
  if (/dprk|korea/.test(t)) return 'UNSC_1718';
  return 'UNSC_OTHER';
}

export function parseUnConsolidatedXml(xml: string): ParsedUnList {
  if (!/<CONSOLIDATED_LIST[\s>]/.test(xml)) throw new Error('SANCTIONS_LIST_MALFORMED: not a UN consolidated list.');
  const dateGenerated = (/<CONSOLIDATED_LIST[^>]*\bdateGenerated="([^"]+)"/.exec(xml) || [])[1] || null;
  const entries: SanctionsEntry[] = [];
  const seen = new Set<string>();
  for (const [kind, entityType] of [['INDIVIDUAL', 'INDIVIDUAL'], ['ENTITY', 'ENTITY']] as const) {
    const re = new RegExp(`<${kind}>([\\s\\S]*?)</${kind}>`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml))) {
      const b = m[1];
      const ref = tag(b, 'REFERENCE_NUMBER') || tag(b, 'DATAID');
      const parts = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].map((t) => tag(b, t)).filter(Boolean) as string[];
      const primary = parts.join(' ').trim();
      if (!ref || !primary) continue;
      const listType = tag(b, 'UN_LIST_TYPE');
      const sourceCode = sourceFor(listType);
      const key = `${sourceCode}|${ref}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const aliases: string[] = [];
      const aliasRe = /<ALIAS_NAME>([\s\S]*?)<\/ALIAS_NAME>/g;
      let a: RegExpExecArray | null;
      while ((a = aliasRe.exec(b))) {
        const v = decode(a[1]);
        if (v && !aliases.includes(v)) aliases.push(v);
      }
      const keys = new Set<string>();
      for (const n of [primary, ...aliases]) for (const k of nameKeys(n)) keys.add(k);
      entries.push({
        sourceCode,
        listType,
        referenceNumber: ref.slice(0, 64),
        entityType,
        primaryName: primary.slice(0, 500),
        aliases: aliases.slice(0, 200),
        normalizedNames: [...keys],
      });
    }
  }
  return { dateGenerated, entries };
}

async function inTx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

export interface SanctionsRefreshResult {
  outcome: 'SUCCEEDED' | 'FAILED';
  listVersion?: string;
  checksum?: string;
  entriesLoaded?: number;
  bySource?: Record<string, number>;
  error?: string;
}

/** Download → parse → replace in one transaction. Never throws; returns FAILED and keeps the old list. */
export async function refreshUnSanctionsList(): Promise<SanctionsRefreshResult> {
  const url = (process.env.UN_SANCTIONS_XML_URL || UN_SANCTIONS_DEFAULT_URL).trim();
  if (!/^https:\/\//i.test(url)) return { outcome: 'FAILED', error: 'SANCTIONS_URL_INVALID: the list URL must use https.' };
  let xml: string;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetcher(url, { method: 'GET', signal: ctrl.signal, headers: { Accept: 'application/xml, text/xml' } });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return { outcome: 'FAILED', error: `SANCTIONS_DOWNLOAD_FAILED: HTTP ${res.status}.` };
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > MAX_BYTES) return { outcome: 'FAILED', error: 'SANCTIONS_LIST_TOO_LARGE' };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) return { outcome: 'FAILED', error: 'SANCTIONS_LIST_TOO_LARGE' };
    xml = buf.toString('utf8');
  } catch (e: any) {
    return { outcome: 'FAILED', error: `SANCTIONS_DOWNLOAD_FAILED: ${e?.name === 'AbortError' ? 'timed out' : 'could not reach the UN list'}.` };
  }

  let parsed: ParsedUnList;
  try {
    parsed = parseUnConsolidatedXml(xml);
  } catch (e: any) {
    return { outcome: 'FAILED', error: String(e?.message || 'SANCTIONS_LIST_MALFORMED') };
  }
  if (parsed.entries.length < MIN_ENTRIES) {
    return { outcome: 'FAILED', error: `SANCTIONS_LIST_MALFORMED: only ${parsed.entries.length} entries found.` };
  }

  const checksum = crypto.createHash('sha256').update(xml).digest('hex');
  const listVersion = `UN-${(parsed.dateGenerated || new Date().toISOString()).slice(0, 19)}`.slice(0, 50);
  const bySource: Record<string, number> = {};
  for (const e of parsed.entries) bySource[e.sourceCode] = (bySource[e.sourceCode] || 0) + 1;

  try {
    await inTx(async (tx) => {
      await tx.query(`DELETE FROM aml_sanctions_entries WHERE source_code LIKE 'UNSC_%';`);
      const BATCH = 300;
      for (let i = 0; i < parsed.entries.length; i += BATCH) {
        const chunk = parsed.entries.slice(i, i + BATCH);
        const params: unknown[] = [];
        const rows = chunk.map((e, j) => {
          const o = j * 8;
          params.push(e.sourceCode, e.listType, e.referenceNumber, e.entityType, e.primaryName, JSON.stringify(e.aliases), e.normalizedNames, listVersion);
          return `($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5}, $${o + 6}::jsonb, $${o + 7}::text[], $${o + 8})`;
        });
        await tx.query(
          `INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, aliases, normalized_names, list_version)
           VALUES ${rows.join(', ')};`,
          params
        );
      }
      await tx.query(
        `UPDATE aml_screening_sources
            SET last_refreshed_at = CURRENT_TIMESTAMP, refresh_status = 'ACTIVE', sha256_checksum = $1, version_tag = $2
          WHERE source_code IN ('UNSC_1267', 'UNSC_1988', 'UNSC_1718');`,
        [checksum, listVersion]
      );
    });
  } catch (e: any) {
    const missing = /aml_sanctions_entries/.test(String(e?.message || '')) && /does not exist/.test(String(e?.message || ''));
    return {
      outcome: 'FAILED',
      error: missing ? 'SANCTIONS_TABLE_MISSING: apply migration 058 first.' : 'SANCTIONS_SAVE_FAILED: the previous list is still in use.',
    };
  }
  return { outcome: 'SUCCEEDED', listVersion, checksum, entriesLoaded: parsed.entries.length, bySource };
}

export interface SanctionsHit { source_code: string; list_type: string | null; reference_number: string; primary_name: string; spelling: boolean; matched_as: string | null }

let people: { key: string; names: Array<{ row: SanctionsHit; name: string; shape: NameShape }> } | null = null;

/** Every listed person's names, ready to compare. Kept until the entries change. */
async function listedPeople(db: Pick<DatabaseClient, 'query'>) {
  const key = String((await db.query<any>(`SELECT md5(COALESCE(string_agg(id || ':' || source_code || ':' || reference_number || ':' || primary_name || ':' || aliases::text, '|' ORDER BY id), '')) AS k FROM aml_sanctions_entries WHERE entity_type = 'INDIVIDUAL';`)).rows[0].k);
  if (people?.key !== key) {
    const rows = (await db.query<any>(`SELECT source_code, list_type, reference_number, primary_name, aliases FROM aml_sanctions_entries WHERE entity_type = 'INDIVIDUAL' ORDER BY id;`)).rows;
    people = { key, names: rows.flatMap((r) => [r.primary_name, ...(Array.isArray(r.aliases) ? r.aliases : [])].flatMap((name: string) => {
      const shape = nameShape(name);
      return shape ? [{ name, shape, row: { source_code: r.source_code, list_type: r.list_type, reference_number: r.reference_number, primary_name: r.primary_name, spelling: true, matched_as: name === r.primary_name ? null : name } }] : [];
    })) };
  }
  return people.names;
}

/**
 * Entries on the loaded UN and Home Ministry lists that match this customer name: the same name or another listed name in any
 * word order, and (people only) the same name spelled differently. Up to 20, exact matches first.
 */
export async function findSanctionsMatches(fullName: string, db?: DatabaseClient): Promise<SanctionsHit[]> {
  const keys = nameKeys(fullName);
  if (!keys.length) return [];
  const client = db || (await PostgresConnectionManager.getClient());
  const exact = (await client.query<any>(
    `SELECT source_code, list_type, reference_number, primary_name FROM aml_sanctions_entries WHERE normalized_names && $1::text[] ORDER BY id LIMIT 20;`, [keys]
  )).rows.map((r) => ({ ...r, spelling: false, matched_as: null }) as SanctionsHit);
  const shape = nameShape(fullName);
  const seen = new Set(exact.map((r) => `${r.source_code}|${r.reference_number}`));
  const out = [...exact];
  if (shape) {
    for (const p of await listedPeople(client)) {
      if (out.length >= 20) break;
      const id = `${p.row.source_code}|${p.row.reference_number}`;
      if (seen.has(id) || !sameNameSpelledDifferently(shape, p.shape)) continue;
      seen.add(id);
      out.push(p.row);
    }
  }
  return out;
}
