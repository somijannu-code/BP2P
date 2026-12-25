// =============================================================================
// Phase 99: some database providers publish the public schema over the web. Supabase's Data API serves any table that its
// "anon" and "authenticated" roles may read, and gives those roles rights on new tables in projects set up that way.
// This platform never uses such an API: its own server is the only client. So these roles get nothing.
//   - before a copy: new objects stop getting rights, so no table is reachable even for a moment;
//   - after it: anything granted anyway is removed, then the result is measured, not assumed.
// Does nothing on a database that has none of these roles. Changes rights only, never data.
// =============================================================================

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };
const WEB_ROLES = ['anon', 'authenticated', 'service_role'];

export async function webRoles(db: Db): Promise<string[]> {
  return (await db.query(`SELECT rolname::text AS r FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY 1;`, [WEB_ROLES])).rows.map((x) => String(x.r));
}

/** Names come from the fixed list above. Returns the roles found. */
export async function closeWebAccess(db: Db): Promise<string[]> {
  const roles = await webRoles(db);
  if (!roles.length) return roles;
  const to = roles.join(', ');
  for (const kind of ['TABLES', 'SEQUENCES', 'FUNCTIONS']) {
    await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ${kind} FROM ${to};`);
    await db.query(`REVOKE ALL ON ALL ${kind} IN SCHEMA public FROM ${to};`);
  }
  await db.query(`REVOKE ALL ON SCHEMA public FROM ${to};`);
  return roles;
}

/** Tables, views and sequences in the public schema that a web role can still use in any way, including through PUBLIC. */
export async function openToWeb(db: Db): Promise<string[]> {
  const roles = await webRoles(db);
  if (!roles.length) return [];
  return (await db.query(
    `SELECT DISTINCT c.relname::text AS n
       FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace CROSS JOIN unnest($1::text[]) AS r(role)
      WHERE s.nspname = 'public' AND (
        (c.relkind IN ('r', 'p', 'v', 'm', 'f') AND (has_table_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') OR has_any_column_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE')))
        OR (c.relkind = 'S' AND has_sequence_privilege(r.role, c.oid, 'USAGE, SELECT, UPDATE')))
      ORDER BY 1;`, [roles]
  )).rows.map((x) => String(x.n));
}
