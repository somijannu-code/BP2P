// Phase 65Z: Deepvue PAN Basic mapping (docs.deepvue.ai) + pilot-only routing of the identity provider.
// Stubbed transport only — no real network calls, no real PAN.
import { setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';
import { DeepvueClient } from '../../src/lib/kyc/providers/deepvue/deepvue-client';
import { DeepvueIdentityProvider } from '../../src/lib/kyc/identity/deepvue-identity-provider';
import { getIdentityProvider } from '../../src/lib/kyc/identity/provider-registry';
import { SandboxIdentityProvider } from '../../src/lib/kyc/identity/sandbox-identity-provider';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const PAN = 'ABCPE1234F'; // synthetic
const cfg = { baseUrl: 'https://production.deepvue.tech', clientId: 'test-id', clientSecret: 'test-secret-xyz', origin: 'bankscart', mode: 'TEST' as const };
const panBody = (over: Record<string, unknown> = {}) => ({
  code: 200, timestamp: 1, transaction_id: 'txn-pan-1',
  data: { '@entity': 'pan', pan: PAN, full_name: 'TEST PERSON NAME', status: 'VALID', category: 'Individual', name_information: { pan_name_cleaned: 'Test Person Name' }, ...over },
});

export async function runPhase65DeepvuePanAndPilotTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65Z: Deepvue PAN Basic mapping + pilot-only identity provider routing');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65Z ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const sleeps: number[] = [];
  setProviderSleepForTesting(async (ms) => { sleeps.push(ms); });
  const calls: { url: string; init: any }[] = [];
  let panResponder: (n: number) => Response = () => json(200, panBody());
  let panN = 0;
  setProviderFetcherForTesting(async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/v1/authorize')) return json(200, { access_token: 'tok-abc', token_type: 'bearer', expiry: new Date(Date.now() + 86400_000).toISOString() });
    panN++;
    return panResponder(panN);
  });
  const saved = { ...process.env };
  try {
    resetProviderCircuitsForTesting();
    const dv = new DeepvueClient(cfg);
    const r1 = await dv.verifyPan({ pan: PAN, consentRecorded: true, participantId: '7' });
    const panCall = calls.find((c) => c.url.includes('/v1/verification/panbasic'));
    const u = panCall ? new URL(panCall.url) : null;
    const h = panCall?.init?.headers || {};
    check('65Z.1 calls GET /v1/verification/panbasic?pan_number=… with Bearer token and x-api-key',
      !!u && u.searchParams.get('pan_number') === PAN && panCall!.init.method === 'GET' && h.Authorization === 'Bearer tok-abc' && h['x-api-key'] === cfg.clientSecret, { url: panCall?.url, h: Object.keys(h) });
    check('65Z.2 VALID / Individual maps to valid, INDIVIDUAL, cleaned name, last-4 only',
      r1.valid === true && r1.holderType === 'INDIVIDUAL' && r1.nameOnPan === 'Test Person Name' && r1.panLast4 === '234F' && r1.providerTransactionId === 'txn-pan-1', r1);
    check('65Z.3 the result never contains the full PAN', !JSON.stringify(r1).includes(PAN));

    panResponder = () => json(200, panBody({ status: 'INVALID', category: 'Company' }));
    const r2 = await dv.verifyPan({ pan: PAN, consentRecorded: true });
    check('65Z.4 a non-VALID status is not treated as operative; company → NON_INDIVIDUAL', r2.valid === false && r2.statusCode === 'INVALID' && r2.holderType === 'NON_INDIVIDUAL', r2);

    panResponder = () => json(200, panBody({ pan: 'ZZZZZ9999Z' }));
    let e5: any; try { await dv.verifyPan({ pan: PAN, consentRecorded: true }); } catch (e) { e5 = e; }
    check('65Z.5 a response for a different PAN is rejected', e5?.code === 'DEEPVUE_BAD_RESPONSE', e5?.code);

    resetProviderCircuitsForTesting(); sleeps.length = 0; panN = 0;
    panResponder = (n) => (n === 1 ? json(503, { detail: 'Source Unavailable' }) : json(200, panBody()));
    const r6 = await dv.verifyPan({ pan: PAN, consentRecorded: true });
    check('65Z.6 an unbilled 503 is retried, and Deepvue backoff starts at 1 s (rate-limit docs)', r6.valid === true && sleeps.length === 1 && sleeps[0] >= 1000 && sleeps[0] < 1300, { sleeps });

    resetProviderCircuitsForTesting(); panN = 0;
    panResponder = () => json(400, { detail: 'Insufficient balance', sub_code: 'INSUFFICIENT_BALANCE' });
    let e7: any; try { await dv.verifyPan({ pan: PAN, consentRecorded: true }); } catch (e) { e7 = e; }
    check('65Z.7 INSUFFICIENT_BALANCE is never retried (docs: top up first)', panN === 1 && e7?.subCode === 'INSUFFICIENT_BALANCE', { panN, sub: e7?.subCode });

    // Identity provider wrapper
    resetProviderCircuitsForTesting(); panN = 0;
    panResponder = () => json(200, panBody());
    const idp = new DeepvueIdentityProvider(new DeepvueClient(cfg), 7);
    const p8 = await idp.verifyPanDetailed(PAN);
    check('65Z.8 provider maps VALID to FOUND/ACTIVE with a DEEPVUE-PILOT reference and no DOB or Aadhaar link',
      p8.status === 'FOUND' && p8.panStatus === 'ACTIVE' && p8.holderType === 'INDIVIDUAL' && p8.providerReference === 'DEEPVUE-PILOT:txn-pan-1' && p8.dateOfBirth === undefined && p8.aadhaarSeeded === undefined && p8.mode === 'SANDBOX', p8);
    resetProviderCircuitsForTesting();
    panResponder = () => json(500, { detail: 'boom' });
    const p9 = await idp.verifyPanDetailed(PAN);
    check('65Z.9 provider failure fails closed as UNAVAILABLE', p9.status === 'UNAVAILABLE' && p9.providerReference.startsWith('DEEPVUE-PILOT:'), p9);
    const a10 = await idp.fetchAadhaarEDocument({ pan: PAN, consentGranted: true });
    const a10b = await idp.fetchAadhaarEDocument({ pan: PAN, consentGranted: false });
    const f10 = await idp.matchFace();
    check('65Z.10 Aadhaar e-document and face match stay UNAVAILABLE until the DigiLocker/selfie screens exist',
      a10.status === 'UNAVAILABLE' && a10b.status === 'CONSENT_DECLINED' && f10.status === 'UNAVAILABLE', { a10, a10b, f10 });

    // Routing
    Object.assign(process.env, {
      FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'staging', KYC_PROVIDER: '', PROVIDER_PILOT_ACK: '',
      DEEPVUE_CLIENT_ID: 'test-id', DEEPVUE_CLIENT_SECRET: 'test-secret-xyz', PROVIDER_PILOT_EMAIL_DOMAINS: 'bankscart.test',
    });
    const g1 = getIdentityProvider({ participantId: 7, participantEmail: 'tester@bankscart.test' });
    check('65Z.11 without KYC_PROVIDER / pilot ack everyone gets the sandbox provider', g1 instanceof SandboxIdentityProvider);
    process.env.KYC_PROVIDER = 'deepvue'; process.env.PROVIDER_PILOT_ACK = 'internal-testers-only';
    const g2 = getIdentityProvider({ participantId: 7, participantEmail: 'tester@bankscart.test' });
    const g3 = getIdentityProvider({ participantId: 8, participantEmail: 'customer@gmail.com' });
    const g4 = getIdentityProvider({ participantId: 9 });
    check('65Z.12 with the pilot fully enabled only internal testers get Deepvue; customers and unknown emails stay on sandbox',
      g2 instanceof DeepvueIdentityProvider && g3 instanceof SandboxIdentityProvider && g4 instanceof SandboxIdentityProvider);
    process.env.FINANCIAL_ENVIRONMENT = 'production';
    let e13: any; try { getIdentityProvider({ participantEmail: 'tester@bankscart.test' }); } catch (e) { e13 = e; }
    check('65Z.13 production never uses the pilot path (fails closed)', !!e13 && !(e13 instanceof DeepvueIdentityProvider));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    setProviderFetcherForTesting(null);
    setProviderSleepForTesting(null);
    resetProviderCircuitsForTesting();
  }
  console.log(`\n  Phase 65Z suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
