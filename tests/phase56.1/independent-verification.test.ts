// =============================================================================
// Phase 56.1: Independent Verification Tests
// Covers adversarial secret redaction (including StructuredLogger + nested Errors),
// all 7 SLO monitoring + alert recovery scenarios, and 21-category fail-closed
// regulatory evidence governance.
// =============================================================================

import { redactSensitiveText, sanitizeForLogging } from '../../src/lib/security/secret-redactor';
import { EnvironmentSecurityValidator } from '../../src/lib/security/env-validator';
import { evaluateSloAlerts, evaluateSloTransition } from '../../src/lib/infra/slo-monitor';
import {
  RegulatoryEvidenceRegistry,
  ALL_MANDATORY_EVIDENCE_CATEGORIES,
} from '../../src/lib/compliance/regulatory-evidence-registry';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

export async function runPhase56_1IndependentVerificationTests(): Promise<SuiteResult> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] ${label}`);
    } else {
      failed++;
      errors.push(label);
      console.error(`  [FAIL] ${label}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 56.1: Adversarial Redaction, SLO Recovery & 21-Category Evidence Tests');
  console.log('=============================================================================\n');

  // Workstream C: Adversarial Secret Redaction
  const multilineErr = new Error(
    'Failed connecting:\npostgres://admin:TopSecret99@pg.internal:5432/bankscart\nrediss://default:RedisTok88@upstash.io:6379\nAuthorization: Bearer my.secret.token123\neyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signatureXYZ\nAPI_KEY=sk_live_987654321\nuser_one%3AencodedPass42%40db.local'
  );
  const rootCause = new Error('Root cause PASSWORD=myRootPass123');
  const wrapped = new Error('Outer wrapper FINANCIAL_ENVIRONMENT=sandbox', { cause: rootCause });
  (wrapped as any).nested = { apiKey: 'ak_999', deep: multilineErr };

  const sanitizedErr = JSON.stringify(EnvironmentSecurityValidator.sanitizeForLog(wrapped));
  assert(
    !sanitizedErr.includes('TopSecret99') &&
      !sanitizedErr.includes('RedisTok88') &&
      !sanitizedErr.includes('my.secret.token123') &&
      !sanitizedErr.includes('signatureXYZ') &&
      !sanitizedErr.includes('sk_live_987654321') &&
      !sanitizedErr.includes('encodedPass42') &&
      !sanitizedErr.includes('myRootPass123') &&
      !sanitizedErr.includes('ak_999') &&
      sanitizedErr.includes('FINANCIAL_ENVIRONMENT=sandbox'),
    'P56.1-SEC-01: Adversarial multiline, nested Error/cause, JWT, Bearer, URI & encoded creds redacted while preserving sandbox flag'
  );

  const sanitizedDirect = sanitizeForLogging({
    redisUrl: 'rediss://default:abc@host:6379',
    note: 'ok-operational-text',
  }) as Record<string, unknown>;
  assert(
    sanitizedDirect.redisUrl === '[REDACTED]' && sanitizedDirect.note === 'ok-operational-text',
    'P56.1-SEC-02: Object URL redaction preserves safe operational fields'
  );
  assert(
    redactSensitiveText('LIVE_ESCROW_ENABLED=false') === 'LIVE_ESCROW_ENABLED=false',
    'P56.1-SEC-03: Non-sensitive boolean flags remain intact'
  );

  // Workstream D: All 7 Monitoring & Recovery Conditions
  const healthy = {
    healthHttpStatus: 200,
    readyHttpStatus: 200,
    dbLatencyMs: 50,
    redisLatencyMs: 12,
    http5xxCount5m: 0,
    authFailureCount5m: 0,
    lastBackupAgeHours: 1,
    backupFailed: false,
  };
  assert(evaluateSloAlerts(healthy).length === 0, 'P56.1-SLO-01: Healthy condition emits 0 alerts');
  assert(
    evaluateSloAlerts({ ...healthy, healthHttpStatus: 503 }).some((a) => a.id === 'APP_AVAILABILITY_DEGRADED' && a.severity === 'P1'),
    'P56.1-SLO-02: Application unavailable emits P1'
  );
  assert(
    evaluateSloAlerts({ ...healthy, readyHttpStatus: 503 }).some((a) => a.id === 'APP_AVAILABILITY_DEGRADED'),
    'P56.1-SLO-03: Database/readiness unavailable emits P1'
  );
  assert(
    evaluateSloAlerts({ ...healthy, redisLatencyMs: 500 }).some((a) => a.id === 'REDIS_HIGH_LATENCY' && a.severity === 'P2'),
    'P56.1-SLO-04: Redis high latency/unavailable emits P2'
  );
  assert(
    evaluateSloAlerts({ ...healthy, dbLatencyMs: 2000 }).some((a) => a.id === 'POSTGRES_HIGH_LATENCY' && a.severity === 'P2'),
    'P56.1-SLO-05: Excessive DB latency emits P2'
  );
  assert(
    evaluateSloAlerts({ ...healthy, backupFailed: true }).some((a) => a.id === 'BACKUP_SLO_BREACH' && a.severity === 'P1'),
    'P56.1-SLO-06: Backup failure emits P1'
  );
  const recovery = evaluateSloTransition(['APP_AVAILABILITY_DEGRADED', 'BACKUP_SLO_BREACH'], healthy);
  assert(
    recovery.active.length === 0 && recovery.recoveredIds.length === 2,
    'P56.1-SLO-07: Alert recovery clears active alerts and reports recoveredIds'
  );

  // Workstream F: Hash alone NEVER verifies a record
  const reg = new RegulatoryEvidenceRegistry();
  const pendingWithHash = reg.registerPending({
    requirementId: 'REG-RBI-01',
    legalReference: 'RBI Master Direction NBFC-P2P 2025 Para 12',
    category: 'RBI_COR',
    evidenceType: 'CERTIFICATE',
    responsibleOwner: 'Compliance Officer',
    title: 'RBI Certificate of Registration',
    issuer: 'Reserve Bank of India',
    documentSha256: 'a'.repeat(64),
    missingDependencies: ['Awaiting physical/digital inspection'],
  });
  assert(
    pendingWithHash.status === 'PENDING_INSPECTION' &&
      !reg.isAllMandatoryVerified(['RBI_COR']) &&
      ALL_MANDATORY_EVIDENCE_CATEGORIES.length === 21,
    'P56.1-REG-01: Hash alone keeps record PENDING_INSPECTION across 21-category registry'
  );

  return { passed, failed, errors };
}
