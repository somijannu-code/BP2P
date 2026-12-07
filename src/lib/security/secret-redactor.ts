// =============================================================================
// Phase 56 / 56.1: Log & Error Secret Redaction Utility
// Redacts connection strings, bearer tokens, JWTs, API keys, URL-encoded
// credentials, Error stacks/causes, and sensitive env/JSON fields while
// preserving essential non-sensitive operational flags.
// =============================================================================

const SENSITIVE_KEY_VALUE_PATTERN =
  /\b(DATABASE_URL|PROD_DATABASE_URL|REDIS_URL|BACKUP_S3_ACCESS_KEY_ID|BACKUP_S3_SECRET_ACCESS_KEY|BACKUP_ENCRYPTION_KEY|ENCRYPTION_MASTER_KEY|DOCUMENT_VAULT_MASTER_KEY|DOCUMENT_VAULT_TOKEN_SECRET|SESSION_SECRET|SESSION_SECRET_PREVIOUS|CSRF_SECRET|BLIND_INDEX_SALT|OIDC_CLIENT_SECRET|SMTP_PASS|SMS_PROVIDER_API_KEY|EMAIL_PROVIDER_API_KEY|FINERACT_API_PASSWORD|ESIGN_WEBHOOK_SECRET|PAYMENT_WEBHOOK_SECRET|API_KEY|APIKEY|PASSWORD|PASS|SECRET|TOKEN|DEEPVUE_CLIENT_SECRET|DEEPVUE_CLIENT_ID|DIGIO_CLIENT_SECRET|DIGIO_CLIENT_ID)\s*([=:])\s*([^\s'"&,;]+|"[^"]*"|'[^']*')/gi;

const CONNECTION_URI_PATTERN = /\b(postgres(?:ql)?|rediss?|mongodb(?:\+srv)?|mysql):\/\/[^\s"'`<>\\]+/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g;
const PAN_PATTERN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const AADHAAR_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?(\d{4})\b/g;
const SESSION_COOKIE_PATTERN = /\b(ldc_session|bankscart_session|ldc_csrf|bankscart_csrf)=[^;\s]+/gi;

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
  let out = input
    .replace(CONNECTION_URI_PATTERN, (_match, proto: string) => `${proto}://[REDACTED]`)
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[REDACTED_JWT]')
    .replace(SESSION_COOKIE_PATTERN, (_m, name: string) => `${name}=[REDACTED]`)
    .replace(SENSITIVE_KEY_VALUE_PATTERN, (_match, key: string, sep: string) => `${key}${sep}[REDACTED]`)
    .replace(PAN_PATTERN, (pan) => `${pan.slice(0, 5)}****${pan.slice(-1)}`)
    .replace(AADHAAR_PATTERN, 'XXXX-XXXX-$1');

  // Also catch URL-encoded credentials in uri fragments (e.g. user%3Apass%40host)
  out = out.replace(/[A-Za-z0-9._-]+%3A[^\s"'`]+%40[A-Za-z0-9.-]+/gi, '[REDACTED_ENCODED_CREDS]');
  return out;
}

export function sanitizeForLogging(data: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof data === 'string') {
    return redactSensitiveText(data);
  }
  if (data === null || data === undefined || typeof data !== 'object') {
    return data;
  }
  if (seen.has(data)) {
    return '[CIRCULAR]';
  }
  seen.add(data);

  if (data instanceof Error) {
    const errObj: Record<string, unknown> = {
      name: data.name,
      message: redactSensitiveText(data.message || ''),
    };
    if (data.stack && process.env.NODE_ENV !== 'production') {
      errObj.stack = redactSensitiveText(data.stack);
    }
    const maybeCause = (data as Error & { cause?: unknown }).cause;
    if (maybeCause !== undefined) {
      errObj.cause = sanitizeForLogging(maybeCause, seen);
    }
    return errObj;
  }

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForLogging(item, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    const lowerKey = k.toLowerCase();
    if (
      lowerKey.includes('password') ||
      lowerKey.includes('secret') ||
      lowerKey.includes('token') ||
      lowerKey.includes('session') ||
      lowerKey.includes('csrf') ||
      lowerKey.includes('privatekey') ||
      lowerKey.includes('authorization') ||
      lowerKey.includes('cookie') ||
      lowerKey.includes('apikey') ||
      lowerKey.includes('api_key') ||
      lowerKey.includes('dsn') ||
      lowerKey.includes('accountnumber') ||
      lowerKey.includes('account_number') ||
      (lowerKey.includes('url') && !SAFE_NON_SECRET_FLAGS.has(k) && typeof v === 'string' && /:\/\/|@/.test(v))
    ) {
      out[k] = '[REDACTED]';
    } else if (lowerKey === 'pan' && typeof v === 'string') {
      out[k] = `${v.slice(0, 5)}****${v.slice(-1)}`;
    } else if (lowerKey === 'aadhaar' && typeof v === 'string') {
      out[k] = `XXXX-XXXX-${v.replace(/[\s-]/g, '').slice(-4)}`;
    } else {
      out[k] = sanitizeForLogging(v, seen);
    }
  }
  return out;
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
