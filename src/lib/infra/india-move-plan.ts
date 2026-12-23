// =============================================================================
// Phase 86: preconditions for copying the Neon sandbox database into a PostgreSQL database in India
// (scripts/ops/neon-move-to-india.ts). Neon offers no Indian region and a Neon project's region cannot be
// changed, so the target is another provider's PostgreSQL in an Indian region (for example Supabase Mumbai,
// AWS RDS Mumbai or Hyderabad, Azure Central India, Google Cloud SQL Mumbai or Oracle Cloud Mumbai).
// Pure: reads only the environment it is given; returns reasons and region names — never a URL, host name,
// user or password.
// =============================================================================

import { databaseRegion, type RegionVerdict } from './data-residency';
import { LIVE_FLAGS } from '../ops/staging-release-preflight';

export interface IndiaMovePlan {
  ok: boolean;
  refusals: string[];
  source: RegionVerdict;
  target: RegionVerdict;
}

function parse(raw: string): URL | null {
  try {
    const u = new URL(raw);
    return /^postgres(ql)?:$/.test(u.protocol) ? u : null;
  } catch {
    return null;
  }
}

const directHost = (u: URL) => u.hostname.toLowerCase().replace('-pooler.', '.');

export function planIndiaMove(env: Record<string, string | undefined>): IndiaMovePlan {
  const v = (k: string) => (env[k] || '').trim();
  const refusals: string[] = [];
  if (v('FINANCIAL_ENVIRONMENT').toLowerCase() !== 'sandbox') refusals.push('FINANCIAL_ENVIRONMENT is not sandbox');
  const live = LIVE_FLAGS.filter((f) => v(f).toLowerCase() === 'true');
  if (live.length > 0) refusals.push(`LIVE flags enabled: ${live.join(', ')}`);
  if (['production', 'prod'].includes(v('APP_ENV').toLowerCase())) refusals.push('APP_ENV is production');

  const rawSource = v('DATABASE_URL');
  const rawTarget = v('TARGET_DATABASE_URL');
  const source = databaseRegion(rawSource);
  const target = databaseRegion(rawTarget, v('TARGET_DATABASE_REGION'));
  const su = rawSource ? parse(rawSource) : null;
  const tu = rawTarget ? parse(rawTarget) : null;

  if (!rawSource) refusals.push('DATABASE_URL is missing');
  else if (!su || source.provider !== 'NEON') refusals.push('DATABASE_URL is not the Neon sandbox (this tool moves the Neon sandbox only)');

  if (!rawTarget) refusals.push("TARGET_DATABASE_URL is missing (the new Indian database's connection string)");
  else if (!tu) refusals.push('TARGET_DATABASE_URL is not a postgres:// connection string');
  else {
    if (target.provider === 'LOCAL') refusals.push('TARGET_DATABASE_URL is a local database: use a managed database in an Indian region');
    else if (target.inIndia === false) {
      refusals.push(`the target is not in India (${target.region}${target.basis === 'DECLARED' ? ', as declared' : ''}): create it in an Indian region`);
    } else if (target.inIndia !== true) {
      refusals.push("the target's region is not shown by its host name: confirm it in the provider console and set TARGET_DATABASE_REGION (for example centralindia or asia-south1)");
    }
    if (target.provider === 'SUPABASE' && tu.port === '6543') {
      refusals.push("TARGET_DATABASE_URL uses Supabase's transaction pooler (port 6543): use the session pooler (port 5432) or the direct connection");
    }
  }
  if (su && tu && directHost(su) === directHost(tu)) refusals.push('TARGET_DATABASE_URL is the same database as DATABASE_URL');
  const pu = v('PROD_DATABASE_URL') ? parse(v('PROD_DATABASE_URL')) : null;
  if (pu && ((su && directHost(pu) === directHost(su)) || (tu && directHost(pu) === directHost(tu)))) {
    refusals.push('DATABASE_URL or TARGET_DATABASE_URL is the production database');
  }
  return { ok: refusals.length === 0, refusals, source, target };
}
