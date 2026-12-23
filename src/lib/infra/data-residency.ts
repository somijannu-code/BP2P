// =============================================================================
// Phase 86: where the platform's data lives.
// RBI (NBFC – Peer to Peer Lending Platform) Directions, 2025, para 22(10): an NBFC-P2P must store and
// process all data relating to its activities and participants on hardware located within India.
// This module reads host names (and an operator's declared region). It never returns a URL, user,
// password or any part of a secret.
// =============================================================================

/** Cloud regions located in India: AWS (Mumbai, Hyderabad), Azure, Google Cloud (Mumbai, Delhi), Oracle Cloud. */
export const INDIA_REGIONS = [
  'ap-south-1', 'ap-south-2',
  'centralindia', 'southindia', 'westindia', 'jioindiawest', 'jioindiacentral',
  'asia-south1', 'asia-south2',
  'ap-mumbai-1', 'ap-hyderabad-1',
] as const;

export type DatabaseProvider = 'NEON' | 'AWS_RDS' | 'SUPABASE' | 'OCI' | 'AZURE' | 'LOCAL' | 'UNKNOWN';

export interface RegionVerdict {
  provider: DatabaseProvider;
  region: string | null;
  /** true: in India; false: outside India; null: cannot tell (local, or the host name does not show it). */
  inIndia: boolean | null;
  /** HOST_NAME: read from the host name. DECLARED: the operator's statement, used only when the host name shows no region. */
  basis: 'HOST_NAME' | 'DECLARED' | null;
}

/** Normalises a region code (accepts provider prefixes such as aws-ap-south-1). */
export function normaliseRegion(code: string | null | undefined): string {
  return String(code || '').trim().toLowerCase().replace(/^(aws|azure|gcp)-/, '');
}

export function isIndianRegion(code: string | null | undefined): boolean {
  return (INDIA_REGIONS as readonly string[]).includes(normaliseRegion(code));
}

function hostOf(url: string | undefined | null): string | null {
  const raw = String(url || '').trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function fromHost(host: string): { provider: DatabaseProvider; region: string | null } {
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.local')) return { provider: 'LOCAL', region: null };
  let m = /\.([a-z0-9-]+)\.(aws|azure)\.neon\.tech$/.exec(host); // ep-x.c-2.us-east-2.aws.neon.tech
  if (m) return { provider: 'NEON', region: m[1] };
  m = /\.([a-z]{2}(?:-gov)?-[a-z]+-\d)\.rds\.amazonaws\.com$/.exec(host); // db.abc.ap-south-1.rds.amazonaws.com
  if (m) return { provider: 'AWS_RDS', region: m[1] };
  m = /^aws-\d+-([a-z]{2}-[a-z]+-\d)\.pooler\.supabase\.com$/.exec(host); // aws-0-ap-south-1.pooler.supabase.com
  if (m) return { provider: 'SUPABASE', region: m[1] };
  if (/\.supabase\.co$/.test(host)) return { provider: 'SUPABASE', region: null }; // db.<ref>.supabase.co
  m = /(?:^|\.)([a-z]{2}-[a-z]+-\d)\.(?:[a-z0-9-]+\.)*oraclecloud\.com$/.exec(host); // ….ap-mumbai-1.….oraclecloud.com
  if (m) return { provider: 'OCI', region: m[1] };
  if (/\.postgres\.database\.azure\.com$/.test(host)) return { provider: 'AZURE', region: null };
  return { provider: 'UNKNOWN', region: null };
}

/**
 * Region of a PostgreSQL connection string. The host name decides when it shows a region (Neon, AWS RDS,
 * the Supabase pooler, Oracle Cloud). Otherwise an operator-declared region (DATABASE_REGION, e.g.
 * centralindia for Azure) is used and marked DECLARED. A declared code that is not an Indian region counts
 * as outside India, so a typo fails closed.
 */
export function databaseRegion(url: string | undefined | null, declaredRegion?: string | null): RegionVerdict {
  const host = hostOf(url);
  if (!host) return { provider: 'LOCAL', region: null, inIndia: null, basis: null };
  const seen = fromHost(host);
  if (seen.provider === 'LOCAL') return { provider: 'LOCAL', region: null, inIndia: null, basis: null };
  if (seen.region) return { provider: seen.provider, region: seen.region, inIndia: isIndianRegion(seen.region), basis: 'HOST_NAME' };
  const declared = normaliseRegion(declaredRegion);
  if (declared) return { provider: seen.provider, region: declared, inIndia: isIndianRegion(declared), basis: 'DECLARED' };
  return { provider: seen.provider, region: null, inIndia: null, basis: null };
}

export interface DataResidencyReport {
  database: RegionVerdict;
  /** Upstash and most Redis hosts do not show their region in the host name: confirm it in the provider console. */
  redis: { configured: boolean; regionVisible: false };
  databaseInIndia: boolean | null;
}

export function dataResidencyReport(env: Record<string, string | undefined> = process.env): DataResidencyReport {
  const database = databaseRegion(env.DATABASE_URL, env.DATABASE_REGION);
  return {
    database,
    redis: { configured: Boolean((env.REDIS_URL || '').trim()), regionVisible: false },
    databaseInIndia: database.inIndia,
  };
}

/**
 * Owner-run sandbox scripts accept the Neon sandbox or — after the Phase 86 move — a database in an Indian
 * region. `neon` tells the caller whether Neon-only checks (the neondb database name) apply.
 */
export function sandboxDatabaseCheck(env: Record<string, string | undefined>): { ok: boolean; neon: boolean; reason?: string } {
  const r = databaseRegion((env.DATABASE_URL || '').trim(), env.DATABASE_REGION);
  if (r.provider === 'NEON') return { ok: true, neon: true };
  if (r.inIndia === true) return { ok: true, neon: false };
  return { ok: false, neon: false, reason: 'DATABASE_URL is neither the Neon sandbox nor a database in an Indian region' };
}
