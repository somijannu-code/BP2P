// node-postgres (pg 8) treats sslmode=prefer, require and verify-ca as verify-full: the server
// certificate and host name are checked. pg 9 will switch those modes to libpq's weaker meaning
// (encrypt without checking the certificate). Saying verify-full explicitly keeps today's strict
// behaviour when pg is upgraded, and silences pg's "SECURITY WARNING" about the change.
//
// Use this only for connections made by node-postgres. Do not pass the result to pg_dump/psql:
// libpq's verify-full needs a root certificate file and would refuse Neon without one.
const WEAKER_MODES = new Set(['prefer', 'require', 'verify-ca']);

export function withStrictSslMode(url: string): string {
  if (!url) return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const mode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  if (!WEAKER_MODES.has(mode) || parsed.searchParams.has('uselibpqcompat')) return url;
  parsed.searchParams.set('sslmode', 'verify-full');
  return parsed.toString();
}
