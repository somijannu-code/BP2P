// =============================================================================
// Phase 97: the Home Ministry (UAPA) list: individuals in the Fourth Schedule and organisations in the First Schedule.
// The Ministry publishes names on web pages, with other names after "@". There is no data file, so nothing is fetched here:
// - a person copies the names from the website and types the two totals it shows; a mismatch is refused, so a missed page
//   can't go unnoticed;
// - a different person approves; only then are the entries used for checks replaced, in one transaction;
// - each day someone compares the website again and types the totals. Checks refuse a list not looked at in 24 hours.
// No name is built into the code, and nothing here clears or blocks a customer.
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { nameKeys, normalizeName, unreadableName } from './un-sanctions-refresh';

export const NEEDS_084 = 'SCHEMA_MISSING: This needs a database update (migration 084).';
export const HOME_MINISTRY_PAGES = {
  individuals: 'https://www.mha.gov.in/individuals-terrorists-fourth-schedule-unlawful-activities-prevention-act',
  organisations: 'https://www.mha.gov.in/en/divisionofmha/counter-terrorism-and-counter-radicalization-division',
};
/** Far below the published totals: only catches a paste that is plainly not the list. */
export const MIN_INDIVIDUALS = 40;
export const MIN_ORGANISATIONS = 30;
const MAX_CHARS = 200_000;
const DAY_MS = 86_400_000;

type Db = Pick<DatabaseClient, 'query'>;
export interface ListedName { kind: 'INDIVIDUAL' | 'ENTITY'; name: string; aliases: string[] }

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export async function homeMinistrySchemaReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.home_ministry_list_loads') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

/** Page furniture that comes along when a web page is copied. */
const FURNITURE = /^(view|download|title:?|type\/size:?|type|size|sort by|order|latest|oldest|items per page|\d+ per page|previous( page)?|next( page)?|first page|last page|page|current page|sr\.? ?no\.?|s\.? ?no\.?|sl\.? ?no\.?|name|click here|…|\.{3}|\d+\.?|[\d.]+ ?[km]b)$/i;

const RELATION = /[\s,]+(?:[SDWCR]\/[Oo]\.?|son of|daughter of|wife of|resident of|r\/o)\s.*$/i;
const TAIL = /[\s,]+(?:and |including )?(?:all )?(?:its|their) (?:manifestations|formations|front organi[sz]ations|affiliates).*$|[\s,]+all (?:its )?(?:manifestations|formations).*$/i;
/** Symbols and characters that are not part of an organisation's name in English: usually broken text. */
const ORG_ODD = /[^A-Za-z\u00C0-\u024F0-9 .,'’‘"“”()\[\]/@&:;–—-]/;

/** Takes off what a copied table row or list page leaves around a name. */
function tidy(line: string): string {
  let s = line;
  for (let before = ''; before !== s;) {
    before = s;
    s = s.replace(/^title\s*:\s*/i, '').replace(/^\(?\d{1,3}\s*[.):\]–—-]+\s*/, '').replace(/^\d{1,3}\s+(?=\D)/, '').replace(/^\(?[a-z]\)\s*/i, '')
      .replace(/\s*(?:type\s*\/\s*size\s*:?|\b[\d.]+\s*[km]b\b|\bview\b|\bdownload\b|\bclick here\b)\s*$/i, '').replace(/[\s.;,|]+$/, '').trim();
  }
  return s;
}

/** One name per line, other names after "@". Returns the names and any lines a person has to correct. */
export function parseNames(text: string, kind: ListedName['kind']): { names: ListedName[]; unreadable: string[]; repeated: string[] } {
  const names: ListedName[] = [];
  const unreadable: string[] = [];
  const repeated: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
    if (!line || FURNITURE.test(line)) continue;
    const bare = tidy(line);
    if (!bare || FURNITURE.test(bare)) continue;
    // A leading digit means a serial number written some other way: the name would never match with it attached.
    if (/^\W*\d/.test(bare) || (kind === 'INDIVIDUAL' ? unreadableName(bare.replace(/[@/&:"“”;()\[\]]/g, ' ')) : ORG_ODD.test(bare))) { unreadable.push(line.slice(0, 120)); continue; }
    const parts = bare.split(/\s*(?:@|(?<!\b[SDWCR])\/|\balias\b|\ba\.?k\.?a\.?(?=\s))\s*/i).map((p) => p.replace(/^[\s.;,]+|[\s.;,]+$/g, '')).filter((p) => normalizeName(p).length >= 2);
    if (!parts.length) { unreadable.push(line.slice(0, 120)); continue; }
    const name = parts[0].slice(0, 500);
    // "Name (note)" is also compared without the note.
    const extra = parts.filter((p) => /\(/.test(p)).map((p) => p.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim()).filter((p) => normalizeName(p).length >= 2);
    // "Name S/o Father" and "Name, all its manifestations" are also compared as just the name.
    for (const p of parts) {
      const short = p.replace(/\([^)]*\)?/g, ' ').replace(RELATION, '').replace(TAIL, '').replace(/[\s,;.]+$/, '').replace(/\s+/g, ' ').trim();
      if (short !== p && normalizeName(short).length >= 2) extra.push(short);
    }
    const entry: ListedName = { kind, name, aliases: [...new Set([...parts.slice(1), ...extra])].filter((a) => a !== name).slice(0, 60) };
    // The whole line identifies an entry: two people can share a first name.
    const key = entryKey(entry);
    if (seen.has(key)) { repeated.push(name); continue; }
    seen.add(key);
    names.push(entry);
  }
  return { names, unreadable, repeated };
}

const entryKey = (e: ListedName): string => `${e.kind}:${[e.name, ...e.aliases].map(normalizeName).join('@')}`;
/** The same names in any order are the same list. */
export const listChecksum = (entries: ListedName[]) => sha(entries.map(entryKey).sort().join('\n'));

const count = (v: unknown): number | null => (/^\d{1,4}$/.test(String(v ?? '').trim()) ? Number(v) : null);
const first = (xs: string[]) => xs.slice(0, 5).map((x) => `"${x}"`).join(', ') + (xs.length > 5 ? ` and ${xs.length - 5} more` : '');

export function readSubmission(b: any): { entries: ListedName[]; individuals: number; organisations: number } {
  const one = (text: unknown, total: unknown, kind: ListedName['kind'], what: string, min: number) => {
    if (typeof text !== 'string' || !text.trim()) throw new Error(`VALIDATION_ERROR: Paste the ${what}.`);
    if (text.length > MAX_CHARS) throw new Error(`VALIDATION_ERROR: The ${what} text is too long.`);
    const n = count(total);
    if (n === null) throw new Error(`VALIDATION_ERROR: Type how many ${what} the website shows.`);
    const r = parseNames(text, kind);
    if (r.unreadable.length) throw new Error(`VALIDATION_ERROR: Use the English names. These ${what} lines can't be compared: ${first(r.unreadable)}.`);
    if (r.names.length !== n) {
      throw new Error(`VALIDATION_ERROR: The website shows ${n} ${what} but the text has ${r.names.length}. Check for a missed page or an extra line.${r.repeated.length ? ` Repeated: ${first(r.repeated)}.` : ''}`);
    }
    if (n < min) throw new Error(`VALIDATION_ERROR: Only ${n} ${what}. The published list is much longer, so part of it is missing.`);
    return r.names;
  };
  const people = one(b?.individuals, b?.individualsTotal, 'INDIVIDUAL', 'individuals', MIN_INDIVIDUALS);
  const groups = one(b?.organisations, b?.organisationsTotal, 'ENTITY', 'organisations', MIN_ORGANISATIONS);
  return { entries: [...people, ...groups], individuals: people.length, organisations: groups.length };
}

const lock = (tx: Db) => tx.query(`SELECT pg_advisory_xact_lock(970084);`);
const waiting = async (tx: Db, id: unknown) => {
  if (!/^\d{1,18}$/.test(String(id ?? ''))) throw new Error('VALIDATION_ERROR: Choose a list.');
  const r = (await tx.query<any>(`SELECT * FROM home_ministry_list_loads WHERE id = $1 FOR UPDATE;`, [id])).rows[0];
  if (!r) throw new Error('RECORD_NOT_FOUND: No such list.');
  if (r.status !== 'WAITING') throw new Error('RECORD_CHANGED: Someone else has already acted on this. Refresh the page.');
  return r;
};
const current = async (db: Db) => (await db.query<any>(`SELECT * FROM home_ministry_list_loads WHERE status = 'APPROVED' ORDER BY id DESC LIMIT 1;`)).rows[0] || null;

export async function submitList(tx: Db, userId: number, body: unknown): Promise<{ id: string; individuals: number; organisations: number }> {
  const s = readSubmission(body);
  await lock(tx);
  if ((await tx.query(`SELECT 1 FROM home_ministry_list_loads WHERE status = 'WAITING';`)).rows.length) throw new Error('NOT_ALLOWED_NOW: A list is already waiting for approval.');
  const checksum = listChecksum(s.entries);
  if (String((await current(tx))?.checksum || '').trim() === checksum) throw new Error('NOT_ALLOWED_NOW: This is the same list that is already loaded. Confirm that nothing has changed instead.');
  const id = (await tx.query<any>(
    `INSERT INTO home_ministry_list_loads (entries, individuals, organisations, checksum, submitted_by_user_id) VALUES ($1::jsonb, $2, $3, $4, $5) RETURNING id;`,
    [JSON.stringify(s.entries), s.individuals, s.organisations, checksum, userId]
  )).rows[0].id;
  return { id: String(id), individuals: s.individuals, organisations: s.organisations };
}

export async function withdrawList(tx: Db, userId: number, id: unknown): Promise<void> {
  await lock(tx);
  const r = await waiting(tx, id);
  if (Number(r.submitted_by_user_id) !== userId) throw new Error('NOT_ALLOWED_NOW: Only the person who sent it can withdraw it. You can reject it instead.');
  await tx.query(`UPDATE home_ministry_list_loads SET status = 'WITHDRAWN' WHERE id = $1;`, [r.id]);
}

export async function decideList(tx: Db, userId: number, p: { id: unknown; approve: boolean; checksum: unknown; reason: string }, now = new Date()): Promise<{ loaded: number }> {
  await lock(tx);
  const r = await waiting(tx, p.id);
  if (Number(r.submitted_by_user_id) === userId) throw new Error('SELF_APPROVAL_BLOCKED: A different person must decide.');
  if (String(p.checksum || '') !== String(r.checksum).trim()) throw new Error('RECORD_CHANGED: Refresh the page and read the list again.');
  const at = new Date(r.submitted_at);
  if (p.approve && now.getTime() - at.getTime() > DAY_MS) throw new Error('NOT_ALLOWED_NOW: This was copied more than a day ago. Reject it and ask for a fresh copy.');
  await tx.query(`UPDATE home_ministry_list_loads SET status = $2, decided_by_user_id = $3, decision_reason = $4, decided_at = $5 WHERE id = $1;`, [r.id, p.approve ? 'APPROVED' : 'REJECTED', userId, p.reason, now.toISOString()]);
  if (!p.approve) return { loaded: 0 };

  const entries = r.entries as ListedName[];
  if (listChecksum(entries) !== String(r.checksum).trim()) throw new Error('RECORD_CHANGED: The saved list does not match what was sent. Reject it and send it again.');
  const version = `MHA-${at.toISOString().slice(0, 19)}`;
  await tx.query(`DELETE FROM aml_sanctions_entries WHERE source_code = 'MHA_UAPA';`);
  for (let i = 0; i < entries.length; i += 200) {
    const params: unknown[] = [];
    const rows = entries.slice(i, i + 200).map((e, j) => {
      const o = j * 6;
      // The reference follows the name, not its place in the list, so a review stays valid when others are added.
      params.push(e.kind === 'INDIVIDUAL' ? 'Fourth Schedule (individual)' : 'First Schedule (organisation)', `UAPA-${sha(entryKey(e)).slice(0, 16)}`, e.kind, e.name, JSON.stringify(e.aliases), [...new Set([e.name, ...e.aliases].flatMap(nameKeys))]);
      return `('MHA_UAPA', $${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5}::jsonb, $${o + 6}::text[], $${entries.slice(i, i + 200).length * 6 + 1})`;
    });
    await tx.query(`INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, aliases, normalized_names, list_version) VALUES ${rows.join(', ')};`, [...params, version]);
  }
  // Dated when it was copied, not when it was approved.
  const done = await tx.query(`UPDATE aml_screening_sources SET last_refreshed_at = $1, refresh_status = 'ACTIVE', sha256_checksum = $2, version_tag = $3 WHERE source_code = 'MHA_UAPA' RETURNING source_code;`, [at.toISOString(), String(r.checksum).trim(), version]);
  if (!done.rows.length) throw new Error('RECORD_NOT_FOUND: The Home Ministry list is missing from the list register.');
  return { loaded: entries.length };
}

/** "I compared the website today and nothing has changed": the totals typed must be the ones loaded. */
export async function confirmUnchanged(tx: Db, userId: number, body: any): Promise<void> {
  await lock(tx);
  const c = await current(tx);
  const source = (await tx.query<any>(`SELECT sha256_checksum FROM aml_screening_sources WHERE source_code = 'MHA_UAPA' FOR UPDATE;`)).rows[0];
  if (!c || String(source?.sha256_checksum || '').trim() !== String(c.checksum).trim()) throw new Error('NOT_ALLOWED_NOW: Load the list first.');
  // Whoever sent a changed list knows the old one is out of date, even if the totals happen to be the same.
  if ((await tx.query(`SELECT 1 FROM home_ministry_list_loads WHERE status = 'WAITING';`)).rows.length) throw new Error('NOT_ALLOWED_NOW: A new list is waiting for approval, so the loaded one can\'t be confirmed. Approve, reject or withdraw it first.');
  if (body?.compared !== true) throw new Error('VALIDATION_ERROR: Tick the box to say you compared the website.');
  const [i, o] = [count(body.individualsTotal), count(body.organisationsTotal)];
  if (i === null || o === null) throw new Error('VALIDATION_ERROR: Type both totals from the website.');
  if (i !== Number(c.individuals) || o !== Number(c.organisations)) throw new Error('VALIDATION_ERROR: These totals differ from the loaded list, so it has changed. Load the new list.');
  await tx.query(`INSERT INTO home_ministry_list_confirmations (load_id, individuals, organisations, confirmed_by_user_id) VALUES ($1, $2, $3, $4);`, [c.id, i, o, userId]);
  await tx.query(`UPDATE aml_screening_sources SET last_refreshed_at = CURRENT_TIMESTAMP, refresh_status = 'ACTIVE' WHERE source_code = 'MHA_UAPA';`);
}

export async function homeMinistryState(db: Db, userId: number) {
  if (!(await homeMinistrySchemaReady(db))) return { schemaReady: false as const };
  const [cur, w, conf] = await Promise.all([
    current(db),
    db.query<any>(`SELECT * FROM home_ministry_list_loads WHERE status = 'WAITING' LIMIT 1;`),
    db.query<any>(`SELECT confirmed_at FROM home_ministry_list_confirmations ORDER BY id DESC LIMIT 1;`),
  ]);
  const label = (e: ListedName) => [e.name, ...e.aliases].join(' @ ');
  const now = new Map(((cur?.entries || []) as ListedName[]).map((e) => [entryKey(e), label(e)]));
  const row = w.rows[0];
  const sent = new Map(((row?.entries || []) as ListedName[]).map((e) => [entryKey(e), label(e)]));
  return {
    schemaReady: true as const, pages: HOME_MINISTRY_PAGES,
    loaded: cur ? { individuals: Number(cur.individuals), organisations: Number(cur.organisations), copiedAt: new Date(cur.submitted_at).toISOString() } : null,
    lastConfirmedAt: conf.rows[0] ? new Date(conf.rows[0].confirmed_at).toISOString() : null,
    waiting: row ? {
      id: String(row.id), checksum: String(row.checksum).trim(), individuals: Number(row.individuals), organisations: Number(row.organisations), submittedAt: new Date(row.submitted_at).toISOString(),
      byMe: Number(row.submitted_by_user_id) === userId, names: (row.entries as ListedName[]).map((e) => ({ kind: e.kind, text: label(e) })),
      added: [...sent].filter(([k]) => !now.has(k)).map(([, v]) => v), removed: [...now].filter(([k]) => !sent.has(k)).map(([, v]) => v), firstLoad: !cur,
    } : null,
  };
}
