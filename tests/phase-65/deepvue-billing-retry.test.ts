// Phase 65Y: retry policy for providers that bill only successful calls (Deepvue, confirmed 9 Dec 2026).
// A read-only lookup that got a DEFINITE failure (429/5xx or SOURCE_FAILURE) is retried with backoff;
// timeouts/network errors and one-time / money-moving calls are never retried. No real network calls.
import fs from 'fs';
import path from 'path';
import { callProvider, setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function runPhase65DeepvueBillingRetryTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65Y: Billing-aware retries (success-only billing)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65Y ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  setProviderSleepForTesting(async () => {});
  const base = { provider: 'TESTBILL', method: 'POST' as const, url: 'https://example.test/v1/x', mode: 'TEST' as const, idempotent: false };
  try {
    let n = 0;
    resetProviderCircuitsForTesting();
    setProviderFetcherForTesting(async () => { n++; return n === 1 ? json(503, { detail: 'busy' }) : json(200, { transaction_id: 't1', data: {} }); });
    const r1 = await callProvider({ ...base, operation: 'LOOKUP_503', retryUnbilledFailures: true });
    check('65Y.1 unbilled 503 on a read-only lookup is retried and then succeeds', r1.status === 200 && r1.attempts === 2, { attempts: r1.attempts });

    n = 0; resetProviderCircuitsForTesting();
    setProviderFetcherForTesting(async () => { n++; return n < 3 ? json(400, { sub_code: 'SOURCE_FAILURE', transaction_id: `t${n}` }) : json(200, { data: {} }); });
    const r2 = await callProvider({ ...base, operation: 'LOOKUP_SOURCE_FAILURE', retryUnbilledFailures: true });
    check('65Y.2 SOURCE_FAILURE is retried with backoff (up to 3 attempts)', r2.status === 200 && r2.attempts === 3, { attempts: r2.attempts });

    n = 0; resetProviderCircuitsForTesting();
    setProviderFetcherForTesting(async () => { n++; return json(400, { sub_code: 'INVALID_INPUT' }); });
    let e3: any; try { await callProvider({ ...base, operation: 'LOOKUP_BAD_INPUT', retryUnbilledFailures: true }); } catch (e) { e3 = e; }
    check('65Y.3 a genuine client error (bad input) is not retried', n === 1 && e3?.code === 'PROVIDER_HTTP_ERROR', { n, code: e3?.code });

    n = 0; resetProviderCircuitsForTesting();
    setProviderFetcherForTesting(async () => { n++; const err: any = new Error('aborted'); err.name = 'AbortError'; throw err; });
    let e4: any; try { await callProvider({ ...base, operation: 'LOOKUP_TIMEOUT', retryUnbilledFailures: true, timeoutMs: 50 }); } catch (e) { e4 = e; }
    check('65Y.4 a timeout is never retried (the provider may have completed and billed it)', n === 1 && e4?.code === 'PROVIDER_TIMEOUT', { n, code: e4?.code });

    n = 0; resetProviderCircuitsForTesting();
    setProviderFetcherForTesting(async () => { n++; return json(503, { detail: 'busy' }); });
    let e5: any; try { await callProvider({ ...base, operation: 'ONE_TIME_CALL' }); } catch (e) { e5 = e; }
    check('65Y.5 a call without the flag (one-time / money-moving) is never retried', n === 1 && !!e5, { n });

    const src = fs.readFileSync(path.resolve(__dirname, '../../src/lib/kyc/providers/deepvue/deepvue-client.ts'), 'utf8');
    const flagged = (op: string) => {
      const i = src.indexOf(`operation: '${op}'`);
      const next = src.indexOf("operation: '", i + 1);
      const seg = src.slice(i, next === -1 ? undefined : next);
      return /retryUnbilledFailures: true/.test(seg);
    };
    check('65Y.6 Deepvue: e-Aadhaar fetch, face match and liveness retry unbilled failures; session start, code exchange and penny drop do not',
      flagged('DIGILOCKER_EAADHAAR') && flagged('FACE_MATCH') && flagged('LIVENESS')
        && !flagged('DIGILOCKER_INITIATE') && !flagged('DIGILOCKER_ACCESS_TOKEN') && !flagged('BANK_PENNY_DROP'),
      { eaadhaar: flagged('DIGILOCKER_EAADHAAR'), face: flagged('FACE_MATCH'), liveness: flagged('LIVENESS'), initiate: flagged('DIGILOCKER_INITIATE'), token: flagged('DIGILOCKER_ACCESS_TOKEN'), penny: flagged('BANK_PENNY_DROP') });
  } finally {
    setProviderFetcherForTesting(null);
    setProviderSleepForTesting(null);
    resetProviderCircuitsForTesting();
  }
  console.log(`\n  Phase 65Y retry suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
