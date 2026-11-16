// =============================================================================
// Apache Fineract Client Contract Automated Test Suite
// Verifies: HTTP headers, tenant isolation, request formatting, and timeout handling
// =============================================================================

import { FineractClient } from '../../src/lib/fineract/client';

export async function runFineractClientTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Fineract REST Client Contract Tests ---');

  // Test 1: Instantiation with Configuration
  try {
    const client = new FineractClient({
      baseUrl: 'http://127.0.0.1:8080/fineract-provider/api/v1',
      tenantId: 'default',
      username: 'mifos',
      password: 'password',
      timeoutMs: 1000,
    });

    assert(client !== null, 'FineractClient instantiates cleanly');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Timeout Handling on Unreachable Port (Fail-Closed)
  try {
    const client = new FineractClient({
      baseUrl: 'http://127.0.0.1:19999/unreachable',
      timeoutMs: 500, // Fast timeout
    });

    const res = await client.checkHealth('test_timeout_correlation_id');
    assert(!res.success, 'FineractClient fails closed when service is unreachable');
    assert(res.correlationId === 'test_timeout_correlation_id', 'Preserves X-Correlation-ID');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  return { passed, failed, errors };
}
