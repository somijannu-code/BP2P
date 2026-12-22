// =============================================================================
// Application Readiness & Dependency Endpoint (/api/ready)
// Phase 13 & 13.1:
//   - Distinguishes Liveness vs Application Readiness vs Financial Readiness
//   - Verifies live PostgreSQL 16, Redis multi-instance connectivity, migration
//     completeness, auth provider, Fineract status, notification providers, and
//     fail-closed financial execution gates
//   - Never leaks credentials, tokens, PII, or internal stack traces
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '@/db/client';
import { RedisService } from '@/lib/infra/redis';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';
import { SessionManager } from '@/lib/auth/session';
import { OidcProviderAdapter } from '@/lib/auth/oidc-adapter';
import { FineractSyncService } from '@/lib/fineract/sync';
import { NotificationProviderService } from '@/lib/notifications/provider';
import { CloudBackupService } from '@/lib/infra/cloud-backup';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { SERVICING_EVIDENCE_STORAGE_ARCHITECTURE } from '@/lib/servicing/evidence-storage';
import { configurationReadiness } from '@/lib/infra/config-readiness';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const correlationId = req.headers.get('x-request-id') || StructuredLogger.generateCorrelationId();
  const checks: Record<
    string,
    { status: 'UP' | 'DOWN' | 'DEGRADED' | 'SIMULATED' | 'NOT_CONFIGURED' | 'LOCKED'; latencyMs?: number; notes?: string }
  > = {};
  let isReady = true;

  // 1. Database Connectivity & Migration Status Check
  const dbStart = Date.now();
  let expectedMigrationCount = 0;
  let appliedMigrationCount = 0;

  try {
    const migrationsDir = path.join(process.cwd(), 'src/db/migrations');
    if (fs.existsSync(migrationsDir)) {
      expectedMigrationCount = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).length;
    }

    const client = await PostgresConnectionManager.getClient(false);
    let dbAttempts = 1;
    try {
      await client.query('SELECT 1;');
    } catch {
      dbAttempts = 2;
      StructuredLogger.warn('READINESS_DB_TRANSIENT_RETRY', {
        correlationId,
        latencyMs: Date.now() - dbStart,
      });
      await new Promise((r) => setTimeout(r, 200));
      await client.query('SELECT 1;');
    }
    const engineType = client.engineType || PostgresConnectionManager.getActiveEngineType() || 'unknown';

    checks.database = {
      status: 'UP',
      latencyMs: Date.now() - dbStart,
      notes:
        (engineType === 'standalone_postgresql'
          ? 'Standalone PostgreSQL 16 connection pool active'
          : 'Embedded PGlite (WASM) connection active (non-standalone)') +
        (dbAttempts > 1 ? ` (recovered on retry ${dbAttempts}/2)` : ''),
    };

    try {
      const migRes = await client.query<{ count: string }>(
        'SELECT count(*) AS count FROM schema_migrations;'
      );
      appliedMigrationCount = Number(migRes.rows[0]?.count || 0);
      const migrationsComplete = appliedMigrationCount >= expectedMigrationCount && expectedMigrationCount > 0;
      if (!migrationsComplete) {
        isReady = false;
      }
      checks.migrations = {
        status: migrationsComplete ? 'UP' : 'DOWN',
        notes: `${appliedMigrationCount}/${expectedMigrationCount} forward-only migrations applied`,
      };
    } catch {
      isReady = false;
      checks.migrations = {
        status: 'DOWN',
        notes: 'schema_migrations table unavailable or incomplete',
      };
    }
  } catch {
    isReady = false;
    StructuredLogger.error('READINESS_DB_CHECK_FAILED', {
      correlationId,
      latencyMs: Date.now() - dbStart,
    });
    checks.database = {
      status: 'DOWN',
      latencyMs: Date.now() - dbStart,
      notes: 'Database connectivity check failed (details redacted from public health response)',
    };
    checks.migrations = {
      status: 'DOWN',
      notes: 'Unable to verify migrations without database connection',
    };
  }

  // 2. Live Redis Multi-Instance Coordination Check (honest degraded reporting)
  const redisHealth = await RedisService.checkHealth();
  checks.redis = {
    status:
      redisHealth.mode === 'REAL_REDIS'
        ? 'UP'
        : redisHealth.mode === 'DEGRADED_DISCONNECTED'
        ? 'DEGRADED'
        : 'NOT_CONFIGURED',
    latencyMs: redisHealth.latencyMs,
    notes: redisHealth.notes,
  };

  // 3. Authentication Provider Availability Check
  const oidcStatus = OidcProviderAdapter.getStatus();
  const personaSwitchAllowed = SessionManager.isDevPersonaSwitchAllowed();
  try {
    SessionManager.getActiveSecret();
    checks.authentication = {
      status: 'UP',
      notes: oidcStatus.configured
        ? 'OIDC provider configured + signed server sessions active'
        : 'Staging credential + TOTP MFA provider active (External OIDC IdP NOT_CONFIGURED)',
    };
  } catch {
    isReady = false;
    checks.authentication = {
      status: 'DOWN',
      notes: 'Session signing secret configuration invalid for current environment',
    };
  }

  // 4. External Financial, Core Banking & Notification Provider States (Truthful)
  const fineractSync = new FineractSyncService();
  const fineractProbe = await fineractSync.verifyLiveConnectivity();
  checks.fineract_gl = {
    status:
      fineractProbe.status === 'CONNECTED'
        ? 'UP'
        : fineractProbe.status === 'NOT_CONFIGURED'
        ? 'NOT_CONFIGURED'
        : 'DOWN',
    notes:
      fineractProbe.status === 'CONNECTED'
        ? 'Live Apache Fineract REST API reachable'
        : fineractProbe.status === 'NOT_CONFIGURED'
        ? 'Apache Fineract server not configured (FINERACT_API_URL unset); sandbox simulator active'
        : 'Configured Apache Fineract endpoint unreachable',
  };

  checks.escrow_trustee = {
    status: 'SIMULATED',
    notes: 'Dual escrow simulated; trustee and escrow bank not yet appointed; live bank credentials and trustee agreements pending',
  };

  const notifStatus = NotificationProviderService.getProviderStatus();
  checks.external_notifications = {
    status: notifStatus.email.configured || notifStatus.sms.configured ? 'UP' : 'NOT_CONFIGURED',
    notes: `Email=${notifStatus.email.status}, SMS=${notifStatus.sms.status}, OTP=${notifStatus.otp.status}`,
  };

  const backupStatus = CloudBackupService.getStatus();
  checks.cloud_backup_storage = {
    status: backupStatus.configured ? 'UP' : 'NOT_CONFIGURED',
    notes: backupStatus.notes,
  };

  checks.servicing_evidence_storage = {
    status: checks.database.status === 'UP' ? 'UP' : 'DOWN',
    notes:
      checks.database.status === 'UP'
        ? `${SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.storageEngine} active (AES-256-GCM BYTEA); Cloud KMS=${SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudKmsHsmStatus}, S3 WORM=${SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudS3WormStorageStatus}`
        : 'Durable PostgreSQL servicing evidence vault unavailable while database is down',
  };

  // 5. Financial Execution Gate Status (Independently Blocked from Live Money Movement)
  const gateStatus = FinancialExecutionGate.getGateStatus();
  const isRegCoR = RegulatoryExecutionGate.isRbiRegistrationGranted();
  const gatesLockedSafely =
    gateStatus.isCompletelyLocked &&
    !gateStatus.isRbiApproved &&
    !gateStatus.isNofCompliant &&
    !isRegCoR;

  checks.financial_execution_gates = {
    status: gatesLockedSafely ? 'LOCKED' : 'DOWN',
    notes: gatesLockedSafely
      ? 'Fail-closed release gates verified: live escrow, disbursement, collections, and eSign are blocked.'
      : 'WARNING: Unexpected financial execution gate state detected.',
  };

  const httpStatus = isReady ? 200 : 503;

  return NextResponse.json(
    {
      probe: 'readiness',
      status: isReady ? 'READY' : 'NOT_READY',
      instanceId: process.env.INSTANCE_ID || `pid-${process.pid}`,
      correlationId,
      timestamp: new Date().toISOString(),
      appEnvironment: SessionManager.getAppEnv(),
      liveness: 'UP',
      readiness: isReady ? 'READY' : 'NOT_READY',
      financialReadiness: {
        liveFinancialExecutionAllowed: false,
        status: 'BLOCKED_PENDING_REGULATORY_AND_BANK_AUTHORIZATION',
        rbiCertificateOfRegistrationGranted: gateStatus.isRbiApproved,
        minimumNof2CroreVerified: gateStatus.isNofCompliant,
        financialEnvironment: gateStatus.environment,
        isCompletelyLocked: gateStatus.isCompletelyLocked,
      },
      securityPosture: {
        devPersonaSwitchEnabled: personaSwitchAllowed,
        oidcExternalIdpStatus: oidcStatus.status,
        redisCoordinationMode: redisHealth.mode,
      },
      checks,
      // Phase 82: yes/no only — never values, lengths or fingerprints.
      configuration: configurationReadiness(),
      executionGateStatus: {
        isRbiRegistrationGranted: false,
        financialEnvironment: gateStatus.environment,
        liveBankingAllowed: false,
      },
    },
    {
      status: httpStatus,
      headers: {
        'X-Request-Id': correlationId,
        'Cache-Control': 'no-store',
      },
    }
  );
}
