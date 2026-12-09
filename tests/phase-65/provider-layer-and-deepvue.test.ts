// Phase 65: vendor-neutral provider-call layer, Deepvue adapter (documented contracts, simulated
// transport — no live calls, no cost), real-provider pilot guard, smoke-script masking.
import { PostgresConnectionManager } from '../../src/db/client';
import { callProvider, setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';
import { DeepvueClient, deepvueConfigFromEnv } from '../../src/lib/kyc/providers/deepvue/deepvue-client';
import { evaluateKycProviderPilot } from '../../src/lib/kyc/providers/provider-pilot';
import { responseShape as shapeOf } from '../../src/lib/providers/response-shape';
import { redactSensitiveText } from '../../src/lib/security/secret-redactor';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const BASE = 'https://production.deepvue.tech';
const SECRET = 'test-client-secret-value-123';

export async function runPhase65ProviderTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65: Provider-Call Layer, Deepvue Adapter (simulated), Pilot Guard');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const db = await PostgresConnectionManager.getClient();
  setProviderSleepForTesting(async () => {});
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const err = async (p: Promise<unknown>) => { try { await p; return null; } catch (e: any) { return e; } };

  try {
    // ---------------- Provider-call layer ----------------
    resetProviderCircuitsForTesting();
    let n = 0;
    setProviderFetcherForTesting(async (url, init) => { calls.push({ url, init }); n++; return n === 1 ? json(503, { detail: 'Service Unavailable' }) : json(200, { transaction_id: 'abc123', sub_code: 'SUCCESS', data: {} }); });
    const r1 = await callProvider({ provider: 'TESTPROV', operation: 'IDEMPOTENT_OP', method: 'GET', url: 'https://example.test/x?pan=ABCDE1234F', idempotent: true, mode: 'TEST', participantId: '42' });
    check('65.1 idempotent call is retried after a 503 and then succeeds', r1.status === 200 && r1.attempts === 2 && n === 2, { attempts: r1.attempts, n });
    const row = (await db.query(`SELECT * FROM provider_call_log WHERE provider = 'TESTPROV' AND operation = 'IDEMPOTENT_OP' ORDER BY id DESC LIMIT 1;`)).rows[0];
    check('65.2 call log row records outcome/latency/transaction id and no URL, query or body', row?.outcome === 'SUCCESS' && row?.provider_transaction_id === 'abc123' && Number(row?.attempts) === 2 && !JSON.stringify(row).includes('ABCDE1234F') && !JSON.stringify(row).includes('example.test'), row);

    n = 0;
    setProviderFetcherForTesting(async () => { n++; return json(503, { detail: 'Service Unavailable' }); });
    const e2: any = await err(callProvider({ provider: 'TESTPROV', operation: 'BILLED_OP', method: 'POST', url: 'https://example.test/y', idempotent: false, mode: 'TEST' }));
    check('65.3 non-idempotent (billed/side-effect) call is never repeated', n === 1 && e2?.code === 'PROVIDER_HTTP_ERROR' && e2?.httpStatus === 503, { n, code: e2?.code });

    n = 0;
    setProviderFetcherForTesting(async () => { n++; return json(422, { detail: [{ msg: 'bad' }] }); });
    const e3: any = await err(callProvider({ provider: 'TESTPROV', operation: 'VALIDATION_OP', method: 'GET', url: 'https://example.test/z', idempotent: true, mode: 'TEST' }));
    check('65.4 client errors (4xx) are not retried even when idempotent', n === 1 && e3?.httpStatus === 422 && e3?.retryable === false, { n });

    setProviderFetcherForTesting((_u, init) => new Promise((_res, rej) => { init.signal?.addEventListener('abort', () => { const a: any = new Error('aborted'); a.name = 'AbortError'; rej(a); }); }));
    const e4: any = await err(callProvider({ provider: 'TESTPROV', operation: 'SLOW_OP', method: 'POST', url: 'https://example.test/slow', idempotent: false, mode: 'TEST', timeoutMs: 30 }));
    check('65.5 hard timeout raises PROVIDER_TIMEOUT', e4?.code === 'PROVIDER_TIMEOUT', e4?.message);

    resetProviderCircuitsForTesting();
    n = 0;
    setProviderFetcherForTesting(async () => { n++; return json(500, { detail: 'Internal Server Error' }); });
    for (let i = 0; i < 5; i++) await err(callProvider({ provider: 'TESTPROV', operation: 'FLAKY_OP', method: 'POST', url: 'https://example.test/f', idempotent: false, mode: 'TEST' }));
    const before = n;
    const e6: any = await err(callProvider({ provider: 'TESTPROV', operation: 'FLAKY_OP', method: 'POST', url: 'https://example.test/f', idempotent: false, mode: 'TEST' }));
    check('65.6 circuit opens after 5 consecutive failures; the next call is not sent', before === 5 && n === 5 && e6?.code === 'PROVIDER_CIRCUIT_OPEN', { before, n, code: e6?.code });
    check('65.7 provider errors never echo URLs, query strings or secrets', [e2, e3, e4, e6].every((e) => e && !/example\.test|ABCDE1234F|secret/i.test(String(e.message))));

    // ---------------- Deepvue adapter (documented responses) ----------------
    resetProviderCircuitsForTesting();
    calls.length = 0;
    const responses: Record<string, (init: RequestInit) => Response> = {
      '/v1/authorize': () => json(200, { access_token: 'eyJtestaccesstoken', token_type: 'bearer', expiry: new Date(Date.now() + 86400e3).toISOString() }),
      '/v1/name-match': () => json(200, { code: 200, transaction_id: 'nm1', sub_code: 'SUCCESS', data: { cleaned_name1: 'A', cleaned_name2: 'B', score: 92, tokenwise_match: [] } }),
      '/v1/kyc/digilocker/initiate-session': () => json(201, { code: 201, timestamp: 1738305237960, transaction_id: '0c8c7833678e412f9fec77dbe0494562', data: { authorization_url: 'https://production.deepvue.tech/v1/kyc/digilocker/digilocker-redirect?state=0c8c7833678e412f9fec77dbe0494562' } }),
      '/v1/kyc/digilocker/access-token': () => json(200, { code: 200, transaction_id: 't2', sub_code: 'SUCCESS', data: { expires_in: 3600, eaadhaar: true } }),
      '/v1/kyc/digilocker/eaadhaar': () => json(200, { code: 200, transaction_id: 't3', sub_code: 'SUCCESS', message: 'ok', data: { masked_uid: 'XXXX-XXXX-0120', proof_of_identity: { dob: '1985-06-15', gender: 'M', name: 'RAHUL KUMAR SHARMA' }, proof_of_address: { district: 'Pune', state: 'Maharashtra', pincode: '411001', house: '12', street: 'MG Road' }, photo: Buffer.alloc(300, 7).toString('base64') } }),
      '/v1/facematch': () => json(200, { code: null, timestamp: 1710444590759, transaction_id: 'a73af0b7accc4c3fbaa3dd2dc2cab550', sub_code: 'SUCCESS', message: 'string', data: { match: true, confidence: null } }),
      '/v1/liveness-check': () => json(200, { code: 200, timestamp: null, transaction_id: 'a73a', sub_code: 'SUCCESS', message: 'Request processed successfully', data: { is_live: true, score: null } }),
      '/v1/verification/bankaccount': () => json(200, { code: 200, transaction_id: 'b1', data: { message: 'Bank Account details verified successfully.', account_exists: true, name_at_bank: 'RAHUL KUMAR SHARMA', utr: '1234', amount_deposited: '1' } }),
    };
    setProviderFetcherForTesting(async (url, init) => { calls.push({ url, init }); const f = responses[new URL(url).pathname]; return f ? f(init) : json(404, { detail: 'Not Found' }); });
    const cfg = deepvueConfigFromEnv({ DEEPVUE_CLIENT_ID: 'cid', DEEPVUE_CLIENT_SECRET: SECRET } as any, 'TEST');
    const dv = new DeepvueClient(cfg);

    await dv.nameMatch({ name1: 'A', name2: 'B' });
    const nm = await dv.nameMatch({ name1: 'A', name2: 'B' });
    const auths = calls.filter((c) => c.url.endsWith('/v1/authorize'));
    const authBody = auths[0]?.init.body as FormData;
    check('65.8 authorize uses form client_id/client_secret; token cached across calls', auths.length === 1 && authBody?.get('client_id') === 'cid' && authBody?.get('client_secret') === SECRET && nm.score === 92, { authorizeCalls: auths.length });
    const nmCall = calls.find((c) => c.url.includes('/v1/name-match'));
    const h = nmCall?.init.headers as Record<string, string>;
    check('65.9 authenticated calls send Bearer token, x-api-key and X-Deepvue-Origin', h?.Authorization === 'Bearer eyJtestaccesstoken' && h?.['x-api-key'] === SECRET && h?.['X-Deepvue-Origin'] === 'bankscart');

    const noConsent: any = await err(dv.startDigiLockerSession({ redirectUrl: 'https://app.test/cb', consentRecorded: false }));
    check('65.10 DigiLocker session refused unless customer consent is recorded (no call made)', noConsent?.code === 'CONSENT_NOT_RECORDED' && !calls.some((c) => c.url.includes('initiate-session')));
    const sess = await dv.startDigiLockerSession({ redirectUrl: 'https://app.test/cb', consentRecorded: true });
    const sessBody = JSON.parse(String(calls.find((c) => c.url.includes('initiate-session'))?.init.body));
    check('65.11 DigiLocker session returns the authorization URL and requests Aadhaar only', sess.providerTransactionId === '0c8c7833678e412f9fec77dbe0494562' && sess.authorizationUrl.startsWith('https://production.deepvue.tech/') && sessBody.consent === 'Y' && JSON.stringify(sessBody.doc_types) === '["aadhaar"]');

    const saved = responses['/v1/kyc/digilocker/initiate-session'];
    responses['/v1/kyc/digilocker/initiate-session'] = () => json(201, { transaction_id: 'x1', data: { authorization_url: 'https://evil.example/phish' } });
    const tampered: any = await err(dv.startDigiLockerSession({ redirectUrl: 'https://app.test/cb', consentRecorded: true }));
    responses['/v1/kyc/digilocker/initiate-session'] = saved;
    check('65.12 an authorization URL outside https://*.deepvue.tech is rejected (no open redirect)', tampered?.code === 'DEEPVUE_BAD_RESPONSE', tampered?.code);

    const at = await dv.completeDigiLockerAuthorization({ providerTransactionId: sess.providerTransactionId, digilockerCode: 'code123', consentRecorded: true });
    const atBody = JSON.parse(String(calls.find((c) => c.url.includes('access-token'))?.init.body));
    check('65.13 authorization completes with initial_deepvue_transaction_id + digilocker_code', at.eaadhaarAvailable === true && atBody.initial_deepvue_transaction_id === sess.providerTransactionId && atBody.digilocker_code === 'code123');

    const ea = await dv.fetchEAadhaar({ providerTransactionId: sess.providerTransactionId, consentRecorded: true });
    check('65.14 e-Aadhaar parsed: last 4 only, DOB, gender, district/state, photo bytes; signature never asserted',
      ea.aadhaarLast4 === '0120' && ea.dateOfBirth === '1985-06-15' && ea.gender === 'MALE' && ea.district === 'Pune' && ea.state === 'Maharashtra' && (ea.photo?.length || 0) === 300 && ea.issuerSignatureValidated === false && !JSON.stringify({ ...ea, photo: undefined }).includes('XXXX'), { ...ea, photo: ea.photo?.length });

    const fm = await dv.faceMatch({ imageA: Buffer.alloc(10, 1), imageB: Buffer.alloc(10, 2) });
    const fmForm = calls.find((c) => c.url.includes('/v1/facematch'))?.init.body as FormData;
    responses['/v1/facematch'] = () => json(200, { sub_code: 'NO_FACE_FOUND', message: 'Unable to detect face' });
    const fm2 = await dv.faceMatch({ imageA: Buffer.alloc(10, 1), imageB: Buffer.alloc(10, 2) });
    check('65.15 face match: multipart file_a/file_b; MATCH and NO_FACE handled', fm.status === 'MATCH' && fmForm?.has('file_a') && fmForm?.has('file_b') && fm2.status === 'NO_FACE');

    const lv = await dv.liveness({ image: Buffer.alloc(20, 3) });
    responses['/v1/liveness-check'] = () => json(200, { sub_code: 'FACE_NOT_DETECTED', message: 'Face Not Detected' });
    const lv2 = await dv.liveness({ image: Buffer.alloc(20, 3) });
    check('65.16 liveness: is_live → LIVE; FACE_NOT_DETECTED → NO_FACE', lv.status === 'LIVE' && lv2.status === 'NO_FACE');

    const bank = await dv.verifyBankAccount({ accountNumber: '50100012345678', ifsc: 'HDFC0000123', consentRecorded: true });
    const badIfsc: any = await err(dv.verifyBankAccount({ accountNumber: '50100012345678', ifsc: 'BAD', consentRecorded: true }));
    const bankCalls = calls.filter((c) => c.url.includes('/v1/verification/bankaccount')).length;
    check('65.17 penny drop: VERIFIED with name at bank; malformed IFSC refused before any billed call', bank.status === 'VERIFIED' && bank.nameAtBank === 'RAHUL KUMAR SHARMA' && badIfsc?.code === 'INVALID_INPUT' && bankCalls === 1);
    responses['/v1/verification/bankaccount'] = () => json(503, { detail: 'Service Unavailable' });
    await err(dv.verifyBankAccount({ accountNumber: '50100012345678', ifsc: 'HDFC0000123', consentRecorded: true }));
    check('65.18 penny drop (deposits money, billed) is never retried', calls.filter((c) => c.url.includes('/v1/verification/bankaccount')).length === 2);

    const pan: any = await err(dv.verifyPan({ pan: 'ABCDE1234F', consentRecorded: false }));
    check('65.19 PAN lookup refuses to run without recorded consent', pan?.code === 'CONSENT_NOT_RECORDED');

    const badBase: any = await err(Promise.resolve().then(() => deepvueConfigFromEnv({ DEEPVUE_CLIENT_ID: 'a', DEEPVUE_CLIENT_SECRET: 'b', DEEPVUE_BASE_URL: 'https://evil.example' } as any)));
    const badOrigin: any = await err(Promise.resolve().then(() => deepvueConfigFromEnv({ DEEPVUE_CLIENT_ID: 'a', DEEPVUE_CLIENT_SECRET: 'b', DEEPVUE_ORIGIN: 'Bad Origin!' } as any)));
    const noCreds: any = await err(Promise.resolve().then(() => deepvueConfigFromEnv({} as any)));
    check('65.20 config refuses non-deepvue hosts, invalid origin labels and missing credentials', badBase?.code === 'DEEPVUE_BAD_BASE_URL' && badOrigin?.code === 'DEEPVUE_BAD_ORIGIN' && noCreds?.code === 'DEEPVUE_NOT_CONFIGURED');

    // ---------------- Pilot guard ----------------
    const pilotEnv: any = { KYC_PROVIDER: 'deepvue', APP_ENV: 'staging', FINANCIAL_ENVIRONMENT: 'sandbox', PROVIDER_PILOT_ACK: 'internal-testers-only', DEEPVUE_CLIENT_ID: 'a', DEEPVUE_CLIENT_SECRET: 'b', PROVIDER_PILOT_EMAIL_DOMAINS: 'bankscart.com' };
    check('65.21 pilot allowed only for an internal tester with the full pilot configuration', evaluateKycProviderPilot(pilotEnv, 'qa.tester@bankscart.com').allowed === true);
    check('65.22 pilot refused for customers outside the tester domains', evaluateKycProviderPilot(pilotEnv, 'customer@gmail.com').allowed === false && evaluateKycProviderPilot(pilotEnv, 'x@evilbankscart.com').allowed === false);
    check('65.23 pilot refused in production, outside sandbox, without acknowledgement, or by default',
      !evaluateKycProviderPilot({ ...pilotEnv, APP_ENV: 'production' }, 'qa@bankscart.com').allowed &&
      !evaluateKycProviderPilot({ ...pilotEnv, FINANCIAL_ENVIRONMENT: 'production' }, 'qa@bankscart.com').allowed &&
      !evaluateKycProviderPilot({ ...pilotEnv, PROVIDER_PILOT_ACK: '' }, 'qa@bankscart.com').allowed &&
      !evaluateKycProviderPilot({} as any, 'qa@bankscart.com').allowed);

    // ---------------- Smoke-script masking & redaction ----------------
    const shape: any = shapeOf({ code: 200, sub_code: 'SUCCESS', data: { full_name: 'RAHUL KUMAR SHARMA', pan: 'ABCPS1234D', status: 'VALID', aadhaar_seeding_status: 'Y', dob: '1985-06-15', category: 'Individual', masked_aadhaar: 'XXXXXXXX1234' } });
    const s = JSON.stringify(shape);
    check('65.24 smoke output shows status-type values but masks names, PAN, DOB and number-like values',
      shape.sub_code === 'SUCCESS' && shape.data.status === 'VALID' && shape.data.category === 'Individual' && !s.includes('RAHUL') && !s.includes('ABCPS1234D') && !s.includes('1985') && !s.includes('1234'), s);
    check('65.25 secret redactor masks Deepvue credentials in logs', !redactSensitiveText(`DEEPVUE_CLIENT_SECRET=${SECRET}`).includes(SECRET));
  } catch (e: any) {
    check('65.x unexpected error', false, String(e?.message || e));
  } finally {
    setProviderFetcherForTesting(null);
    setProviderSleepForTesting(null);
    resetProviderCircuitsForTesting();
  }
  console.log(`\n  Phase 65 provider suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
