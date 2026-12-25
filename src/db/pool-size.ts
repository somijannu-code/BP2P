// =============================================================================
// Phase 99: how many database connections the app may hold open (DATABASE_POOL_MAX, 20 when unset).
// Supabase's session pooler gives each client a real connection and refuses new ones past its pool size, 15 by default.
// So there the app holds at most 12, which leaves room for the migration tool and the daily jobs.
// =============================================================================
const SUPABASE_POOLER_MAX = 12;

export function poolSize(databaseUrl: string, configured: string | undefined): number {
  const asked = Number(configured || 20);
  const max = Math.max(2, Math.min(100, Number.isFinite(asked) ? Math.floor(asked) : 20));
  let host = '';
  try { host = new URL(databaseUrl).hostname.toLowerCase(); } catch { /* not a URL: the connection itself will report it */ }
  return host.endsWith('.pooler.supabase.com') ? Math.min(max, SUPABASE_POOLER_MAX) : max;
}
