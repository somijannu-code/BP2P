// =============================================================================
// Bankscart Phase 37 — Secure Owner-Input Handoff Preflight (Secret-Free)
//
// Evaluates presence, format validity, and explicit owner authorization for
// all 14 production infrastructure handoff items without ever returning or
// logging secret values, tokens, passwords, or connection strings.
//
// Status taxonomy:
//   - MISSING              : Required env vars absent or placeholder values
//   - PRESENT_UNVALIDATED  : Present, but format/isolation check failed
//   - VALIDATED            : Format valid, awaiting explicit owner authorization
//   - AUTHORIZED           : Format valid AND explicitly owner-authorized
// =============================================================================

export type OwnerInputStatus =
  | 'MISSING'
  | 'PRESENT_UNVALIDATED'
  | 'VALIDATED'
  | 'AUTHORIZED';

export interface OwnerInputPreflightItem {
  id: string;
  label: string;
  requiredEnvVars: string[];
  authorizationEnvVar: string;
  status: OwnerInputStatus;
  notes: string;
  nextCommand: string;
}

export interface OwnerInputPreflightSummary {
  evaluatedAt: string;
  financialEnvironment: string;
  liveFinancialExecutionLocked: boolean;
  counts: Record<OwnerInputStatus, number>;
  items: OwnerInputPreflightItem[];
}

function isPresent(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (
    trimmed.includes('REPLACE_WITH_') ||
    trimmed.includes('example.invalid') ||
    trimmed.includes('YOUR_')
  ) {
    return false;
  }
  return true;
}

function isValidPostgresUrl(val: string | undefined): boolean {
  return Boolean(val && /^postgres(ql)?:\/\/\S+$/i.test(val.trim()));
}

function isValidRedisUrl(val: string | undefined): boolean {
  return Boolean(val && /^rediss?:\/\/\S+$/i.test(val.trim()));
}

function isValidHttpUrl(val: string | undefined): boolean {
  return Boolean(val && /^https?:\/\/\S+$/i.test(val.trim()));
}

function isValidHttpsUrl(val: string | undefined): boolean {
  return Boolean(val && /^https:\/\/\S+$/i.test(val.trim()));
}

function isValidIpv4(val: string | undefined): boolean {
  if (!val) return false;
  const parts = val.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidDomain(val: string | undefined): boolean {
  if (!val) return false;
  const d = val.trim().toLowerCase();
  if (d === 'localhost' || d.startsWith('localhost:') || d.includes('example.invalid')) return false;
  if (isValidIpv4(d)) return false;
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d);
}

function classifyItem(params: {
  id: string;
  label: string;
  requiredEnvVars: string[];
  authorizationEnvVar: string;
  env: NodeJS.ProcessEnv;
  validateFormat: () => { ok: boolean; reason?: string };
  nextCommand: string;
}): OwnerInputPreflightItem {
  const { id, label, requiredEnvVars, authorizationEnvVar, env, validateFormat, nextCommand } = params;
  const allPresent = requiredEnvVars.every((k) => isPresent(env[k]));

  if (!allPresent) {
    return {
      id,
      label,
      requiredEnvVars,
      authorizationEnvVar,
      status: 'MISSING',
      notes: 'Required environment variable(s) absent or placeholder.',
      nextCommand,
    };
  }

  const format = validateFormat();
  if (!format.ok) {
    return {
      id,
      label,
      requiredEnvVars,
      authorizationEnvVar,
      status: 'PRESENT_UNVALIDATED',
      notes: format.reason || 'Format or isolation validation failed.',
      nextCommand,
    };
  }

  const authorized = env[authorizationEnvVar]?.trim().toLowerCase() === 'true';
  return {
    id,
    label,
    requiredEnvVars,
    authorizationEnvVar,
    status: authorized ? 'AUTHORIZED' : 'VALIDATED',
    notes: authorized
      ? 'Format validated and explicit owner authorization flag is true.'
      : `Format validated; set ${authorizationEnvVar}=true in secure env to authorize activation.`,
    nextCommand,
  };
}

export class OwnerInputPreflight {
  public static evaluate(env: NodeJS.ProcessEnv = process.env): OwnerInputPreflightSummary {
    const items: OwnerInputPreflightItem[] = [
      classifyItem({
        id: 'prod_database',
        label: 'Isolated Production PostgreSQL Database',
        requiredEnvVars: ['PROD_DATABASE_URL'],
        authorizationEnvVar: 'OWNER_AUTH_PROD_DATABASE',
        env,
        validateFormat: () => {
          const prodUrl = env.PROD_DATABASE_URL;
          if (!isValidPostgresUrl(prodUrl)) {
            return { ok: false, reason: 'PROD_DATABASE_URL must be a valid postgres:// or postgresql:// URI.' };
          }
          if (env.DATABASE_URL && prodUrl?.trim() === env.DATABASE_URL.trim()) {
            return { ok: false, reason: 'PROD_DATABASE_URL must be isolated from staging DATABASE_URL.' };
          }
          return { ok: true };
        },
        nextCommand: 'Inject PROD_DATABASE_URL + OWNER_AUTH_PROD_DATABASE=true into secure env and run connectivity check.',
      }),
      classifyItem({
        id: 'staging_neon_rotation',
        label: 'Rotated Staging Neon Credentials',
        requiredEnvVars: ['DATABASE_URL'],
        authorizationEnvVar: 'OWNER_AUTH_NEON_ROTATION',
        env,
        validateFormat: () =>
          isValidPostgresUrl(env.DATABASE_URL)
            ? { ok: true }
            : { ok: false, reason: 'DATABASE_URL must be a valid PostgreSQL URI.' },
        nextCommand: 'sudo bash scripts/ops/bankscart-cutover-and-rotate.sh rotate-db-url',
      }),
      classifyItem({
        id: 'managed_redis',
        label: 'Managed Redis URL',
        requiredEnvVars: ['REDIS_URL'],
        authorizationEnvVar: 'OWNER_AUTH_REDIS',
        env,
        validateFormat: () =>
          isValidRedisUrl(env.REDIS_URL)
            ? { ok: true }
            : { ok: false, reason: 'REDIS_URL must start with redis:// or rediss://.' },
        nextCommand: 'Inject REDIS_URL + OWNER_AUTH_REDIS=true into /etc/bankscart/bankscart.env and restart bankscart.service.',
      }),
      classifyItem({
        id: 's3_backup_destination',
        label: 'S3-Compatible Backup Endpoint & Bucket',
        requiredEnvVars: ['BACKUP_S3_ENDPOINT', 'BACKUP_S3_BUCKET'],
        authorizationEnvVar: 'OWNER_AUTH_S3_BACKUP',
        env,
        validateFormat: () =>
          isValidHttpUrl(env.BACKUP_S3_ENDPOINT)
            ? { ok: true }
            : { ok: false, reason: 'BACKUP_S3_ENDPOINT must be a valid http(s):// URL.' },
        nextCommand: 'Inject BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, and OWNER_AUTH_S3_BACKUP=true into secure env.',
      }),
      classifyItem({
        id: 's3_backup_credentials',
        label: 'S3 Access Credentials',
        requiredEnvVars: ['BACKUP_S3_ACCESS_KEY_ID', 'BACKUP_S3_SECRET_ACCESS_KEY'],
        authorizationEnvVar: 'OWNER_AUTH_S3_BACKUP',
        env,
        validateFormat: () =>
          (env.BACKUP_S3_ACCESS_KEY_ID || '').trim().length >= 8 &&
          (env.BACKUP_S3_SECRET_ACCESS_KEY || '').trim().length >= 16
            ? { ok: true }
            : { ok: false, reason: 'S3 access key / secret length below minimum threshold.' },
        nextCommand: 'Inject BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY into secure env.',
      }),
      classifyItem({
        id: 'backup_encryption_key',
        label: '64-Char Hex Backup Encryption Key',
        requiredEnvVars: ['BACKUP_ENCRYPTION_KEY'],
        authorizationEnvVar: 'OWNER_AUTH_S3_BACKUP',
        env,
        validateFormat: () =>
          /^[0-9a-fA-F]{64}$/.test((env.BACKUP_ENCRYPTION_KEY || '').trim())
            ? { ok: true }
            : { ok: false, reason: 'BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters.' },
        nextCommand: 'npx tsx scripts/ops/bankscart-backup-verify.ts',
      }),
      classifyItem({
        id: 'oci_reserved_ip',
        label: 'OCI Reserved Public IP',
        requiredEnvVars: ['OCI_RESERVED_IP'],
        authorizationEnvVar: 'OWNER_AUTH_RESERVED_IP',
        env,
        validateFormat: () =>
          isValidIpv4(env.OCI_RESERVED_IP)
            ? { ok: true }
            : { ok: false, reason: 'OCI_RESERVED_IP must be a valid IPv4 address.' },
        nextCommand: 'Attach approved OCI Reserved IP to instance VNIC and set OCI_RESERVED_IP + OWNER_AUTH_RESERVED_IP=true.',
      }),
      classifyItem({
        id: 'production_domain',
        label: 'Approved Production Domain',
        requiredEnvVars: ['MAIN_DOMAIN'],
        authorizationEnvVar: 'OWNER_AUTH_DOMAIN',
        env,
        validateFormat: () =>
          isValidDomain(env.MAIN_DOMAIN)
            ? { ok: true }
            : { ok: false, reason: 'MAIN_DOMAIN must be a valid non-local domain name.' },
        nextCommand: 'Set MAIN_DOMAIN + OWNER_AUTH_DOMAIN=true in secure env.',
      }),
      classifyItem({
        id: 'dns_a_record',
        label: 'DNS A-Record Authorization',
        requiredEnvVars: ['MAIN_DOMAIN', 'OCI_RESERVED_IP'],
        authorizationEnvVar: 'OWNER_AUTH_DNS',
        env,
        validateFormat: () =>
          isValidDomain(env.MAIN_DOMAIN) && isValidIpv4(env.OCI_RESERVED_IP)
            ? { ok: true }
            : { ok: false, reason: 'Requires valid MAIN_DOMAIN and OCI_RESERVED_IP.' },
        nextCommand: 'dig +short <MAIN_DOMAIN> (must match OCI_RESERVED_IP)',
      }),
      classifyItem({
        id: 'https_cutover',
        label: 'HTTPS Cutover Authorization',
        requiredEnvVars: ['MAIN_DOMAIN', 'OCI_RESERVED_IP'],
        authorizationEnvVar: 'OWNER_AUTH_HTTPS_CUTOVER',
        env,
        validateFormat: () =>
          isValidDomain(env.MAIN_DOMAIN) && isValidIpv4(env.OCI_RESERVED_IP)
            ? { ok: true }
            : { ok: false, reason: 'Requires valid MAIN_DOMAIN and OCI_RESERVED_IP.' },
        nextCommand: 'sudo bash scripts/ops/bankscart-cutover-and-rotate.sh cutover-https <MAIN_DOMAIN>',
      }),
      classifyItem({
        id: 'oidc_provider',
        label: 'External OIDC Identity Provider',
        requiredEnvVars: ['OIDC_ISSUER_URL', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'],
        authorizationEnvVar: 'OWNER_AUTH_OIDC',
        env,
        validateFormat: () =>
          isValidHttpsUrl(env.OIDC_ISSUER_URL)
            ? { ok: true }
            : { ok: false, reason: 'OIDC_ISSUER_URL must use https://.' },
        nextCommand: 'Inject OIDC_ISSUER_URL, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, and OWNER_AUTH_OIDC=true.',
      }),
      classifyItem({
        id: 'email_provider',
        label: 'Email Provider Configuration',
        requiredEnvVars: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'],
        authorizationEnvVar: 'OWNER_AUTH_EMAIL',
        env,
        validateFormat: () =>
          (env.SMTP_HOST || '').trim().length > 2
            ? { ok: true }
            : { ok: false, reason: 'SMTP_HOST appears invalid.' },
        nextCommand: 'Inject SMTP_HOST, SMTP_USER, SMTP_PASS, and OWNER_AUTH_EMAIL=true.',
      }),
      classifyItem({
        id: 'sms_otp_provider',
        label: 'SMS/OTP Provider Configuration',
        requiredEnvVars: ['SMS_GATEWAY_URL', 'SMS_PROVIDER_API_KEY'],
        authorizationEnvVar: 'OWNER_AUTH_SMS',
        env,
        validateFormat: () =>
          isValidHttpsUrl(env.SMS_GATEWAY_URL)
            ? { ok: true }
            : { ok: false, reason: 'SMS_GATEWAY_URL must use https://.' },
        nextCommand: 'Inject SMS_GATEWAY_URL, SMS_PROVIDER_API_KEY, and OWNER_AUTH_SMS=true.',
      }),
      classifyItem({
        id: 'monitoring_alert_sink',
        label: 'Monitoring & Alert Destination',
        requiredEnvVars: ['ALERT_WEBHOOK_URL'],
        authorizationEnvVar: 'OWNER_AUTH_MONITORING',
        env,
        validateFormat: () =>
          isValidHttpsUrl(env.ALERT_WEBHOOK_URL)
            ? { ok: true }
            : { ok: false, reason: 'ALERT_WEBHOOK_URL must use https://.' },
        nextCommand: 'Inject ALERT_WEBHOOK_URL and OWNER_AUTH_MONITORING=true.',
      }),
    ];

    const counts: Record<OwnerInputStatus, number> = {
      MISSING: 0,
      PRESENT_UNVALIDATED: 0,
      VALIDATED: 0,
      AUTHORIZED: 0,
    };
    for (const item of items) {
      counts[item.status]++;
    }

    const finEnv = (env.FINANCIAL_ENVIRONMENT || 'sandbox').trim().toLowerCase();
    const anyLiveFlag = [
      'LIVE_ESCROW_ENABLED',
      'LIVE_DISBURSEMENT_ENABLED',
      'LIVE_COLLECTIONS_ENABLED',
      'LIVE_ESIGN_ENABLED',
      'LIVE_FINERACT_POSTING_ENABLED',
    ].some((k) => env[k]?.trim().toLowerCase() === 'true');

    return {
      evaluatedAt: new Date().toISOString(),
      financialEnvironment: finEnv,
      liveFinancialExecutionLocked: finEnv !== 'production' || !anyLiveFlag,
      counts,
      items,
    };
  }
}
