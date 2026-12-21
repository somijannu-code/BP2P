// =============================================================================
// Phase 78: secrets fail closed, vault re-key, .env.example parity, RBAC error status.
// =============================================================================
import * as fs from 'fs';
import * as path from 'path';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import {
  LEGACY_BUILT_IN_SECRETS,
  PUBLISHED_EXAMPLE_SECRETS,
  SecretNotConfiguredError,
  requireSecret,
  secretProblem,
  secretReadiness,
  keyFingerprint,
} from '../../src/lib/security/vault-keys';
import { rekeyServicingEvidence } from '../../src/lib/security/vault-rekey';
import { DocumentVaultService } from '../../src/lib/security/document-vault';
import {
  buildEvidenceAad,
  deriveServicingEvidenceKey,
  servicingEvidenceKeyVersion,
} from '../../src/lib/servicing/evidence-storage';
import { RBACGuard } from '../../src/lib/auth/rbac';

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

export async function runPhase78SecurityTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log(' Phase 78: secrets fail closed, vault re-key, .env.example, RBAC status');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${name}`);
    } else {
      errors.push(`78S ${name}: ${JSON.stringify(detail ?? '').slice(0, 200)}`);
      console.log(`  ✗ ${name}`);
    }
  };

  const good = crypto.randomBytes(48).toString('base64');
  const goodHex = crypto.randomBytes(32).toString('hex');
  const prod = { NODE_ENV: 'production', APP_ENV: 'staging' } as unknown as NodeJS.ProcessEnv;

  // ---- Fail closed --------------------------------------------------------------------------
  let thrown: unknown = null;
  try {
    requireSecret('DOCUMENT_VAULT_MASTER_KEY', prod);
  } catch (e) {
    thrown = e;
  }
  check(
    '78S.1 outside tests a missing DOCUMENT_VAULT_MASTER_KEY throws a plain error naming the setting',
    thrown instanceof SecretNotConfiguredError && /DOCUMENT_VAULT_MASTER_KEY/.test((thrown as Error).message) && /VAULT_KEYS\.md/.test((thrown as Error).message),
    String(thrown)
  );
  const refusedLegacy = (Object.keys(LEGACY_BUILT_IN_SECRETS) as Array<keyof typeof LEGACY_BUILT_IN_SECRETS>).every((k) => {
    try {
      requireSecret(k, { ...prod, [k]: LEGACY_BUILT_IN_SECRETS[k] });
      return false;
    } catch {
      return true;
    }
  });
  check('78S.2 the old built-in development values are refused for every managed secret', refusedLegacy);
  check(
    '78S.3 published example values, placeholders and short values are refused; errors never echo the value',
    PUBLISHED_EXAMPLE_SECRETS.every((v) => secretProblem('DOCUMENT_VAULT_MASTER_KEY', v) !== null) &&
      secretProblem('DOCUMENT_VAULT_TOKEN_SECRET', 'REPLACE_WITH_A_LONG_RANDOM_SECRET_VALUE_1234') !== null &&
      secretProblem('DOCUMENT_VAULT_MASTER_KEY', 'short') !== null &&
      secretProblem('ENCRYPTION_MASTER_KEY', good) !== null &&
      (() => {
        try {
          requireSecret('DOCUMENT_VAULT_MASTER_KEY', { ...prod, DOCUMENT_VAULT_MASTER_KEY: 'tooShortSecretXYZ' });
          return false;
        } catch (e) {
          return !String((e as Error).message).includes('tooShortSecretXYZ');
        }
      })()
  );
  check(
    '78S.4 sound random values are accepted',
    requireSecret('DOCUMENT_VAULT_MASTER_KEY', { ...prod, DOCUMENT_VAULT_MASTER_KEY: good }) === good &&
      requireSecret('ENCRYPTION_MASTER_KEY', { ...prod, ENCRYPTION_MASTER_KEY: goodHex }) === goodHex
  );
  check(
    '78S.5 test harness keeps a deterministic key when unset',
    requireSecret('DOCUMENT_VAULT_MASTER_KEY', { NODE_ENV: 'test' } as unknown as NodeJS.ProcessEnv) ===
      LEGACY_BUILT_IN_SECRETS.DOCUMENT_VAULT_MASTER_KEY
  );
  const rd = secretReadiness({ ...prod, DOCUMENT_VAULT_MASTER_KEY: good } as NodeJS.ProcessEnv);
  check(
    '78S.6 readiness reports yes/no per setting and never the value',
    rd.find((r) => r.variable === 'DOCUMENT_VAULT_MASTER_KEY')?.configured === true &&
      rd.find((r) => r.variable === 'DOCUMENT_VAULT_TOKEN_SECRET')?.configured === false &&
      !JSON.stringify(rd).includes(good)
  );

  // ---- No secret fallbacks left in source ------------------------------------------------------
  const srcFiles = walk(path.join(ROOT, 'src')).filter((f) => !f.endsWith(path.join('security', 'vault-keys.ts')));
  const leaks = srcFiles.filter((f) => {
    const s = fs.readFileSync(f, 'utf8');
    return (
      Object.values(LEGACY_BUILT_IN_SECRETS).some((v) => s.includes(v)) ||
      /process\.env\.[A-Z_]*(SECRET|_KEY|SALT)\w*\s*(\|\||\?\?)\s*['"`][^'"`]{8,}/.test(s)
    );
  });
  check(
    '78S.7 no secret falls back to a value written in the source (vault, field encryption, blind index, sandbox webhooks)',
    leaks.length === 0,
    leaks.map((f) => path.relative(ROOT, f))
  );
  const vaultSrc = read('src/lib/security/document-vault.ts');
  check(
    '78S.8 document vault reads its keys through requireSecret',
    /requireSecret\('DOCUMENT_VAULT_MASTER_KEY'\)/.test(vaultSrc) && /requireSecret\('DOCUMENT_VAULT_TOKEN_SECRET'\)/.test(vaultSrc)
  );

  // ---- Re-key servicing evidence ---------------------------------------------------------------
  const db: any = await PostgresConnectionManager.getClient();
  const oldSecret = crypto.randomBytes(32).toString('hex');
  const newSecret = crypto.randomBytes(48).toString('base64');
  const tag = crypto.randomBytes(4).toString('hex');
  const insert = async (n: number, secret: string, keyVersion: string) => {
    const plain = Buffer.from(`evidence ${tag} ${n}`);
    const uri = `vault://p78/${tag}/${n}`;
    const aad = buildEvidenceAad(uri, BigInt(9000 + n), BigInt(1), 1);
    const enc = DocumentVaultService.encryptPayload(plain, deriveServicingEvidenceKey(secret), aad);
    const r = await db.query(
      `INSERT INTO p2p_servicing_evidence_objects
         (evidence_document_uri, agreement_id, installment_id, uploaded_by_user_id, file_name, mime_type,
          file_size_bytes, raw_bytes_sha256, encrypted_payload, encryption_iv, encryption_auth_tag, encryption_key_version, version)
       VALUES ($1, $2, 1, 1, 'e.pdf', 'application/pdf', $3, $4, $5::bytea, $6::bytea, $7::bytea, $8, 1) RETURNING id;`,
      [uri, 9000 + n, plain.length, crypto.createHash('sha256').update(plain).digest('hex'), enc.ciphertext, enc.iv, enc.authTag, keyVersion]
    );
    return { id: String(r.rows[0].id), uri, plain, aad };
  };
  const a = await insert(1, oldSecret, 'v1-docvault-hmac');
  const b = await insert(2, LEGACY_BUILT_IN_SECRETS.DOCUMENT_VAULT_MASTER_KEY, 'v1-docvault-hmac');
  await insert(3, crypto.randomBytes(32).toString('hex'), 'v1-docvault-hmac'); // unknown key
  const opts = { targetSecret: newSecret, candidateSecrets: [oldSecret, LEGACY_BUILT_IN_SECRETS.DOCUMENT_VAULT_MASTER_KEY] };
  const before = (await db.query(`SELECT encrypted_payload FROM p2p_servicing_evidence_objects WHERE id = $1;`, [a.id])).rows[0];

  const dry = await rekeyServicingEvidence(db, { apply: false, ...opts });
  const afterDry = (await db.query(`SELECT encrypted_payload, encryption_key_version FROM p2p_servicing_evidence_objects WHERE id = $1;`, [a.id])).rows[0];
  check(
    '78S.9 dry run counts what it would do and changes nothing',
    dry.mode === 'DRY_RUN' && dry.reEncryptedFromPreviousKey >= 2 && dry.undecryptable >= 1 &&
      Buffer.from(afterDry.encrypted_payload).equals(Buffer.from(before.encrypted_payload)) &&
      afterDry.encryption_key_version === 'v1-docvault-hmac',
    dry
  );
  const applied = await rekeyServicingEvidence(db, { apply: true, ...opts });
  const rowA = (await db.query(`SELECT * FROM p2p_servicing_evidence_objects WHERE id = $1;`, [a.id])).rows[0];
  let reopened: Buffer | null = null;
  try {
    reopened = DocumentVaultService.decryptPayload(
      { ciphertext: Buffer.from(rowA.encrypted_payload), iv: Buffer.from(rowA.encryption_iv), authTag: Buffer.from(rowA.encryption_auth_tag) },
      deriveServicingEvidenceKey(newSecret),
      a.aad
    );
  } catch {
    reopened = null;
  }
  check(
    '78S.10 apply re-encrypts under the new key, labels it with a fingerprint (not the key) and keeps the bytes',
    applied.mode === 'APPLIED' && reopened?.equals(a.plain) === true &&
      rowA.encryption_key_version === servicingEvidenceKeyVersion(newSecret) &&
      !String(rowA.encryption_key_version).includes(newSecret) && keyFingerprint(newSecret).length === 12,
    applied
  );
  const again = await rekeyServicingEvidence(db, { apply: true, ...opts });
  const rowB = (await db.query(`SELECT encryption_key_version FROM p2p_servicing_evidence_objects WHERE id = $1;`, [b.id])).rows[0];
  check(
    '78S.11 a second run skips everything already done; unopenable objects are left unchanged',
    again.reEncryptedFromPreviousKey === 0 && again.alreadyOnCurrentKey >= 2 && again.undecryptable >= 1 &&
      rowB.encryption_key_version === servicingEvidenceKeyVersion(newSecret),
    again
  );
  const script = read('scripts/ops/vault-rekey.ts');
  check(
    '78S.12 re-key script is sandbox-only, dry-run by default and writes counts-only evidence',
    /FINANCIAL_ENVIRONMENT is not sandbox/.test(script) && /LIVE flags are on/.test(script) &&
      /process\.argv\.includes\('--apply'\)/.test(script) && /PROD_DATABASE_URL/.test(script) &&
      !/console\.log\([^)]*(target\.value|newSecret|env\.DOCUMENT_VAULT_MASTER_KEY)\b(?!\))/.test(script.replace(/keyFingerprint\(target\.value\)/g, ''))
  );

  // ---- .env.example parity ------------------------------------------------------------------
  const example = read('.env.example');
  const listed = new Set(Array.from(example.matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)).map((m) => m[1]));
  const used = new Set<string>();
  for (const f of [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'scripts'))]) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[['"]([A-Z][A-Z0-9_]+)['"]\]/g)) used.add(m[1] || m[2]);
  }
  const IGNORE = new Set(['NODE_ENV', 'CI', 'NEXT_RUNTIME', 'NEXT_PHASE', 'TZ', 'HOME', 'PATH', 'PORT', 'HOSTNAME', 'npm_package_version', 'TEST_SHARD', 'TEST_FILTER', 'TEST_EXTRA']);
  const missing = [...used].filter((n) => !listed.has(n) && !IGNORE.has(n) && !n.startsWith('TEST_') && !n.startsWith('GITHUB_'));
  check('78S.13 every environment setting the code reads is listed in .env.example', missing.length === 0, missing);
  const flags = Array.from(example.matchAll(/^(LIVE_[A-Z_]+_ENABLED)=(.*)$/gm));
  check(
    '78S.14 .env.example lists all 11 LIVE_* flags as false, FINANCIAL_ENVIRONMENT=sandbox, and holds no secret values',
    flags.length === 11 && flags.every((m) => m[2].trim() === 'false') && /^FINANCIAL_ENVIRONMENT=sandbox$/m.test(example) &&
      !PUBLISHED_EXAMPLE_SECRETS.some((v) => example.includes(v)) &&
      !/^(SESSION_SECRET|CSRF_SECRET|ENCRYPTION_MASTER_KEY|BLIND_INDEX_SALT|DOCUMENT_VAULT_MASTER_KEY|DOCUMENT_VAULT_TOKEN_SECRET|CRON_SECRET)=\S+/m.test(example),
    flags.map((m) => m[1])
  );

  // ---- RBAC error status -----------------------------------------------------------------------
  const deny = RBACGuard.handleAuthError(new Error("Unauthorized: Role 'LENDER' is not permitted to perform this action."));
  const unauth = RBACGuard.handleAuthError(new Error('Authentication Required: Anonymous access to protected resource is rejected.'));
  const crash = RBACGuard.handleAuthError(new Error('relation "p2p_loan_agreements" does not exist'));
  const crashBody = await crash.json();
  check(
    '78S.15 access decisions stay 401/403; an unexpected failure is a 500 with no internal text',
    deny.status === 403 && unauth.status === 401 && crash.status === 500 && crashBody.code === 'INTERNAL_ERROR' &&
      !JSON.stringify(crashBody).includes('p2p_loan_agreements')
  );

  // ---- Migration evidence note -----------------------------------------------------------------
  const note = fs.existsSync(path.join(ROOT, 'docs/implementation/migrations/README.md'))
    ? read('docs/implementation/migrations/README.md')
    : '';
  check(
    '78S.16 the 062-063 migration evidence has a correction note (original file untouched)',
    /062, 063 and\s+064/.test(note) && /2fa7c7f/.test(note)
  );

  console.log(`\n  Phase 78 security: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
