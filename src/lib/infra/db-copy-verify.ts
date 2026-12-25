// =============================================================================
// Phase 86: proves that a copied database matches its source, table by table and rupee by rupee.
// Used by scripts/ops/neon-move-to-india.ts after pg_restore. Compares:
//   - the list of tables in the public schema,
//   - the row count of every table,
//   - applied migrations and their checksums,
//   - the sum of every money column (columns named …_paise),
//   - every trigger, constraint and index,
//   - every sequence's current value (so new rows get the same ids they would have got).
// Returns counts and mismatch descriptions only — never row contents.
// =============================================================================

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export interface CopyVerification {
  ok: boolean;
  tables: number;
  rows: string;
  moneyColumns: number;
  sequences: number;
  migrations: number;
  /** Triggers, constraints and indexes: the append-only and two-person rules live in these. */
  rules: number;
  mismatches: string[];
}

// Names come from the catalog, not from users; quoting them properly means no table is ever skipped.
const q = (ident: string) => `"${ident.replace(/"/g, '""')}"`;

async function tables(db: Db): Promise<string[]> {
  return (await db.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;`
  )).rows.map((r) => String(r.table_name));
}

async function moneyColumns(db: Db): Promise<Array<{ table: string; column: string }>> {
  return (await db.query(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name LIKE '%\\_paise' ESCAPE '\\'
        AND data_type IN ('bigint', 'integer', 'numeric', 'smallint')
      ORDER BY table_name, column_name;`
  )).rows.map((r) => ({ table: String(r.table_name), column: String(r.column_name) }));
}

async function sequences(db: Db): Promise<Map<string, string>> {
  const rows = (await db.query(
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'S' AND n.nspname = 'public' ORDER BY c.relname;`
  )).rows.map((r) => String(r.name));
  const out = new Map<string, string>();
  for (const s of rows) {
    const r = (await db.query(`SELECT last_value::text AS v, is_called FROM public.${q(s)};`)).rows[0];
    out.set(s, `${r?.v ?? ''}/${r?.is_called ? 1 : 0}`);
  }
  return out;
}

/** By name, not by definition text, which can be written differently by different server versions. Not-null rules became named constraints only in PostgreSQL 18. */
async function rules(db: Db): Promise<string[]> {
  return (await db.query(`
    SELECT 'trigger ' || c.relname || '.' || t.tgname || ' ' || t.tgenabled::text AS r FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal
    UNION ALL SELECT 'constraint ' || c.relname || '.' || k.conname || ' ' || k.contype::text || ' ' || k.convalidated::text FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND k.contype <> 'n'
    UNION ALL SELECT 'index ' || i.relname || ' ' || x.indisvalid::text || ' ' || x.indisunique::text FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_namespace n ON n.oid = i.relnamespace WHERE n.nspname = 'public'
    ORDER BY 1;`)).rows.map((x) => String(x.r));
}

/** Row count of every table in the public schema (names and counts only). */
export async function tableRowCounts(db: Db): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  for (const t of await tables(db)) {
    const r = await db.query(`SELECT COUNT(*)::text AS n FROM public.${q(t)};`);
    out.set(t, BigInt(r.rows[0]?.n ?? '0'));
  }
  return out;
}

/** Tables whose row count differs between two count maps (used to detect writes during a copy). */
export function changedTables(before: Map<string, bigint>, after: Map<string, bigint>): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((t) => before.get(t) !== after.get(t)).sort();
}

export async function verifyDatabaseCopy(source: Db, target: Db): Promise<CopyVerification> {
  const mismatches: string[] = [];
  const [st, tt] = await Promise.all([tables(source), tables(target)]);
  const missing = st.filter((t) => !tt.includes(t));
  const extra = tt.filter((t) => !st.includes(t));
  if (missing.length) mismatches.push(`tables missing in target: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ` (+${missing.length - 10})` : ''}`);
  if (extra.length) mismatches.push(`extra tables in target: ${extra.slice(0, 10).join(', ')}`);

  const [sc, tc] = await Promise.all([tableRowCounts(source), tableRowCounts(target)]);
  let rows = 0n;
  for (const [t, na] of sc) {
    rows += na;
    const nb = tc.get(t);
    if (nb !== undefined && na !== nb) mismatches.push(`row count differs in ${t}: source ${na}, target ${nb}`);
  }

  const [sm, tm] = await Promise.all([
    source.query(`SELECT version, checksum FROM schema_migrations ORDER BY version;`).then((r) => r.rows, () => [] as any[]),
    target.query(`SELECT version, checksum FROM schema_migrations ORDER BY version;`).then((r) => r.rows, () => [] as any[]),
  ]);
  const migKey = (rs: any[]) => rs.map((r) => `${r.version}:${r.checksum}`).join('|');
  if (migKey(sm) !== migKey(tm)) mismatches.push(`applied migrations differ: source ${sm.length}, target ${tm.length}`);

  const cols = (await moneyColumns(source)).filter((c) => tt.includes(c.table));
  for (const c of cols) {
    const sql = `SELECT COALESCE(SUM(${q(c.column)}), 0)::text AS s FROM public.${q(c.table)};`;
    const [a, b] = await Promise.all([source.query(sql), target.query(sql)]);
    if (String(a.rows[0]?.s) !== String(b.rows[0]?.s)) mismatches.push(`money total differs in ${c.table}.${c.column}`);
  }

  const [ss, ts] = await Promise.all([sequences(source), sequences(target)]);
  for (const [name, v] of ss) {
    if (ts.get(name) !== v) mismatches.push(`sequence ${name} differs (source ${v}, target ${ts.get(name) ?? 'missing'})`);
  }

  const [sr, tr] = await Promise.all([rules(source), rules(target)]);
  const [inS, inT] = [new Set(sr), new Set(tr)];
  const lost = [...sr.filter((r) => !inT.has(r)), ...tr.filter((r) => !inS.has(r)).map((r) => `extra ${r}`)];
  if (lost.length) mismatches.push(`${lost.length} trigger(s), constraint(s) or index(es) differ: ${lost.slice(0, 5).join(', ')}`);

  return {
    ok: mismatches.length === 0,
    tables: st.length,
    rows: rows.toString(),
    moneyColumns: cols.length,
    sequences: ss.size,
    migrations: sm.length,
    rules: sr.length,
    mismatches,
  };
}
