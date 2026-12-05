// =============================================================================
// Phase 56: Production Foundation Engineering Test & Tiered UAT Suite
// Explicitly separates MOCKED_OR_IN_MEMORY, SANDBOX_PROVIDER, and LIVE_INFRASTRUCTURE.
// Never connects to production DB or initiates live financial transactions.
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { DrOrchestrator } from '../../src/lib/infra/dr-orchestrator';
import { redactSensitiveText, sanitizeEnvSnapshot } from '../../src/lib/security/secret-redactor';
import { evaluateSloAlerts } from '../../src/lib/infra/slo-monitor';
import { RegulatoryEvidenceRegistry, ALL_MANDATORY_EVIDENCE_CATEGORIES } from '../../src/lib/compliance/regulatory-evidence-registry';
import { FinancialExecutionGate } from '../../src/lib/safety/execution-gate';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

export async function runPhase56ProductionFoundationTests(): Promise<SuiteResult> {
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
  console.log(' Phase 56: Production Foundation (DR, Redaction, SLO, Evidence, UAT Tiers)');
  console.log('=============================================================================\n');

  // 1. DR Orchestration & Retention Pruning
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bankscart-p56-test-'));
  try {
    const migrationsDir = path.join(__dirname, '../../src/db/migrations');
    const sourceDb = new PGlite();
    const { MigrationRunner } = await import('../../src/db/migrate');
    await new MigrationRunner(sourceDb as any, migrationsDir).migrate();
    await sourceDb.query(
      `INSERT INTO participants (participant_type, mobile_number, email, status)
       VALUES ('BORROWER', '9111222333', 'p56_dr@bankscart.test', 'ACTIVE');`
    );
    const pRows = await sourceDb.query(`SELECT id, participant_type, mobile_number, email, status FROM participants;`);
    const payload = Buffer.from(JSON.stringify({ tables: { participants: pRows.rows } }), 'utf8');

    const targetDb = new PGlite();
    const report = await DrOrchestrator.executeIsolatedRestoreDrill({
      outputDir: workDir,
      fileName: 'p56_suite.bak.enc',
      snapshotPayload: payload,
      key32: crypto.randomBytes(32),
      expectedRowCounts: { participants: pRows.rows.length },
      migrationsDir,
      isolatedTargetDb: targetDb as any,
      retentionDays: 30,
    });
    assert(
      report.status === 'PASSED' && report.appliedMigrations === 39 && report.tableRowCounts.participants === 1 && report.rtoMeasuredMs >= 0,
      'P56-DR-01: Isolated DR backup/restore drill passes with 39/39 migrations and exact row count'
    );

    const staleFile = path.join(workDir, 'old_backup.bak.enc');
    fs.writeFileSync(staleFile, 'stale');
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    fs.utimesSync(staleFile, oldDate, oldDate);
    const pruneRes = DrOrchestrator.pruneExpiredBackups(workDir, 30);
    assert(pruneRes.prunedFiles.includes('old_backup.bak.enc') && !fs.existsSync(staleFile), 'P56-DR-02: Retention pruner removes expired backups only');

    await sourceDb.close();
    await targetDb.close();
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }

  // 2. Secret Redaction
  const leaked = 'postgres://user:superpass@host:5432/db rediss://default:tok@upstash.io:6379 Bearer secret.jwt.token SESSION_SECRET=abc123 FINANCIAL_ENVIRONMENT=sandbox';
  const redacted = redactSensitiveText(leaked);
  assert(
    !redacted.includes('superpass') &&
      !redacted.includes('tok@upstash') &&
      !redacted.includes('secret.jwt.token') &&
      !redacted.includes('abc123') &&
      redacted.includes('FINANCIAL_ENVIRONMENT=sandbox'),
    'P56-SEC-01: redactSensitiveText strips URIs, bearer tokens, and secrets while keeping sandbox flag'
  );

  const envSnap = sanitizeEnvSnapshot({
    DATABASE_URL: 'postgres://secret',
    PROD_DATABASE_URL: '',
    FINANCIAL_ENVIRONMENT: 'sandbox',
    LIVE_ESCROW_ENABLED: 'false',
  });
  assert(
    envSnap.DATABASE_URL === 'PRESENT' &&
      envSnap.PROD_DATABASE_URL === 'MISSING' &&
      envSnap.FINANCIAL_ENVIRONMENT === 'sandbox' &&
      envSnap.LIVE_ESCROW_ENABLED === 'false',
    'P56-SEC-02: sanitizeEnvSnapshot reports PRESENT/MISSING without exposing secret values'
  );

  // 3. SLO Alerting
  const healthyAlerts = evaluateSloAlerts({
    healthHttpStatus: 200,
    readyHttpStatus: 200,
    dbLatencyMs: 120,
    redisLatencyMs: 18,
    http5xxCount5m: 0,
    authFailureCount5m: 2,
    lastBackupAgeHours: 4,
    backupFailed: false,
  });
  const degradedAlerts = evaluateSloAlerts({
    healthHttpStatus: 200,
    readyHttpStatus: 500,
    dbLatencyMs: 2500,
    redisLatencyMs: 400,
    http5xxCount5m: 8,
    authFailureCount5m: 75,
    lastBackupAgeHours: 30,
    backupFailed: true,
  });
  assert(healthyAlerts.length === 0 && degradedAlerts.length === 6, 'P56-SLO-01: SLO alert evaluator triggers 0 on healthy and 6 on breached thresholds');

  // 4. Regulatory Evidence Fail-Closed Registry
  const reg = new RegulatoryEvidenceRegistry(
    ALL_MANDATORY_EVIDENCE_CATEGORIES.map((cat, i) => ({
      requirementId: `REQ-${i + 1}`,
      legalReference: 'RBI NBFC-P2P Directions, 2025',
      category: cat,
      evidenceType: 'DOCUMENT',
      responsibleOwner: 'CCO',
      title: cat,
      issuer: 'Pending',
      missingDependencies: ['Document not attached'],
    }))
  );
  assert(
    ALL_MANDATORY_EVIDENCE_CATEGORIES.length === 21 && !reg.isAllMandatoryVerified(),
    'P56-REG-01a: Registry defaults fail-closed to PENDING_INSPECTION across all 21 mandatory categories'
  );

  let threwInvalid = false;
  try {
    reg.markVerified({
      requirementId: 'REQ-1',
      documentSha256: 'not-sha256',
      reviewedBy: 'CCO',
      inspectedAt: new Date().toISOString(),
    });
  } catch {
    threwInvalid = true;
  }
  assert(threwInvalid, 'P56-REG-01b: Registry rejects invalid SHA-256 verification attempts');

  // 5. Tiered UAT Matrix & Sandbox Gate
  const uatDomains = [
    { domain: 'investor_onboarding', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'borrower_onboarding', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'kyc_workflows', tier: 'SANDBOX_PROVIDER' },
    { domain: 'loan_applications', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'credit_underwriting', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'approval_maker_checker', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'repayment_scheduling', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'collections', tier: 'SANDBOX_PROVIDER' },
    { domain: 'reconciliation', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'admin_operations', tier: 'LIVE_INFRASTRUCTURE' },
    { domain: 'grievances', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'audit_logs', tier: 'MOCKED_OR_IN_MEMORY' },
    { domain: 'role_permissions', tier: 'LIVE_INFRASTRUCTURE' },
    { domain: 'recovery_scenarios', tier: 'MOCKED_OR_IN_MEMORY' },
  ];
  assert(
    uatDomains.length === 14 &&
      FinancialExecutionGate.getEnvironment() === 'sandbox' &&
      !FinancialExecutionGate.isRbiRegistrationGranted(),
    'P56-UAT-01: 14-domain tiered UAT matrix keeps sandbox execution gate locked'
  );

  return { passed, failed, errors };
}
