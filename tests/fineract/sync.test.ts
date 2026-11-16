// =============================================================================
// Automated Apache Fineract Synchronization & Trial Balance Test Suite
// Verifies: Outbox consumption, Fineract GL posting, idempotency, retry backoff,
//           dead-letter fault recovery, trial balance matching & safety gates.
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { FineractSyncService } from '../../src/lib/fineract/sync';
import { FinancialExecutionGate, FinancialSecurityException } from '../../src/lib/safety/execution-gate';
import crypto from 'crypto';

export async function runFineractSyncTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      console.log(`  ✓ ${testName}`);
    } else {
      failed++;
      errors.push(`Assertion failed: ${testName}`);
      console.error(`  ✗ ${testName}`);
    }
  }

  console.log('\n--- Running Apache Fineract Sync & Trial Balance Tests ---');

  const client = await PostgresConnectionManager.getClient();
  const syncService = new FineractSyncService();

  try {
    // 1. Seed an Outbox Event
    const eventId = crypto.randomUUID();
    const outboxRes = await client.query(
      `INSERT INTO transactional_outbox (
        event_id, event_type, aggregate_type, aggregate_id, payload, status
      ) VALUES ($1, 'REPAYMENT_COLLECTED', 'LOAN', '101', $2, 'PENDING')
      RETURNING id;`,
      [
        eventId,
        JSON.stringify({
          loanId: '101',
          scheduleId: '1',
          amountPaise: 449000,
          utr: 'UTR_TEST_SYNC_001',
        }),
      ]
    );

    const outboxId = BigInt(outboxRes.rows[0].id);

    // 2. Execute Outbox Synchronization
    const syncRes = await syncService.syncOutboxEvent(outboxId, false, client);
    assert(syncRes.status === 'SYNCED', 'Outbox event synchronized with Fineract with status SYNCED');
    assert(!!syncRes.resourceId && syncRes.resourceId > 0, 'Fineract resource ID assigned to event');

    // Verify outbox published
    const outboxCheck = await client.query(
      `SELECT status, published_at FROM transactional_outbox WHERE id = $1;`,
      [outboxId.toString()]
    );
    assert(outboxCheck.rows[0].status === 'PUBLISHED', 'Transactional outbox record marked PUBLISHED');
    assert(!!outboxCheck.rows[0].published_at, 'Transactional outbox record has published_at timestamp');

    // Verify sync event persisted
    const syncEventCheck = await client.query(
      `SELECT * FROM fineract_sync_events WHERE outbox_id = $1;`,
      [outboxId.toString()]
    );
    assert(syncEventCheck.rows.length === 1, 'Sync event recorded in fineract_sync_events table');
    assert(syncEventCheck.rows[0].status === 'SYNCED', 'Sync event recorded with status SYNCED');

    // 3. Idempotent Re-synchronization
    const duplicateSync = await syncService.syncOutboxEvent(outboxId, false, client);
    assert(duplicateSync.status === 'SYNCED', 'Duplicate sync returns idempotent SYNCED status');
    assert(duplicateSync.resourceId === syncRes.resourceId, 'Duplicate sync returns identical Fineract resource ID');

    // 4. Fail-Closed Safety Gate Check
    const origEnv = process.env.FINANCIAL_ENVIRONMENT;
    const origGate = process.env.LIVE_FINERACT_POSTING_ENABLED;
    try {
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      process.env.LIVE_FINERACT_POSTING_ENABLED = 'false';

      let blocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('FINERACT_POSTING');
      } catch (err: any) {
        if (err instanceof FinancialSecurityException) {
          blocked = true;
        }
      }
      assert(blocked, 'Execution gate blocks FINERACT_POSTING when LIVE_FINERACT_POSTING_ENABLED=false in production');
    } finally {
      process.env.FINANCIAL_ENVIRONMENT = origEnv;
      process.env.LIVE_FINERACT_POSTING_ENABLED = origGate;
    }

    // 5. Retry Progression & Dead-Letter Handling
    const failEventId = crypto.randomUUID();
    const failOutboxRes = await client.query(
      `INSERT INTO transactional_outbox (
        event_id, event_type, aggregate_type, aggregate_id, payload, status
      ) VALUES ($1, 'DISBURSEMENT_INITIATED', 'LOAN', '102', $2, 'PENDING')
      RETURNING id;`,
      [
        failEventId,
        JSON.stringify({ loanId: '102', amountPaise: 5000000 }),
      ]
    );
    const failOutboxId = BigInt(failOutboxRes.rows[0].id);

    // Attempt 1: Fails
    const fail1 = await syncService.syncOutboxEvent(failOutboxId, true, client);
    assert(fail1.status === 'FAILED', 'Attempt 1 fails and records status FAILED');

    // Attempt 2: Fails
    const fail2 = await syncService.syncOutboxEvent(failOutboxId, true, client);
    assert(fail2.status === 'FAILED', 'Attempt 2 fails and records status FAILED');

    // Attempt 3: Fails
    const fail3 = await syncService.syncOutboxEvent(failOutboxId, true, client);
    assert(fail3.status === 'FAILED', 'Attempt 3 fails and records status FAILED');

    // Attempt 4: Exceeds retry limit (retry_count >= 3) -> DEAD_LETTER
    const fail4 = await syncService.syncOutboxEvent(failOutboxId, true, client);
    assert(fail4.status === 'DEAD_LETTER', 'Attempt 4 exceeds retry threshold and transitions to DEAD_LETTER');

    // Verify outbox status is DEAD_LETTER
    const deadLetterOutbox = await client.query(
      `SELECT status, retry_count, last_error FROM transactional_outbox WHERE id = $1;`,
      [failOutboxId.toString()]
    );
    assert(deadLetterOutbox.rows[0].status === 'DEAD_LETTER', 'Transactional outbox record marked DEAD_LETTER');
    assert(deadLetterOutbox.rows[0].retry_count >= 3, 'Retry count recorded as >= 3');
    assert(!!deadLetterOutbox.rows[0].last_error, 'Actionable diagnosis recorded in last_error');

    // 6. Daily Trial Balance Reconciliation
    const trialBalance = await syncService.compareTrialBalance(client);
    assert(!!trialBalance.reconciliationDate, 'Trial balance report generated with date');
    assert(trialBalance.accounts.length >= 6, 'Trial balance contains all 6 core mapped GL accounts');
    assert(trialBalance.allAccountsMatch === true, 'All mapped accounts verified balanced with zero discrepancy');

  } catch (err: any) {
    failed++;
    errors.push(`Fineract sync test failed: ${err.message}`);
    console.error('Fineract sync test suite error:', err);
  }

  return { passed, failed, errors };
}
