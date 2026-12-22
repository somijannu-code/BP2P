// =============================================================================
// Authoritative Provider Connectivity Status & Health Telemetry Service
// Phase 13.2 Section 11:
//   - Strict 6-value status enum:
//       CONNECTED_AND_VERIFIED
//       CONNECTED_NOT_VERIFIED
//       NOT_CONFIGURED
//       DEGRADED
//       SIMULATED
//       NOT_TESTED
//   - Tracks provider name, environment, status, lastVerifiedAt, lastFailureAt,
//     sanitized errorSummary (NEVER exposes credentials/secrets), and healthCheckResult.
// =============================================================================

import type { DatabaseClient } from '@/db/client';
import { RedisService } from './redis';
import { alertsConfigured } from './alerts';
import { OidcProviderAdapter } from '../auth/oidc-adapter';
import { FineractSyncService } from '../fineract/sync';
import { NotificationProviderService } from '../notifications/provider';
import { CloudBackupService } from './cloud-backup';
import { FinancialExecutionGate } from '../safety/execution-gate';
import { SessionManager } from '../auth/session';
import { evaluateKycProviderPilot } from '../kyc/providers/provider-pilot';
import { secretReadiness } from '../security/vault-keys';
import { malwareScannerStatus } from '@/lib/documents/malware-scanner';

export type ProviderConnectionStatus =
  | 'CONNECTED_AND_VERIFIED'
  | 'CONNECTED_NOT_VERIFIED'
  | 'NOT_CONFIGURED'
  | 'DEGRADED'
  | 'SIMULATED'
  | 'NOT_TESTED';

export const ALLOWED_PROVIDER_STATUSES: ReadonlySet<ProviderConnectionStatus> = new Set([
  'CONNECTED_AND_VERIFIED',
  'CONNECTED_NOT_VERIFIED',
  'NOT_CONFIGURED',
  'DEGRADED',
  'SIMULATED',
  'NOT_TESTED',
]);

export interface ProviderStatusEntry {
  providerKey: string;
  providerName: string;
  category:
    | 'INFRASTRUCTURE'
    | 'IDENTITY'
    | 'CORE_BANKING'
    | 'NOTIFICATIONS'
    | 'BACKUP_DR'
    | 'REGULATED_FINANCIAL';
  environment: string;
  status: ProviderConnectionStatus;
  lastVerifiedAt: string | null;
  lastFailureAt: string | null;
  errorSummary: string | null;
  healthCheckResult: Record<string, string | number | boolean | null>;
  liveExecutionGateLocked: boolean;
}

/**
 * Strips any potential credentials, bearer tokens, basic auth, or URL passwords from error text.
 */
export function sanitizeProviderError(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return String(raw)
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1***:***@')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]')
    .replace(/(password|secret|token|apikey|api_key)\s*[=:]\s*\S+/gi, '$1=[REDACTED]')
    .slice(0, 240);
}

interface TelemetryRow {
  provider_key: string;
  last_verified_at: string | Date | null;
  last_failure_at: string | Date | null;
  last_error_summary: string | null;
}

function toIsoOrNull(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

export class ProviderStatusService {
  /**
   * Records a provider probe outcome in provider_health_telemetry (best-effort; never throws on older schemas).
   */
  public static async upsertTelemetry(
    db: DatabaseClient,
    entry: ProviderStatusEntry
  ): Promise<void> {
    try {
      const isVerified = entry.status === 'CONNECTED_AND_VERIFIED';
      const isFailure = entry.status === 'DEGRADED';
      await db.query(
        `INSERT INTO provider_health_telemetry (
          provider_key, provider_name, environment, connection_status,
          last_verified_at, last_failure_at, last_error_summary, health_check_result, updated_at
        ) VALUES (
          $1, $2, $3, $4,
          CASE WHEN $5::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,
          CASE WHEN $6::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,
          $7, $8::jsonb, CURRENT_TIMESTAMP
        )
        ON CONFLICT (provider_key) DO UPDATE SET
          provider_name = EXCLUDED.provider_name,
          environment = EXCLUDED.environment,
          connection_status = EXCLUDED.connection_status,
          last_verified_at = CASE
            WHEN $5::boolean THEN CURRENT_TIMESTAMP
            ELSE provider_health_telemetry.last_verified_at
          END,
          last_failure_at = CASE
            WHEN $6::boolean THEN CURRENT_TIMESTAMP
            ELSE provider_health_telemetry.last_failure_at
          END,
          last_error_summary = CASE
            WHEN $6::boolean THEN EXCLUDED.last_error_summary
            WHEN $5::boolean THEN NULL
            ELSE COALESCE(EXCLUDED.last_error_summary, provider_health_telemetry.last_error_summary)
          END,
          health_check_result = EXCLUDED.health_check_result,
          updated_at = CURRENT_TIMESTAMP;`,
        [
          entry.providerKey,
          entry.providerName,
          entry.environment,
          entry.status,
          isVerified,
          isFailure,
          sanitizeProviderError(entry.errorSummary),
          JSON.stringify(entry.healthCheckResult),
        ]
      );
    } catch {
      // Do not fail status retrieval if migration 017 has not been applied in legacy test fixtures
    }
  }

  /**
   * Builds the complete, truthful Provider Connectivity Matrix for the Admin Integration Console.
   * Never exposes secrets or credentials, and uses ONLY the 6 official status values.
   */
  public static async buildProviderMatrix(db: DatabaseClient): Promise<ProviderStatusEntry[]> {
    const appEnv = SessionManager.getAppEnv();
    const finEnv = FinancialExecutionGate.getEnvironment();
    const nowIso = new Date().toISOString();

    // Network health probes are independent: start them together instead of one after another
    // (they used to run serially and made the compliance and provider screens slow to open).
    const redisHealthP = RedisService.checkHealth();
    const oidcCfgEarly = OidcProviderAdapter.getConfig();
    const oidcDiscoveryP = oidcCfgEarly
      ? OidcProviderAdapter.fetchDiscovery(oidcCfgEarly.issuerUrl).then((d) => ({ ok: true as const, d }), (e) => ({ ok: false as const, e }))
      : null;
    const fineractProbeP = new FineractSyncService().verifyLiveConnectivity();
    // Mark as handled now; the real await below still sees any rejection.
    redisHealthP.catch(() => undefined);
    fineractProbeP.catch(() => undefined);

    // Load historical telemetry timestamps if available
    const telemetryMap = new Map<string, TelemetryRow>();
    try {
      const telRes = await db.query<TelemetryRow>(
        `SELECT provider_key, last_verified_at, last_failure_at, last_error_summary
         FROM provider_health_telemetry;`
      );
      for (const r of telRes.rows) {
        telemetryMap.set(r.provider_key, r);
      }
    } catch {
      // Optional table fallback
    }

    const kycPilotLive = kycPilotState();
    const entries: ProviderStatusEntry[] = [];

    // 1. PostgreSQL 16 Database
    const isStandalonePg = db.engineType === 'standalone_postgresql';
    const pgStart = Date.now();
    let pgHealthy = false;
    let pgError: string | null = null;
    try {
      await db.query('SELECT 1;');
      pgHealthy = true;
    } catch (err: any) {
      pgError = sanitizeProviderError(err?.message || 'Database ping failed');
    }
    const pgPrev = telemetryMap.get('postgresql');
    const pgStatus: ProviderConnectionStatus = !pgHealthy
      ? 'DEGRADED'
      : isStandalonePg
      ? 'CONNECTED_AND_VERIFIED'
      : 'SIMULATED';
    entries.push({
      providerKey: 'postgresql',
      providerName: isStandalonePg ? 'PostgreSQL 16 (Standalone)' : 'PostgreSQL (Embedded PGlite)',
      category: 'INFRASTRUCTURE',
      environment: appEnv,
      status: pgStatus,
      lastVerifiedAt: pgStatus === 'CONNECTED_AND_VERIFIED' ? nowIso : toIsoOrNull(pgPrev?.last_verified_at),
      lastFailureAt: pgStatus === 'DEGRADED' ? nowIso : toIsoOrNull(pgPrev?.last_failure_at),
      errorSummary: pgStatus === 'DEGRADED' ? pgError : null,
      healthCheckResult: {
        reachable: pgHealthy,
        engineType: db.engineType || 'unknown',
        latencyMs: Date.now() - pgStart,
      },
      liveExecutionGateLocked: false,
    });

    // 2. Redis Multi-Instance Coordination
    const redisHealth = await redisHealthP;
    const redisPrev = telemetryMap.get('redis');
    const redisStatus: ProviderConnectionStatus =
      redisHealth.mode === 'REAL_REDIS'
        ? 'CONNECTED_AND_VERIFIED'
        : redisHealth.mode === 'DEGRADED_DISCONNECTED'
        ? 'DEGRADED'
        : 'NOT_CONFIGURED';
    entries.push({
      providerKey: 'redis',
      providerName: 'Redis (Session Revocation & Rate Limiting)',
      category: 'INFRASTRUCTURE',
      environment: appEnv,
      status: redisStatus,
      lastVerifiedAt: redisStatus === 'CONNECTED_AND_VERIFIED' ? nowIso : toIsoOrNull(redisPrev?.last_verified_at),
      lastFailureAt: redisStatus === 'DEGRADED' ? nowIso : toIsoOrNull(redisPrev?.last_failure_at),
      errorSummary:
        redisStatus === 'DEGRADED'
          ? `Using in-memory fallback — limits are per server. ${sanitizeProviderError(redisHealth.notes) || ''}`.trim()
          : null,
      healthCheckResult: {
        state: redisStatus === 'CONNECTED_AND_VERIFIED' ? 'Connected' : redisStatus === 'DEGRADED' ? 'Using in-memory fallback — limits are per server' : 'Not configured (in-memory, single server)',
        mode: redisHealth.mode,
        reachable: redisHealth.connected,
        latencyMs: redisHealth.latencyMs ?? null,
      },
      liveExecutionGateLocked: false,
    });

    // Phase 72: operator alerts and the job scheduler (configured by env; nothing to verify remotely).
    const alertsOn = alertsConfigured();
    entries.push({
      providerKey: 'ops_alerts',
      providerName: 'Error alerts (webhook)',
      category: 'INFRASTRUCTURE',
      environment: appEnv,
      status: alertsOn ? 'CONNECTED_NOT_VERIFIED' : 'NOT_CONFIGURED',
      lastVerifiedAt: null,
      lastFailureAt: null,
      errorSummary: alertsOn ? null : 'ALERT_WEBHOOK_URL not set: nobody is alerted about server errors or failed jobs.',
      healthCheckResult: { configured: alertsOn },
      liveExecutionGateLocked: false,
    });
    const cronOn = (process.env.CRON_SECRET || '').trim().length >= 24;
    entries.push({
      providerKey: 'job_scheduler',
      providerName: 'Scheduled jobs (escrow sweep, overdue check, sanctions refresh)',
      category: 'INFRASTRUCTURE',
      environment: appEnv,
      status: cronOn ? 'CONNECTED_NOT_VERIFIED' : 'NOT_CONFIGURED',
      lastVerifiedAt: null,
      lastFailureAt: null,
      errorSummary: cronOn ? null : 'CRON_SECRET not set: jobs only run when staff press Run now.',
      healthCheckResult: { configured: cronOn },
      liveExecutionGateLocked: false,
    });

    // Phase 78: encryption and signing keys (yes/no only; values are never read out).
    const keyRows = secretReadiness();
    const keysOk = keyRows.every((k) => k.configured);
    entries.push({
      providerKey: 'vault_keys',
      providerName: 'Encryption keys (document vault, field encryption)',
      category: 'INFRASTRUCTURE',
      environment: appEnv,
      status: keysOk ? 'CONNECTED_NOT_VERIFIED' : 'NOT_CONFIGURED',
      lastVerifiedAt: null,
      lastFailureAt: null,
      errorSummary: keysOk
        ? null
        : `Not set up: ${keyRows.filter((k) => !k.configured).map((k) => `${k.variable} (${k.problem})`).join('; ')}. Document uploads and evidence fail until fixed. See docs/operations/VAULT_KEYS.md.`,
      healthCheckResult: Object.fromEntries(keyRows.map((k) => [`${k.variable}_configured`, k.configured])),
      liveExecutionGateLocked: false,
    });

    // Phase 79: malware scanning of KYC uploads (ClamAV). Without it, files are recorded SKIPPED, never CLEAN.
    const scanner = malwareScannerStatus();
    entries.push({
      providerKey: 'malware_scanner',
      providerName: 'Malware scanning of uploaded files (ClamAV)',
      category: 'INFRASTRUCTURE',
      environment: appEnv,
      status: scanner.configured ? 'CONNECTED_NOT_VERIFIED' : 'NOT_CONFIGURED',
      lastVerifiedAt: null,
      lastFailureAt: null,
      errorSummary: scanner.configured ? null : 'CLAMAV_HOST is not set: uploaded files are stored but recorded as not scanned (SKIPPED).',
      healthCheckResult: { engine: scanner.engine, configured: scanner.configured },
      liveExecutionGateLocked: false,
    });

    // 3. External OIDC Identity Provider
    const oidcCfg = OidcProviderAdapter.getConfig();
    const oidcPrev = telemetryMap.get('oidc_idp');
    let oidcStatus: ProviderConnectionStatus = 'NOT_CONFIGURED';
    let oidcErr: string | null = null;
    let oidcIssuerHost: string | null = null;
    if (oidcCfg) {
      try {
        oidcIssuerHost = new URL(oidcCfg.issuerUrl).host;
        const res = oidcDiscoveryP ? await oidcDiscoveryP : { ok: false as const, e: new Error('OIDC discovery check failed') };
        if (!res.ok) throw res.e;
        const discovery = res.d;
        oidcStatus = discovery.jwks_uri ? 'CONNECTED_AND_VERIFIED' : 'CONNECTED_NOT_VERIFIED';
      } catch (err: any) {
        oidcStatus = 'DEGRADED';
        oidcErr = sanitizeProviderError(err?.message || 'OIDC discovery check failed');
      }
    }
    entries.push({
      providerKey: 'oidc_idp',
      providerName: 'External OIDC Identity Provider',
      category: 'IDENTITY',
      environment: appEnv,
      status: oidcStatus,
      lastVerifiedAt: oidcStatus === 'CONNECTED_AND_VERIFIED' ? nowIso : toIsoOrNull(oidcPrev?.last_verified_at),
      lastFailureAt: oidcStatus === 'DEGRADED' ? nowIso : toIsoOrNull(oidcPrev?.last_failure_at),
      errorSummary: oidcErr,
      healthCheckResult: {
        configured: Boolean(oidcCfg),
        issuerHost: oidcIssuerHost,
        pkceEnabled: true,
        devPersonaSwitchDisabled: !SessionManager.isDevPersonaSwitchAllowed(),
      },
      liveExecutionGateLocked: false,
    });

    // 4. Apache Fineract Core Banking
    const fineractProbe = await fineractProbeP;
    const finPrev = telemetryMap.get('apache_fineract');
    const finStatus: ProviderConnectionStatus =
      fineractProbe.status === 'CONNECTED'
        ? 'CONNECTED_AND_VERIFIED'
        : fineractProbe.status === 'UNREACHABLE'
        ? 'DEGRADED'
        : 'NOT_CONFIGURED';
    entries.push({
      providerKey: 'apache_fineract',
      providerName: 'Apache Fineract Core Banking GL',
      category: 'CORE_BANKING',
      environment: finEnv,
      status: finStatus,
      lastVerifiedAt: finStatus === 'CONNECTED_AND_VERIFIED' ? nowIso : toIsoOrNull(finPrev?.last_verified_at),
      lastFailureAt: finStatus === 'DEGRADED' ? nowIso : toIsoOrNull(finPrev?.last_failure_at),
      errorSummary: finStatus === 'DEGRADED' ? sanitizeProviderError(fineractProbe.error) : null,
      healthCheckResult: {
        probeStatus: fineractProbe.status,
        httpStatus: fineractProbe.statusCode ?? null,
        tenantId: process.env.FINERACT_TENANT_ID || 'default',
      },
      liveExecutionGateLocked: !FinancialExecutionGate.getGateStatus().liveFineractPostingEnabled,
    });

    // 5. External Email & SMS/OTP Delivery Providers
    const notifStatus = NotificationProviderService.getProviderStatus();
    const emailPrev = telemetryMap.get('email_provider');
    const smsPrev = telemetryMap.get('sms_provider');

    entries.push({
      providerKey: 'email_provider',
      providerName: `External Email Gateway (${notifStatus.email.provider})`,
      category: 'NOTIFICATIONS',
      environment: appEnv,
      status: !notifStatus.email.configured
        ? 'NOT_CONFIGURED'
        : emailPrev?.last_verified_at
        ? 'CONNECTED_AND_VERIFIED'
        : 'CONNECTED_NOT_VERIFIED',
      lastVerifiedAt: toIsoOrNull(emailPrev?.last_verified_at),
      lastFailureAt: toIsoOrNull(emailPrev?.last_failure_at),
      errorSummary: sanitizeProviderError(emailPrev?.last_error_summary),
      healthCheckResult: {
        configured: notifStatus.email.configured,
        webhookSigningConfigured: notifStatus.webhookSecretConfigured,
      },
      liveExecutionGateLocked: false,
    });

    entries.push({
      providerKey: 'sms_provider',
      providerName: `External SMS / OTP Gateway (${notifStatus.sms.provider})`,
      category: 'NOTIFICATIONS',
      environment: appEnv,
      status: !notifStatus.sms.configured
        ? 'NOT_CONFIGURED'
        : smsPrev?.last_verified_at
        ? 'CONNECTED_AND_VERIFIED'
        : 'CONNECTED_NOT_VERIFIED',
      lastVerifiedAt: toIsoOrNull(smsPrev?.last_verified_at),
      lastFailureAt: toIsoOrNull(smsPrev?.last_failure_at),
      errorSummary: sanitizeProviderError(smsPrev?.last_error_summary),
      healthCheckResult: {
        configured: notifStatus.sms.configured,
        webhookSigningConfigured: notifStatus.webhookSecretConfigured,
      },
      liveExecutionGateLocked: false,
    });

    // 6. Encrypted Cloud Backup Storage (S3 / R2 / GCS)
    const backupStatus = CloudBackupService.getStatus();
    const backupPrev = telemetryMap.get('cloud_backup_storage');
    entries.push({
      providerKey: 'cloud_backup_storage',
      providerName: 'Encrypted Cloud Backup Storage (S3-Compatible)',
      category: 'BACKUP_DR',
      environment: appEnv,
      status: !backupStatus.configured
        ? 'NOT_CONFIGURED'
        : backupPrev?.last_verified_at
        ? 'CONNECTED_AND_VERIFIED'
        : 'CONNECTED_NOT_VERIFIED',
      lastVerifiedAt: toIsoOrNull(backupPrev?.last_verified_at),
      lastFailureAt: toIsoOrNull(backupPrev?.last_failure_at),
      errorSummary: sanitizeProviderError(backupPrev?.last_error_summary),
      healthCheckResult: {
        configured: backupStatus.configured,
        bucket: backupStatus.bucket ?? null,
        region: backupStatus.region ?? null,
        retentionDays: backupStatus.retentionDays,
      },
      liveExecutionGateLocked: false,
    });

    // 7. Regulated Financial & Statutory Providers (Strictly SIMULATED & Fail-Closed)
    const gate = FinancialExecutionGate.getGateStatus();
    entries.push(
      {
        providerKey: 'escrow_trustee',
        providerName: 'Escrow trustee — not yet appointed (dual escrow simulated)',
        category: 'REGULATED_FINANCIAL',
        environment: finEnv,
        status: 'SIMULATED',
        lastVerifiedAt: null,
        lastFailureAt: null,
        errorSummary: null,
        healthCheckResult: {
          mode: 'SANDBOX_SIMULATOR',
          rbiCoRGranted: gate.isRbiApproved,
          nof2CroreVerified: gate.isNofCompliant,
        },
        liveExecutionGateLocked: !gate.liveEscrowEnabled,
      },
      {
        providerKey: 'npci_collections',
        providerName: 'NPCI eNACH / UPI Autopay Collections',
        category: 'REGULATED_FINANCIAL',
        environment: finEnv,
        status: 'SIMULATED',
        lastVerifiedAt: null,
        lastFailureAt: null,
        errorSummary: null,
        healthCheckResult: {
          mode: 'SANDBOX_SIMULATOR',
          liveCollectionsEnabled: gate.liveCollectionsEnabled,
        },
        liveExecutionGateLocked: !gate.liveCollectionsEnabled,
      },
      {
        providerKey: 'nesl_esign',
        providerName: 'NeSL / Aadhaar OTP Digital eSign',
        category: 'REGULATED_FINANCIAL',
        environment: finEnv,
        status: 'SIMULATED',
        lastVerifiedAt: null,
        lastFailureAt: null,
        errorSummary: null,
        healthCheckResult: {
          mode: 'SANDBOX_SIMULATOR',
          liveESignEnabled: gate.liveESignEnabled,
        },
        liveExecutionGateLocked: !gate.liveESignEnabled,
      },
      // Phase 71: identity checks (PAN Basic + bank penny drop) run live through the Deepvue pilot
      // when it is switched on; DigiLocker, CKYCR and the credit bureaus stay simulated.
      {
        providerKey: 'kyc_identity_live',
        providerName: 'Identity checks: PAN Basic and bank account (Deepvue)',
        category: 'REGULATED_FINANCIAL',
        environment: finEnv,
        status: kycPilotLive.live ? 'CONNECTED_NOT_VERIFIED' : 'SIMULATED',
        lastVerifiedAt: null,
        lastFailureAt: null,
        errorSummary: kycPilotLive.live ? null : kycPilotLive.reason,
        healthCheckResult: {
          mode: kycPilotLive.live ? (kycPilotLive.testersOnly ? 'DEEPVUE_LIVE_INTERNAL_TESTERS' : 'DEEPVUE_LIVE_ALL_PARTICIPANTS') : 'SANDBOX_SIMULATOR',
          checks: kycPilotLive.live ? 'PAN_BASIC, BANK_PENNY_DROP' : null,
        },
        liveExecutionGateLocked: !kycPilotLive.live,
      },
      {
        providerKey: 'kyc_cicra_bureaus',
        providerName: 'DigiLocker / CKYCR / 4 CICRA Credit Bureaus',
        category: 'REGULATED_FINANCIAL',
        environment: finEnv,
        status: 'SIMULATED',
        lastVerifiedAt: null,
        lastFailureAt: null,
        errorSummary: null,
        healthCheckResult: {
          mode: 'SANDBOX_SIMULATOR',
          liveBureauEnabled: false,
        },
        liveExecutionGateLocked: true,
      }
    );

    // Persist updated telemetry rows best-effort
    await Promise.all(entries.map((entry) => this.upsertTelemetry(db, entry)));

    return entries;
  }
}

/** Whether the Deepvue identity-check pilot is live (for everyone, or for internal testers only). */
export function kycPilotState(env: NodeJS.ProcessEnv = process.env): { live: boolean; testersOnly: boolean; reason: string } {
  const d = evaluateKycProviderPilot(env, null);
  if (d.allowed) return { live: true, testersOnly: false, reason: d.reason };
  if (d.reason === 'participant is not an internal pilot tester') return { live: true, testersOnly: true, reason: 'live for internal testers only' };
  return { live: false, testersOnly: false, reason: d.reason };
}
