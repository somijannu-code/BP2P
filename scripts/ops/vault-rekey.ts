// =============================================================================
// Owner-run, sandbox only: re-encrypt stored servicing evidence under the configured vault key.
//
//   Dry run (default, changes nothing):  npx tsx scripts/ops/vault-rekey.ts
//   Apply:                               npx tsx scripts/ops/vault-rekey.ts --apply
//
// Before running: put the NEW keys in .env.local (DOCUMENT_VAULT_MASTER_KEY,
// DOCUMENT_VAULT_TOKEN_SECRET). If a previous DOCUMENT_VAULT_MASTER_KEY or SERVICING_VAULT_KEY
// was ever set, also add it as OLD_DOCUMENT_VAULT_MASTER_KEY / OLD_SERVICING_VAULT_KEY.
// ENCRYPTION_MASTER_KEY and the old built-in development key are tried automatically.
//
// Refuses unless FINANCIAL_ENVIRONMENT=sandbox, all 11 LIVE_* flags are false, APP_ENV is not
// production and DATABASE_URL is not PROD_DATABASE_URL. Never prints keys or connection strings.
// Writes counts-only evidence to docs/implementation/security/vault-rekey-<time>.json.
// Steps and key generation: docs/operations/VAULT_KEYS.md
// =============================================================================
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { withStrictSslMode } from '../../src/db/strict-ssl-url';

const REPO = path.resolve(__dirname, '../..');
const LIVE_FLAGS = [
  'LIVE_ESCROW_ENABLED', 'LIVE_DISBURSEMENT_ENABLED', 'LIVE_COLLECTIONS_ENABLED', 'LIVE_ESIGN_ENABLED',
  'LIVE_FINERACT_POSTING_ENABLED', 'LIVE_AADHAAR_KYC_ENABLED', 'LIVE_PAN_VERIFICATION_ENABLED',
  'LIVE_BUREAU_PULL_ENABLED', 'LIVE_SANCTIONS_SCREENING_ENABLED', 'LIVE_CKYCR_ENABLED', 'LIVE_REGULATORY_REPORTING_ENABLED',
];

function stop(msg: string): never {
  console.error(`\nStopped: ${msg}. Nothing was changed.`);
  process.exit(1);
}

async function main() {
  const apply = process.argv.includes('--apply');
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  const env = process.env;

  // 1. Safety gates
  if ((env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase() !== 'sandbox') stop('FINANCIAL_ENVIRONMENT is not sandbox');
  const liveOn = LIVE_FLAGS.filter((f) => (env[f] || '').trim().toLowerCase() === 'true');
  if (liveOn.length) stop(`LIVE flags are on: ${liveOn.join(', ')}`);
  if ((env.APP_ENV || '').trim().toLowerCase() === 'production') stop('APP_ENV is production');
  const dbUrl = (env.DATABASE_URL || '').trim();
  if (!dbUrl) stop('DATABASE_URL is missing in .env.local');
  if (env.PROD_DATABASE_URL && env.PROD_DATABASE_URL.trim() === dbUrl) stop('DATABASE_URL equals PROD_DATABASE_URL');

  // Loaded after dotenv so the modules see the configured environment.
  const { secretProblem, servicingEvidenceSecretSource, LEGACY_BUILT_IN_SECRETS, keyFingerprint } = await import(
    '../../src/lib/security/vault-keys'
  );
  const { rekeyServicingEvidence } = await import('../../src/lib/security/vault-rekey');

  // 2. The new keys must be set and sound
  for (const name of ['DOCUMENT_VAULT_MASTER_KEY', 'DOCUMENT_VAULT_TOKEN_SECRET'] as const) {
    const p = secretProblem(name, env[name]);
    if (p) stop(`${name} is not set up correctly (${p}). See docs/operations/VAULT_KEYS.md`);
  }
  const target = servicingEvidenceSecretSource(env);
  if (!target) stop('no evidence key is configured');
  const targetRule = target.variable === 'ENCRYPTION_MASTER_KEY' ? 'ENCRYPTION_MASTER_KEY' : 'DOCUMENT_VAULT_MASTER_KEY';
  const tp = secretProblem(targetRule, target.value);
  if (tp) stop(`${target.variable} is not set up correctly (${tp})`);

  const candidates = [
    env.OLD_SERVICING_VAULT_KEY,
    env.OLD_DOCUMENT_VAULT_MASTER_KEY,
    env.SERVICING_VAULT_KEY,
    env.DOCUMENT_VAULT_MASTER_KEY,
    env.ENCRYPTION_MASTER_KEY,
    LEGACY_BUILT_IN_SECRETS.DOCUMENT_VAULT_MASTER_KEY,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);

  console.log(`[INFO] Mode: ${apply ? 'APPLY' : 'DRY RUN (nothing will change)'}`);
  console.log(`[INFO] Evidence will be protected by ${target.variable} (fingerprint ${keyFingerprint(target.value)})`);

  const client = new Client({ connectionString: withStrictSslMode(dbUrl), ssl: dbUrl.includes('sslmode=disable') ? undefined : { rejectUnauthorized: true } });
  await client.connect();
  const evidence: Record<string, unknown> = {
    startedAt: new Date().toISOString(),
    mode: apply ? 'APPLY' : 'DRY_RUN',
    evidenceKeyVariable: target.variable,
    gates: { financialEnvironment: 'sandbox', liveFlagsFalse: LIVE_FLAGS.length },
  };
  try {
    const db = { query: (sql: string, params?: unknown[]) => client.query(sql, params as any[]) } as any;
    const result = await rekeyServicingEvidence(db, { apply, targetSecret: target.value, candidateSecrets: candidates });
    const kycDocs = Number((await client.query(`SELECT COUNT(*)::int AS n FROM kyc_documents;`)).rows[0].n);
    evidence.servicingEvidence = result;
    evidence.kycDocumentRows = kycDocs;
    evidence.kycDocumentNote = 'kyc_documents holds metadata only (no stored file bytes), so nothing there needs re-encrypting.';
    console.log('[RESULT]', JSON.stringify(result));
    if (result.undecryptable > 0 || result.digestMismatch > 0) {
      console.log(
        '[WARN] Some evidence could not be opened with any known key or failed its digest check. It was left unchanged. ' +
          'If an older key was used, add it as OLD_DOCUMENT_VAULT_MASTER_KEY or OLD_SERVICING_VAULT_KEY and run again.'
      );
    }
    evidence.outcome =
      result.undecryptable + result.digestMismatch > 0 ? 'COMPLETED_WITH_UNOPENED_OBJECTS' : apply ? 'APPLIED' : 'DRY_RUN_OK';
  } finally {
    await client.end();
    evidence.finishedAt = new Date().toISOString();
    const dir = path.join(REPO, 'docs/implementation/security');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `vault-rekey-${String(evidence.startedAt).replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(evidence, null, 2) + '\n');
    console.log(`\nEvidence: ${path.relative(REPO, file)}`);
  }
}

main().catch((e) => {
  const msg = String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted-url>');
  console.error(`\nFailed: ${msg}`);
  process.exit(1);
});
