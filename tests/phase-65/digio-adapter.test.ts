// Phase 65 (workstream J): Digio adapter — UNVERIFIED, built from public documentation only.
// All transport is stubbed (setProviderFetcherForTesting); nothing ever reaches Digio.
import { PostgresConnectionManager } from '../../src/db/client';
import { setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';
import { DigioClient, digioConfigFromEnv, DIGIO_SANDBOX_URL, DIGIO_PRODUCTION_URL } from '../../src/lib/kyc/providers/digio/digio-client';
import { evaluateKycProviderPilot } from '../../src/lib/kyc/providers/provider-pilot';
import { redactSensitiveText } from '../../src/lib/security/secret-redactor';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ID = 'digio-test-client-id';
const SECRET = 'digio-test-secret-value-987';
const ENV = { DIGIO_CLIENT_ID: ID, DIGIO_CLIENT_SECRET: SECRET, DIGIO_KYC_TEMPLATE: 'BANKSCART_DIGILOCKER' } as unknown as NodeJS.ProcessEnv;

export async function runPhase65DigioAdapterTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65: Digio adapter (UNVERIFIED, stubbed transport, off by default)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65-Digio ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e: any) { return e; } };
  const db = await PostgresConnectionManager.getClient();
  setProviderSleepForTesting(async () => {});
  resetProviderCircuitsForTesting();
  const calls: Array<{ url: string; init: RequestInit }> = [];

  try {
    // ---- Configuration ----
    const cfg = digioConfigFromEnv(ENV);
    check('D.1 defaults to the Digio SANDBOX host (test data) with SANDBOX call mode', cfg.baseUrl === DIGIO_SANDBOX_URL && cfg.mode === 'SANDBOX' && cfg.isSandboxHost);
    const prod = digioConfigFromEnv({ ...ENV, DIGIO_BASE_URL: DIGIO_PRODUCTION_URL } as any);
    const badHost: any = (() => { try { digioConfigFromEnv({ ...ENV, DIGIO_BASE_URL: 'https://evil.example.com' } as any); return null; } catch (e) { return e; } })();
    const noCreds: any = (() => { try { digioConfigFromEnv({} as any); return null; } catch (e) { return e; } })();
    check('D.2 only the two Digio hosts are accepted; production host runs in PILOT mode; credentials required',
      prod.mode === 'PILOT' && !prod.isSandboxHost && badHost?.code === 'DIGIO_BAD_BASE_URL' && noCreds?.code === 'DIGIO_NOT_CONFIGURED', { badHost: badHost?.code, noCreds: noCreds?.code });

    const client = new DigioClient(cfg);
    check('D.3 auth header is HTTP Basic base64(client_id:client_secret)', client.authHeader() === `Basic ${Buffer.from(`${ID}:${SECRET}`).toString('base64')}`);

    // ---- KYC create (confirmed contract) ----
    setProviderFetcherForTesting(async (url, init) => { calls.push({ url, init }); return json(200, { id: 'KID2512070000ABC', status: 'requested', customer_identifier: 'x', actions: [], access_token: { id: 'GWT123' } }); });
    const noConsent: any = await err(client.createKycRequest({ customerIdentifier: 'qa@bankscart.com', consentRecorded: false }));
    const req = await client.createKycRequest({ customerIdentifier: 'qa@bankscart.com', customerName: 'QA TESTER', consentRecorded: true, participantId: '7' });
    const sent = calls[calls.length - 1];
    const body = JSON.parse(String(sent?.init.body || '{}'));
    const hdrs = sent?.init.headers as Record<string, string>;
    check('D.4 KYC request: consent required; POST /client/kyc/v2/request/with_template with documented fields; Basic auth sent',
      noConsent?.code === 'CONSENT_NOT_RECORDED' && sent?.url === `${DIGIO_SANDBOX_URL}/client/kyc/v2/request/with_template` && sent?.init.method === 'POST'
        && body.customer_identifier === 'qa@bankscart.com' && body.template_name === 'BANKSCART_DIGILOCKER' && body.notify_customer === false && body.generate_access_token === true
        && hdrs?.Authorization?.startsWith('Basic ') && req.requestId === 'KID2512070000ABC' && req.status === 'requested' && req.accessTokenPresent,
      { url: sent?.url, body, req });
    const badIdent: any = await err(client.createKycRequest({ customerIdentifier: 'not-an-identifier', consentRecorded: true }));
    const noTemplate: any = await err(new DigioClient(digioConfigFromEnv({ ...ENV, DIGIO_KYC_TEMPLATE: '' } as any)).createKycRequest({ customerIdentifier: 'qa@bankscart.com', consentRecorded: true }));
    check('D.5 input validated before any call (identifier format; template configured)', badIdent?.code === 'INVALID_INPUT' && noTemplate?.code === 'DIGIO_NOT_CONFIGURED');

    // ---- KYC result: only type/status read, personal details ignored ----
    setProviderFetcherForTesting(async () => json(200, { id: 'KID2512070000ABC', status: 'approved', actions: [{ type: 'digilocker', status: 'approved', details: { aadhaar: { id_number: 'XXXXXXXX1234', name: 'REAL NAME' } } }] }));
    const res = await client.getKycResult({ requestId: 'KID2512070000ABC' });
    check('D.6 KYC result maps documented status/actions and never surfaces actions[].details', res.status === 'approved' && res.actions[0]?.type === 'digilocker' && !JSON.stringify(res).includes('REAL NAME') && !JSON.stringify(res).includes('1234'), res);

    // ---- Retry policy & error mapping via the shared layer ----
    resetProviderCircuitsForTesting();
    let n = 0;
    setProviderFetcherForTesting(async () => { n++; return n === 1 ? json(503, {}) : json(200, { id: 'KID1', status: 'requested', actions: [] }); });
    const r2 = await client.getKycResult({ requestId: 'KID1' });
    check('D.7 read (idempotent) is retried after a 503', r2.status === 'requested' && n === 2, { n });
    n = 0;
    setProviderFetcherForTesting(async () => { n++; return json(503, {}); });
    const e8: any = await err(client.createKycRequest({ customerIdentifier: '9876543210', consentRecorded: true }));
    check('D.8 create (side effect) is never repeated; 5xx surfaces as PROVIDER_HTTP_ERROR', n === 1 && e8?.code === 'PROVIDER_HTTP_ERROR' && e8?.httpStatus === 503, { n, code: e8?.code });
    setProviderFetcherForTesting(async () => json(401, { code: 401, message: 'Unauthorized' }));
    const e9: any = await err(client.getKycResult({ requestId: 'KID2' }));
    check('D.9 bad credentials (401) are not retried and are not retryable', e9?.httpStatus === 401 && e9?.retryable === false, { code: e9?.code });
    setProviderFetcherForTesting((_u, init) => new Promise((_r, rej) => { init.signal?.addEventListener('abort', () => { const a: any = new Error('aborted'); a.name = 'AbortError'; rej(a); }); }));
    const e10: any = await err(client.getKycResult({ requestId: 'KID3', timeoutMs: 30 }));
    check('D.10 hard timeout raises PROVIDER_TIMEOUT (after the bounded retries for a read)', e10?.code === 'PROVIDER_TIMEOUT', e10?.message);

    // ---- Call log: no PII, no secrets ----
    const rows = (await db.query(`SELECT * FROM provider_call_log WHERE provider = 'DIGIO' ORDER BY id DESC LIMIT 20;`)).rows;
    const text = JSON.stringify(rows);
    check('D.11 provider_call_log rows written for Digio with no identifier, name, URL or secret',
      rows.length >= 4 && !text.includes('qa@bankscart.com') && !text.includes('QA TESTER') && !text.includes('ext.digio.in') && !text.includes(SECRET) && !text.includes(Buffer.from(`${ID}:${SECRET}`).toString('base64')),
      { rows: rows.length });

    // ---- eSign: confirmed contract, but sandbox host only ----
    resetProviderCircuitsForTesting();
    setProviderFetcherForTesting(async (url, init) => { calls.push({ url, init }); return json(200, { id: 'DID2512070000XYZ', agreement_status: 'requested', signing_parties: [{ name: 'S', status: 'requested', type: 'self', identifier: 'qa@bankscart.com', expire_on: '2026-12-17' }], access_token: { id: 'GWT9' } }); });
    const pdf = Buffer.from('%PDF-1.4\n%test\n');
    const sign = await client.createSignRequest({ signerIdentifier: 'qa@bankscart.com', signerName: 'QA', reason: 'Loan agreement (sandbox)', fileName: 'agreement.pdf', pdf, expireInDays: 400 });
    const sb = JSON.parse(String(calls[calls.length - 1]?.init.body || '{}'));
    const prodSign: any = await err(new DigioClient(prod).createSignRequest({ signerIdentifier: 'qa@bankscart.com', signerName: 'QA', reason: 'x', fileName: 'a.pdf', pdf }));
    const notPdf: any = await err(client.createSignRequest({ signerIdentifier: 'qa@bankscart.com', signerName: 'QA', reason: 'x', fileName: 'a.pdf', pdf: Buffer.from('hello') }));
    check('D.12 eSign: documented fields, expiry capped at 90 days, sandbox only (production host blocked by the live gate), PDF required',
      sign.documentId === 'DID2512070000XYZ' && sb.expire_in_days === 90 && sb.signers?.[0]?.sign_type === 'aadhaar' && typeof sb.file_data === 'string'
        && sign.signingParties[0]?.status === 'requested' && !JSON.stringify(sign).includes('qa@bankscart.com')
        && !!prodSign && /locked|Blocked|LIVE_ESIGN/.test(String(prodSign?.message)), { sign, prodSign: prodSign?.message?.slice(0, 80), notPdf: notPdf?.code });
    check('D.13 eSign refuses a non-PDF document', notPdf?.code === 'INVALID_INPUT');

    // ---- Unconfirmed mappings refuse instead of guessing ----
    const unconfirmed = await Promise.all([
      err(client.startDigiLockerSession({ redirectUrl: 'https://x.test/cb', consentRecorded: true })), err(client.completeDigiLockerAuthorization()), err(client.fetchEAadhaar()),
      err(client.faceMatch()), err(client.liveness()), err(client.verifyBankAccount()), err(client.nameMatch()), err(client.verifyPan()), err(client.ckycSearch()),
    ]);
    check('D.14 every unconfirmed operation throws PROVIDER_MAPPING_UNCONFIRMED', unconfirmed.every((e: any) => e?.code === 'PROVIDER_MAPPING_UNCONFIRMED'), unconfirmed.map((e: any) => e?.code));
    const mandate: any = await err(client.createMandate());
    check('D.15 eNACH mandate is blocked by the financial execution gate before any mapping', !!mandate && /locked|Blocked|COLLECTION/i.test(String(mandate?.message)), mandate?.message?.slice(0, 100));

    // ---- Pilot guard ----
    const pilot = { KYC_PROVIDER: 'digio', APP_ENV: 'development', FINANCIAL_ENVIRONMENT: 'sandbox', PROVIDER_PILOT_ACK: 'internal-testers-only', DIGIO_CLIENT_ID: ID, DIGIO_CLIENT_SECRET: SECRET, PROVIDER_PILOT_EMAIL_DOMAINS: 'bankscart.com' } as any;
    const ok = evaluateKycProviderPilot(pilot, 'qa@bankscart.com');
    check('D.16 pilot: Digio selectable only with the full internal-tester configuration',
      ok.allowed && ok.provider === 'digio'
        && !evaluateKycProviderPilot({ ...pilot, KYC_PROVIDER: 'sandbox' }, 'qa@bankscart.com').allowed
        && !evaluateKycProviderPilot({ ...pilot, DIGIO_CLIENT_SECRET: '' }, 'qa@bankscart.com').allowed
        && !evaluateKycProviderPilot({ ...pilot, APP_ENV: 'production' }, 'qa@bankscart.com').allowed
        && !evaluateKycProviderPilot(pilot, 'customer@gmail.com').allowed, ok);
    check('D.17 default (no KYC_PROVIDER) keeps Digio off', !evaluateKycProviderPilot({ DIGIO_CLIENT_ID: ID, DIGIO_CLIENT_SECRET: SECRET } as any, 'qa@bankscart.com').allowed);

    // ---- Secrets redacted ----
    const red = redactSensitiveText(`DIGIO_CLIENT_SECRET=${SECRET} DIGIO_CLIENT_ID=${ID}`);
    check('D.18 Digio credentials are redacted from logs', !red.includes(SECRET) && !red.includes(ID), red);
  } finally {
    setProviderFetcherForTesting(null);
    setProviderSleepForTesting(null);
    resetProviderCircuitsForTesting();
  }

  console.log(`\n  Phase 65 Digio adapter suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
