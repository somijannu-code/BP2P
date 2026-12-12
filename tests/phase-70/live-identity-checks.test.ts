// Phase 70: live PAN / bank checks at onboarding submit and on the verification dashboard.
// Stubbed Deepvue transport only — no real network calls, synthetic PAN and account numbers.
import { setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';
import { DeepvueClient } from '../../src/lib/kyc/providers/deepvue/deepvue-client';
import { setLiveCheckClientForTesting, liveKycActive, BANK_UNAVAILABLE_MESSAGE, PAN_UNAVAILABLE_MESSAGE } from '../../src/lib/kyc/providers/live-checks';
import { submitTimePanCheck, submitTimeBankCheck, panFailureMessage, bankFailureMessage } from '../../src/lib/onboarding/submit-time-checks';
import { VerificationProviderRegistry } from '../../src/lib/kyc/providers/provider-registry';
import { DeepvuePANProvider, DeepvueBankVerificationProvider } from '../../src/lib/kyc/providers/deepvue-verification-providers';
import { SandboxPANProvider } from '../../src/lib/kyc/providers/sandbox-pan-provider';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const PAN = 'ABCPE1234F'; // synthetic
const ACCOUNT = '123456789012'; // synthetic
const IFSC = 'HDFC0001234';
const cfg = { baseUrl: 'https://production.deepvue.tech', clientId: 'test-id', clientSecret: 'test-secret-xyz', origin: 'bankscart', mode: 'TEST' as const };
const panBody = (over: Record<string, unknown> = {}) => ({
  code: 200, timestamp: 1, transaction_id: 'txn-pan-70',
  data: { pan: PAN, full_name: 'TEST PERSON NAME', status: 'VALID', category: 'Individual', name_information: { pan_name_cleaned: 'Test Person Name' }, ...over },
});
const PILOT_ENV = {
  KYC_PROVIDER: 'deepvue', APP_ENV: 'development', FINANCIAL_ENVIRONMENT: 'sandbox',
  PROVIDER_PILOT_ACK: 'all-participants-live-kyc', PROVIDER_PILOT_EMAIL_DOMAINS: '*',
  DEEPVUE_CLIENT_ID: 'test-id', DEEPVUE_CLIENT_SECRET: 'test-secret-xyz', DEEPVUE_PAN_MODE: 'basic',
};

export async function runPhase70LiveIdentityTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 70: live PAN / bank checks at onboarding submit and on the dashboard');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`70 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const saved = { ...process.env };
  const calls: string[] = [];
  let panResponder: () => Response = () => json(200, panBody());
  let bankResponder: () => Response = () => json(200, { code: 200, data: { account_exists: true, name_at_bank: 'TEST PERSON NAME' } });
  setProviderSleepForTesting(async () => undefined);
  setProviderFetcherForTesting(async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith('/v1/authorize')) return json(200, { access_token: 'tok-70', token_type: 'bearer', expiry: new Date(Date.now() + 86400_000).toISOString() });
    if (u.includes('/v1/verification/panbasic')) return panResponder();
    if (u.includes('/v1/verification/bankaccount')) return bankResponder();
    return json(404, { detail: 'unexpected call' });
  });
  setLiveCheckClientForTesting(() => new DeepvueClient(cfg));

  let reusableRow: any = null;
  const db = {
    query: async (sql: string) => {
      if (sql.includes('FROM auth_users')) return { rows: [{ email: 'tester@example.test' }] };
      if (sql.includes('FROM verification_cases')) return { rows: reusableRow ? [reusableRow] : [] };
      return { rows: [] };
    },
  };
  const panCalls = () => calls.filter((c) => c.includes('/v1/verification/panbasic')).length;
  const bankCalls = () => calls.filter((c) => c.includes('/v1/verification/bankaccount')).length;

  try {
    // ---- Pilot off: simulated adapters, no network ----------------------------------------------
    for (const k of Object.keys(PILOT_ENV)) delete process.env[k];
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    resetProviderCircuitsForTesting(); calls.length = 0;
    const off = await submitTimePanCheck(db, 7001, PAN, 'Test Person Name');
    const offBank = await submitTimeBankCheck(db, 7001, ACCOUNT, IFSC, 'Test Person Name');
    check('70.1 pilot off: simulated PAN and bank adapters, no Deepvue call',
      !off.live && off.providerName === 'NSDL_SANDBOX_ADAPTER' && offBank.providerName === 'IMPS_SANDBOX_ADAPTER' && calls.length === 0,
      { off: off.providerName, bank: offBank.providerName, calls });
    check('70.2 the submit-time PAN result never carries the raw PAN', !JSON.stringify(off.result).includes(PAN) && off.result.pan === off.result.panMasked);

    // ---- Pilot on: Deepvue PAN Basic + penny drop ----------------------------------------------
    Object.assign(process.env, PILOT_ENV);
    check('70.3 pilot decision: live checks apply in sandbox with the pilot configured', liveKycActive('tester@example.test') === true);
    resetProviderCircuitsForTesting(); calls.length = 0;
    const on = await submitTimePanCheck(db, 7001, PAN, 'Test Person Name');
    check('70.4 pilot on: one Deepvue PAN Basic call, name matches → SUCCESS, PROVIDER_CONFIRMED',
      on.live && on.providerName === 'DEEPVUE_PAN' && panCalls() === 1 && on.result.status === 'SUCCESS' && on.result.lifecycleStatus === 'PROVIDER_CONFIRMED',
      { status: on.result.status, panCalls: panCalls(), calls });
    check('70.5 the live PAN result is handed to the identity step (no second billed check) and holds no raw PAN',
      on.prechecked?.status === 'FOUND' && on.prechecked.providerReference.startsWith('DEEPVUE-PILOT:basic:') && !JSON.stringify(on.result).includes(PAN), on.prechecked);

    calls.length = 0;
    const mismatch = await submitTimePanCheck(db, 7001, PAN, 'Someone Else Entirely');
    check('70.6 a different declared name → NAME_MISMATCH with a plain customer message',
      mismatch.result.status === 'NAME_MISMATCH' && /does not match the name on your PAN/.test(panFailureMessage(mismatch.result)) && !!mismatch.result.staffReason, mismatch.result.status);

    reusableRow = { provider_reference: 'DEEPVUE-PILOT:basic:txn-earlier', normalized_result: { panStatus: 'ACTIVE', holderType: 'INDIVIDUAL' }, full_legal_name: 'Test Person Name' };
    calls.length = 0;
    const reused = await submitTimePanCheck(db, 7001, PAN, 'Test Person Name');
    check('70.7 a PAN already verified live for this participant is reused: no new Deepvue call',
      panCalls() === 0 && reused.result.status === 'SUCCESS' && reused.result.providerReference.endsWith(':reused'), { panCalls: panCalls(), ref: reused.result.providerReference });
    reusableRow = null;

    resetProviderCircuitsForTesting(); calls.length = 0;
    const bank = await submitTimeBankCheck(db, 7001, ACCOUNT, IFSC, 'Test Person Name');
    check('70.8 pilot on: Deepvue penny drop; holder name matches → SUCCESS with masked account only',
      bank.providerName === 'DEEPVUE_PENNY_DROP' && bankCalls() === 1 && bank.result.status === 'SUCCESS' && bank.result.accountNumberMasked === 'XXXX-XXXX-9012' && !JSON.stringify(bank.result).includes(ACCOUNT),
      { status: bank.result.status, bankCalls: bankCalls() });

    bankResponder = () => json(200, { code: 200, data: { account_exists: true, name_at_bank: 'ANOTHER HOLDER' } });
    const bankMismatch = await submitTimeBankCheck(db, 7001, ACCOUNT, IFSC, 'Test Person Name');
    check('70.9 bank holder name differs → NAME_MISMATCH', bankMismatch.result.status === 'NAME_MISMATCH' && /account in your own name/.test(bankFailureMessage(bankMismatch.result)), bankMismatch.result.status);

    // ---- Provider refuses (IP allow-list): fail closed, plain message, staff reason ------------
    resetProviderCircuitsForTesting(); calls.length = 0;
    const refuse = () => json(403, { detail: 'IP not whitelisted. Your current IP is 203.0.113.9.', sub_code: 'IP_NOT_ALLOWLISTED' });
    bankResponder = refuse;
    panResponder = refuse;
    const bankDown = await submitTimeBankCheck(db, 7001, ACCOUNT, IFSC, 'Test Person Name');
    check('70.10 IP_NOT_ALLOWLISTED on the penny drop fails closed with the plain bank message and a staff reason',
      bankDown.result.status === 'FAILED' && bankFailureMessage(bankDown.result) === BANK_UNAVAILABLE_MESSAGE && /IP_NOT_ALLOWLISTED/.test(bankDown.result.staffReason || ''),
      { status: bankDown.result.status, reason: bankDown.result.staffReason });
    resetProviderCircuitsForTesting();
    const panDown = await submitTimePanCheck(db, 7001, PAN, 'Test Person Name');
    check('70.11 IP_NOT_ALLOWLISTED on PAN → PROVIDER_UNAVAILABLE, plain PAN message, reason kept in the reference',
      panDown.result.status === 'PROVIDER_UNAVAILABLE' && panFailureMessage(panDown.result) === PAN_UNAVAILABLE_MESSAGE && /IP_NOT_ALLOWLISTED/.test(panDown.result.providerReference) && !panDown.prechecked,
      { status: panDown.result.status, ref: panDown.result.providerReference });

    // ---- Verification dashboard providers -------------------------------------------------------
    VerificationProviderRegistry.resetDefaults();
    const livePan = VerificationProviderRegistry.getPANProvider({ live: true, participantId: 7001, db });
    const liveBank = VerificationProviderRegistry.getBankProvider({ live: true, participantId: 7001 });
    const simPan = VerificationProviderRegistry.getPANProvider({ live: false });
    check('70.12 dashboard: live → Deepvue PAN and penny-drop providers; not live → sandbox provider',
      livePan instanceof DeepvuePANProvider && liveBank instanceof DeepvueBankVerificationProvider && simPan instanceof SandboxPANProvider);
    resetProviderCircuitsForTesting();
    panResponder = () => json(200, panBody());
    const dashPan = await livePan.verifyPAN({ pan: PAN, declaredName: 'Test Person Name' });
    check('70.13 dashboard live PAN result is marked as a real check (isSimulated false) with masked PAN',
      dashPan.status === 'SUCCESS' && dashPan.isSimulated === false && dashPan.panMasked !== PAN && !JSON.stringify(dashPan).includes(PAN), { status: dashPan.status, sim: dashPan.isSimulated });
    const mock = new SandboxPANProvider();
    VerificationProviderRegistry.setMockProviders({ pan: mock });
    check('70.14 an injected test provider always wins over live selection', VerificationProviderRegistry.getPANProvider({ live: true }) === mock);
    VerificationProviderRegistry.resetDefaults();

    // ---- Never live outside the sandbox financial environment -----------------------------------
    process.env.FINANCIAL_ENVIRONMENT = 'production';
    check('70.15 not live when the financial environment is not sandbox', liveKycActive('tester@example.test') === false);
  } catch (e: any) {
    errors.push(`70 suite crashed: ${String(e?.message || e).slice(0, 300)}`);
    console.log(`  ✗ suite crashed: ${e?.message}`);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    setProviderFetcherForTesting(null);
    setProviderSleepForTesting(null);
    setLiveCheckClientForTesting(null);
    resetProviderCircuitsForTesting();
    VerificationProviderRegistry.resetDefaults();
  }

  console.log(`\n  Phase 70 live identity checks: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
