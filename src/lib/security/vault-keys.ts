// =============================================================================
// Phase 78: one place that hands out the platform's encryption and signing secrets.
//
// Outside the automated test harness (NODE_ENV=test) every secret here must come from the
// environment. A missing, short or placeholder value stops the operation with a plain-language
// error that names the variable — the platform never falls back to a key written in the source.
// Values are never logged or included in errors.
//
// Owner steps (generating keys, re-encrypting stored evidence): docs/operations/VAULT_KEYS.md
// =============================================================================
import crypto from 'crypto';

/**
 * The built-in development constants the platform used before Phase 78. They remain ONLY so that
 * (a) the automated tests keep a deterministic key and (b) the owner-run re-key script can decrypt
 * anything that was stored under them. They are never accepted as a configured secret.
 */
export const LEGACY_BUILT_IN_SECRETS = {
  DOCUMENT_VAULT_MASTER_KEY: 'LENDENCLUB_P2P_DEV_VAULT_MASTER_KEY_32BYTES_LEN',
  DOCUMENT_VAULT_TOKEN_SECRET: 'P2P_VAULT_INTERNAL_SECRET_DEV_KEY_64B_HEX',
  ENCRYPTION_MASTER_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  BLIND_INDEX_SALT: 'default_dev_salt_change_in_prod',
} as const;

export type ManagedSecretName = keyof typeof LEGACY_BUILT_IN_SECRETS;

/**
 * Sample values that were published in .env.example before Phase 78. They are public, so they are
 * refused exactly like the built-in development values.
 */
export const PUBLISHED_EXAMPLE_SECRETS: readonly string[] = [
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
  '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
  'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'e9a7e6c4b2d1f0a8c7e5b3d1f9a8c6e4b2d0f8a6c4e2b0d8f6a4c2e0b8d6f4a2',
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
];

const DOC = 'docs/operations/VAULT_KEYS.md';
const PLACEHOLDER_MARKERS = ['REPLACE_WITH', 'CHANGE_ME', 'CHANGEME', 'DEV_', 'DEV-KEY', 'DEV_INSECURE', 'PLACEHOLDER', 'EXAMPLE', 'YOUR_'];

interface SecretRule {
  minLength: number;
  /** Extra format check; returns a reason when the value is unusable. */
  format?: (value: string) => string | null;
}

const RULES: Record<ManagedSecretName, SecretRule> = {
  DOCUMENT_VAULT_MASTER_KEY: { minLength: 32 },
  DOCUMENT_VAULT_TOKEN_SECRET: { minLength: 32 },
  ENCRYPTION_MASTER_KEY: {
    minLength: 64,
    format: (v) => (/^[0-9a-fA-F]{64}$/.test(v) ? null : 'it must be exactly 64 hexadecimal characters (32 bytes)'),
  },
  BLIND_INDEX_SALT: { minLength: 16 },
};

export class SecretNotConfiguredError extends Error {
  readonly code = 'SECRET_NOT_CONFIGURED';
  constructor(readonly variable: string, reason: string) {
    super(
      `${variable} is not set up correctly: ${reason}. ` +
        `Generate a new value, add it to the server's environment (for local work, .env.local) and restart. ` +
        `Steps: ${DOC}.`
    );
    this.name = 'SecretNotConfiguredError';
  }
}

export function isTestHarness(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.NODE_ENV || '').trim().toLowerCase() === 'test';
}

/** Why a candidate value is unusable, or null when it is acceptable. Never echoes the value. */
export function secretProblem(name: ManagedSecretName, raw: string | undefined | null): string | null {
  const value = (raw || '').trim();
  if (!value) return 'it is missing';
  const rule = RULES[name];
  if (value.length < rule.minLength) return `it is shorter than ${rule.minLength} characters`;
  if (Object.values(LEGACY_BUILT_IN_SECRETS).includes(value as never) || PUBLISHED_EXAMPLE_SECRETS.includes(value)) {
    return 'it is a sample value that is published in the source code';
  }
  const upper = value.toUpperCase();
  if (PLACEHOLDER_MARKERS.some((m) => upper.includes(m))) return 'it looks like a placeholder';
  if (new Set(value).size < 10) return 'it is not random enough';
  return rule.format ? rule.format(value) : null;
}

/**
 * Returns the configured secret. In the automated test harness an unset value falls back to the
 * legacy development constant so tests stay deterministic; everywhere else it throws.
 */
export function requireSecret(name: ManagedSecretName, env: NodeJS.ProcessEnv = process.env): string {
  const raw = env[name];
  if (isTestHarness(env) && !(raw || '').trim()) return LEGACY_BUILT_IN_SECRETS[name];
  const problem = secretProblem(name, raw);
  if (problem) {
    if (isTestHarness(env)) return (raw || '').trim() || LEGACY_BUILT_IN_SECRETS[name];
    throw new SecretNotConfiguredError(name, problem);
  }
  return (raw as string).trim();
}

/** A short, non-reversible label for a key, safe to store beside ciphertext and in evidence. */
export function keyFingerprint(secret: string): string {
  return crypto.createHash('sha256').update(`bankscart-key-fingerprint:${secret}`).digest('hex').slice(0, 12);
}

/**
 * Which secret protects servicing evidence objects. Precedence is unchanged from Phase 39:
 * SERVICING_VAULT_KEY, then DOCUMENT_VAULT_MASTER_KEY, then ENCRYPTION_MASTER_KEY.
 */
export function servicingEvidenceSecretSource(env: NodeJS.ProcessEnv = process.env): {
  variable: 'SERVICING_VAULT_KEY' | 'DOCUMENT_VAULT_MASTER_KEY' | 'ENCRYPTION_MASTER_KEY';
  value: string;
} | null {
  for (const variable of ['SERVICING_VAULT_KEY', 'DOCUMENT_VAULT_MASTER_KEY', 'ENCRYPTION_MASTER_KEY'] as const) {
    const v = (env[variable] || '').trim();
    if (v) return { variable, value: v };
  }
  return null;
}

/** Yes/no readiness for each managed secret, for status screens. Never returns values. */
export function secretReadiness(env: NodeJS.ProcessEnv = process.env): Array<{ variable: string; configured: boolean; problem: string | null }> {
  const names: ManagedSecretName[] = ['DOCUMENT_VAULT_MASTER_KEY', 'DOCUMENT_VAULT_TOKEN_SECRET', 'ENCRYPTION_MASTER_KEY', 'BLIND_INDEX_SALT'];
  return names.map((variable) => {
    const problem = secretProblem(variable, env[variable]);
    return { variable, configured: problem === null, problem };
  });
}
