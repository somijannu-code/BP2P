// =============================================================================
// Idempotency & Transactional Outbox Automated Test Suite
// Verifies: Exactly-once execution, payload conflict detection, and outbox event dispatch
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { IdempotencyGuard } from '../../src/lib/infra/idempotency';
import { TransactionalOutbox } from '../../src/lib/infra/outbox';
import path from 'path';

export async function runIdempotencyTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Idempotency & Outbox Tests ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Test 1: Fresh Request Allowed through Idempotency Guard
  try {
    const key1 = 'idemp_key_test_001';
    const payload1 = { loanId: 101, amount: 50000 };
    const check1 = await IdempotencyGuard.checkOrLock(key1, '/api/invest', payload1, db, 10);
    assert(!check1.isReplay, 'First request with key1 is recognized as new');

    // Save response
    await IdempotencyGuard.saveResponse(key1, 21n, '/api/invest', payload1, 200, { status: 'SUCCESS', allocationId: 1 }, db);

    // Replay with identical key & payload
    const check2 = await IdempotencyGuard.checkOrLock(key1, '/api/invest', payload1, db, 10);
    assert(check2.isReplay, 'Subsequent request with key1 recognized as replay');
    assert(check2.cachedResponse?.status === 200, 'Returns original cached HTTP status 200');
    assert(check2.cachedResponse?.body.allocationId === 1, 'Returns original cached response body');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Payload Hash Conflict Detection
  try {
    const key2 = 'idemp_key_test_002';
    const payloadOriginal = { borrowerId: 10, requestedAmount: 50000 };
    const payloadTampered = { borrowerId: 10, requestedAmount: 100000 }; // Different amount!

    await IdempotencyGuard.checkOrLock(key2, '/api/borrow', payloadOriginal, db, 10);
    await IdempotencyGuard.saveResponse(key2, 10n, '/api/borrow', payloadOriginal, 201, { loanId: 202 }, db);

    let conflictDetected = false;
    try {
      await IdempotencyGuard.checkOrLock(key2, '/api/borrow', payloadTampered, db, 10);
    } catch (err: any) {
      if (err.message.includes('Idempotency Conflict') && err.message.includes('different request payload')) {
        conflictDetected = true;
      }
    }
    assert(conflictDetected, 'IdempotencyGuard detects payload hash mismatch when key is reused with different data');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Transactional Outbox Event Persistence
  try {
    const eventId = await TransactionalOutbox.recordEvent(
      'LOAN.FULLY_COMMITTED',
      'LOAN',
      '101',
      { loanId: 101, totalPrincipalPaise: 5000000, participatingLendersCount: 3 },
      db
    );

    assert(Boolean(eventId), `Outbox event created with UUID: ${eventId}`);

    // Fetch pending
    const pending = await TransactionalOutbox.fetchPendingEvents(10, db);
    assert(pending.length >= 1, 'TransactionalOutbox fetches pending events');
    const ourEvent = pending.find(e => e.eventId === eventId);
    assert(ourEvent !== undefined, 'Found our recorded outbox event');
    assert(ourEvent!.status === 'PENDING', 'Event is in PENDING status');

    // Mark published
    await TransactionalOutbox.markPublished(eventId, db);
    const updated = await db.query<any>('SELECT status, published_at FROM transactional_outbox WHERE event_id = $1;', [eventId]);
    assert(updated.rows[0].status === 'PUBLISHED', 'Event marked as PUBLISHED');
    assert(updated.rows[0].published_at !== null, 'Published timestamp recorded');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}
