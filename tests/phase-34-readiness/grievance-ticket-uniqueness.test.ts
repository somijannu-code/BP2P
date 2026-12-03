// =============================================================================
// Phase 34 Grievance Ticket Uniqueness & Production Env Secret-Safety Suite
// Verifies:
//   - GrievanceRedressalService.submitTicket uses 32-bit random hex suffix
//     (GRV-YYYYMMDD-XXXXXXXX), eliminating 4-digit birthday-paradox collisions
//   - EnvironmentSecurityValidator never leaks secret values in validation output
// =============================================================================

import assert from 'assert';
import { GrievanceRedressalService } from '../../src/lib/compliance/grievance';
import { EnvironmentSecurityValidator } from '../../src/lib/security/env-validator';

export async function runPhase34ReadinessTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 34: Grievance Ticket Uniqueness & Env Secret-Safety Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}\n         ${err.message}`);
      errors.push(`${name}: ${err.message}`);
    }
  }

  await test('P34-GRV-01: Bulk grievance submissions produce unique 8-hex-char GRV ticket numbers without collision', async () => {
    const ticketNumbers = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const ticket = await GrievanceRedressalService.submitTicket({
        participantId: 101,
        category: 'OTHER',
        subject: `P34 Uniqueness Check #${i}`,
        description: 'Verifying high-entropy ticket number generation.',
        priority: 'NORMAL',
      });
      assert.match(
        ticket.ticketNumber,
        /^GRV-\d{8}-[0-9A-F]{8}$/,
        `Unexpected ticketNumber format: ${ticket.ticketNumber}`
      );
      assert.strictEqual(ticketNumbers.has(ticket.ticketNumber), false, `Duplicate ticketNumber: ${ticket.ticketNumber}`);
      ticketNumbers.add(ticket.ticketNumber);
    }
  });

  await test('P34-ENV-01: EnvironmentSecurityValidator never leaks secret values in missing/weak validation output', () => {
    const weakSentinel = 'dev-secret-SENTINEL-DO-NOT-PRINT-99999';
    const dbPassSentinel = 'SUPER_SECRET_DB_PASS_99999';
    const res = EnvironmentSecurityValidator.validate({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      DATABASE_URL: `postgresql://user:${dbPassSentinel}@localhost/bankscart`,
      SESSION_SECRET: weakSentinel,
      CSRF_SECRET: 'short',
      ENCRYPTION_MASTER_KEY: '0'.repeat(64),
      FINANCIAL_ENVIRONMENT: 'sandbox',
    } as any);

    const serialized = JSON.stringify(res);
    assert.strictEqual(serialized.includes(weakSentinel), false, 'Weak secret leaked in validation output');
    assert.strictEqual(serialized.includes(dbPassSentinel), false, 'DB password leaked in validation output');
    assert.strictEqual(res.isValid, false);
    assert.strictEqual(res.executionGateStatus.liveBankingAllowed, false);
    assert.strictEqual(res.executionGateStatus.financialEnvironment, 'sandbox');
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase34ReadinessTests()
    .then((res) => {
      console.log(`\nPhase 34 Test Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 34 test error:', err);
      process.exit(1);
    });
}
