// =============================================================================
// Phase 56: Log & Error Secret Redaction Utility
// Redacts connection strings, bearer tokens, and sensitive env values before
// structured logging or diagnostic reporting, preserving safe operational flags.
// =============================================================================

const SENSITIVE_KEY_PATTERN =
  /\b(DATABASE_URL|PROD_DATABASE_URL|REDIS_URL|BACKUP_S3_ACCESS_KEY_ID|BACKUP_S3_SECRET_ACCESS_KEY|BACKUP_ENCRYPTION_KEY|ENCRYPTION_MASTER_KEY|DOCUMENT_VAULT_MASTER_KEY|DOCUMENT_VAULT_TOKEN_SECRET|SESSION_SECRET|SESSION_SECRET_PREVIOUS|CSRF_SECRET|BLIND_INDEX_SALT|OIDC_CLIENT_SECRET|SMTP_PASS|SMS_PROVIDER_API_KEY|EMAIL_PROVIDER_API_KEY|FINERACT_API_PASSWORD|ESIGN_WEBHOOK_SECRET|PAYMENT_WEBHOOK_SECRET)\s*=\s*([^\s'"]+|"[^"]*"|'[^']*')/gi;

const CONNECTION_URI_PATTERN = /\b(postgres(?:ql)?|rediss?):\/\/[^\s"'`]+/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

export const SAFE_NON_SECRET_FLAGS = new Set([
  'NODE_ENV',
  'APP_ENV',
  'APP_ENVIRONMENT',
  'FINANCIAL_ENVIRONMENT',
  'REGULATORY_ENVIRONMENT',
  'PORT',
  'NEXT_TELEMETRY_DISABLED',
  'LIVE_ESCROW_ENABLED',
  'LIVE_DISBURSEMENT_ENABLED',
  'LIVE_COLLECTIONS_ENABLED',
  'LIVE_ESIGN_ENABLED',
  'LIVE_FINERACT_POSTING_ENABLED',
  'LIVE_AADHAAR_KYC_ENABLED',
  'LIVE_PAN_VERIFICATION_ENABLED',
  'LIVE_BUREAU_PULL_ENABLED',
  'LIVE_SANCTIONS_SCREENING_ENABLED',
  'LIVE_CKYCR_ENABLED',
  'LIVE_REGULATORY_REPORTING_ENABLED',
]);

export function redactSensitiveText(input: string): string {
  return input
    .replace(CONNECTION_URI_PATTERN, (_match, proto: string) => `${proto}://[REDACTED]`)
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(SENSITIVE_KEY_PATTERN, (_match, key: string) => `${key}=[REDACTED]`);
}

export function sanitizeEnvSnapshot(env: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(env)) {
    if (SAFE_NON_SECRET_FLAGS.has(key)) {
      result[key] = val ?? '';
    } else if (/SECRET|PASSWORD|TOKEN|KEY|URL|SALT|CREDENTIAL/i.test(key)) {
      result[key] = val && val.trim().length > 0 ? 'PRESENT' : 'MISSING';
    } else {
      result[key] = redactSensitiveText(val ?? '');
    }
  }
  return result;
}
