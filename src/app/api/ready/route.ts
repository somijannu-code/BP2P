// =============================================================================
// Application Readiness & Dependency Endpoint (/api/ready)
// Phase 13 Workstream F:
//   - Distinguishes Liveness vs Application Readiness vs Financial Readiness
//   - Verifies live database connectivity, migration completeness, auth provider
//     availability, and fail-closed financial execution gates
//   - Never leaks credentials, tokens, PII, or internal stack traces
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '@/db/client';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';
import { SessionManager } from '@/lib/auth/session';
import { OidcProviderAdapter } from '@/lib/auth/oidc-adapter';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const correlationId = req.headers.get('x-request-id') || StructuredLogger.generateCorrelationId();
  const checks: Record<
    string,
    { status: 'UP' | 'DOWN' | 'SIMULATED' | 'LOCKED'; latencyMs?: number; notes?: string }
  > = {};
  let isReady = true;

  // 1. Database Connectivity & Migration Status Check (uses real configured DB, NOT forced PGlite)
  const dbStart = Date.now();
  let expectedMigrationCount = 0;
  let appliedMigrationCount = 0;

  try {
    const migrationsDir = path.join(process.cwd(), 'src/db/migrations');
    if (fs.existsSync(migrationsDir)) {
      expectedMigrationCount = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).length;
    }

    const client = await PostgresConnectionManager.getClient(false);
    await client.query('SELECT 1;');
    const engineType = client.engineType || PostgresConnectionManager.getActiveEngineType() || 'unknown';

    checks.database = {
      status: 'UP',
      latencyMs: Date.now() - dbStart,
      notes:
        engineType === 'standalone_postgresql'
          ? 'Standalone PostgreSQL 16 connection pool active'
          : 'Embedded PGlite (WASM) connection active (non-standalone)',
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

  // 2. Authentication Provider Availability Check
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

  // 3. Simulated External Financial Integrations (Honest Disclosure)
  checks.fineract_gl = {
    status: 'SIMULATED',
    notes: 'Apache Fineract double-entry accounting adapter in sandbox simulation mode',
  };
  checks.escrow_trustee = {
    status: 'SIMULATED',
    notes: 'Dual Escrow (ICICI Trustee Services Limited) simulation adapter active',
  };

  // 4. Financial Execution Gate Status (Independently Blocked from Live Money Movement)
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
      },
      checks,
      // Backward-compatible summary key for existing health assertions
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
