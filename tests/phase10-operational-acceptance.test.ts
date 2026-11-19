// =============================================================================
// LenDenClub Institutional Indian P2P Lending Platform
// Phase 10: Operational Acceptance & Resilience Simulation Tests
// Validates Fault Injection, Chaos Recovery, and SRE Operational Runbooks
// =============================================================================

import assert from 'assert';
import { PostgresConnectionManager } from '../src/db/client';
import { LedgerService } from '../src/lib/financial/ledger';
import { SecurityRateLimiter } from '../src/lib/security/rate-limiter';
import { EnvironmentSecurityValidator } from '../src/lib/security/env-validator';
import { TransactionalOutbox } from '../src/lib/infra/outbox';

export async function runOperationalAcceptanceTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 10 Operational Acceptance Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();

  async function test(desc: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  ✓ ${desc}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${desc}: ${err.message}`);
      failed++;
      errors.push(`${desc}: ${err.message}`);
    }
  }

  // 1. Operational Test 1: Complete Rollback on Mid-Transaction Failure
  await test('Op 1: Imbalanced journal entry rejected and transaction rolled back cleanly', async () => {
    const beforeCountRes = await db.query<{ count: string }>('SELECT count(*) as count FROM journal_lines;');
    const beforeCount = Number(beforeCountRes.rows[0].count);

    let failedAsExpected = false;
    try {
      await LedgerService.postJournalEntry(
        {
          transactionUuid: '00000000-0000-0000-0000-000000000001',
          sourceEventType: 'DISBURSEMENT',
          sourceEventRef: 'OP-ROLLBACK-TEST-01',
          description: 'Failed test journal',
          idempotencyKey: 'IDEMP-OP-ROLLBACK-01',
          lines: [
            { accountCode: '1001', direction: 'DEBIT', amountPaise: 100000n },
            { accountCode: '2001', direction: 'CREDIT', amountPaise: 99999n }, // 1 paise intentional mismatch
          ]
        },
        db
      );
    } catch (err: any) {
      failedAsExpected = err.message.includes('Double-Entry Balance Violation') || err.message.includes('Debits');
    }

    const afterCountRes = await db.query<{ count: string }>('SELECT count(*) as count FROM journal_lines;');
    const afterCount = Number(afterCountRes.rows[0].count);

    assert.strictEqual(failedAsExpected, true);
    assert.strictEqual(beforeCount, afterCount);
  });

  // 2. Operational Test 2: Outbox Worker Dead-Letter Queueing after 5 Retries
  await test('Op 2: Outbox event transitions to DEAD_LETTER status after 5 failed retries', async () => {
    const deadLetterId = 'EVT-OP-EXHAUST-999';
    await db.query(`
      INSERT INTO transactional_outbox (
        event_id, event_type, aggregate_type, aggregate_id, payload, status, retry_count
      ) VALUES (
        $1, 'LOAN_SERVICING_DISBURSEMENT', 'LOAN', '201', '{"test": true}', 'PENDING', 4
      ) ON CONFLICT (event_id) DO NOTHING;
    `, [deadLetterId]);

    await TransactionalOutbox.markFailed(deadLetterId, 'Simulated Fineract HTTP 504 Gateway Timeout', db);

    const checkRes = await db.query<{ status: string; retry_count: number }>(
      'SELECT status, retry_count FROM transactional_outbox WHERE event_id = $1;',
      [deadLetterId]
    );

    assert.strictEqual(checkRes.rows[0].status, 'DEAD_LETTER');
    assert.strictEqual(Number(checkRes.rows[0].retry_count), 5);
  });

  // 3. Operational Test 3: Security Rate Limiter Sliding Window Lockout
  await test('Op 3: Rate limiter enforces 15-minute account lockout after 5 consecutive failures', () => {
    const testIp = '10.0.100.254';
    SecurityRateLimiter.reset(testIp);

    for (let i = 0; i < 4; i++) {
      SecurityRateLimiter.recordFailure(testIp);
    }
    const checkBefore = SecurityRateLimiter.checkLimit(testIp);
    assert.strictEqual(checkBefore.allowed, true);

    SecurityRateLimiter.recordFailure(testIp);
    const checkAfter = SecurityRateLimiter.checkLimit(testIp);
    assert.strictEqual(checkAfter.allowed, false);
    assert.strictEqual(checkAfter.isLocked, true);
  });

  // 4. Operational Test 4: Automated Log Sanitization under Sensitive Payloads
  await test('Op 4: EnvironmentSecurityValidator redacts customer PAN, Aadhaar, token and passwords', () => {
    const sensitivePayload = {
      customerName: 'Priya Sharma',
      pan: 'ABCDE1234F',
      aadhaar: '999988881234',
      token: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy',
      secretPassword: 'SuperSecretPassword123'
    };

    const sanitized = EnvironmentSecurityValidator.sanitizeForLog(sensitivePayload);
    assert.strictEqual(sanitized.pan, 'ABCDE****F');
    assert.strictEqual(sanitized.aadhaar, 'XXXX-XXXX-1234');
    assert.strictEqual(sanitized.token, '[REDACTED]');
    assert.strictEqual(sanitized.secretPassword, '[REDACTED]');
  });

  // 5. Operational Test 5: Post-Chaos Trial Balance Mathematical Invariance
  await test('Op 5: System trial balance maintains Debits === Credits after operational events', async () => {
    const tb = await LedgerService.generateTrialBalance(db);
    assert.strictEqual(tb.isBalanced, true);
    assert.strictEqual(tb.totalDebitsPaise, tb.totalCreditsPaise);
  });

  return { passed, failed, errors };
}
