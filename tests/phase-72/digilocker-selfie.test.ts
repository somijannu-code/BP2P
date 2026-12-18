// Phase 72: Aadhaar via DigiLocker + selfie liveness / face match (Deepvue pilot).
// Stubbed Deepvue transport only (setProviderFetcherForTesting) — no real network calls, synthetic data only.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';
import { DeepvueClient } from '../../src/lib/kyc/providers/deepvue/deepvue-client';
import { DeepvueIdentityProvider } from '../../src/lib/kyc/identity/deepvue-identity-provider';
import { IdentityVerificationService } from '../../src/lib/kyc/identity/identity-verification-service';
import {
  setIdentityDocsClientForTesting, digilockerAvailability, digilockerReturnBase, startDigiLocker, completeDigiLocker,
  runSelfieCheck, selfieCheckFor, identityDocChecksForStaff, latestRetrievedAadhaar, CHECK_UNAVAILABLE_MESSAGE, SELFIE_MAX_BYTES,
} from '../../src/lib/kyc/identity/digilocker-selfie-service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const cfg = { baseUrl: 'https://production.deepvue.tech', clientId: 'test-id', clientSecret: 'test-secret-xyz', origin: 'bankscart', mode: 'TEST' as const };
const PILOT_ENV: Record<string, string> = {
  KYC_PROVIDER: 'deepvue', APP_ENV: 'development', FINANCIAL_ENVIRONMENT: 'sandbox',
  PROVIDER_PILOT_ACK: 'all-participants-live-kyc', PROVIDER_PILOT_EMAIL_DOMAINS: '*',
  DEEPVUE_CLIENT_ID: 'test-id', DEEPVUE_CLIENT_SECRET: 'test-secret-xyz', DEEPVUE_PAN_MODE: 'basic',
  APP_BASE_URL: 'https://app.example.test',
};
const FULL_UID_SYNTHETIC = '999988887777'; // synthetic; must never be stored
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(400)]);
const AADHAAR_PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(300)]);
const ROOT = path.join(__dirname, '../..');
const src = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export async function runPhase72IdentityTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 72: Aadhaar via DigiLocker + selfie liveness / face match');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`72 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const rejects = async (fn: () => Promise<unknown>, prefix: string) => {
    try { await fn(); return false; } catch (e) { return String((e as Error).message).startsWith(prefix); }
  };

  const saved = { ...process.env };
  const calls: string[] = [];
  let lastRedirect = '';
  let initiate: () => Response = () => json(200, { code: 200, transaction_id: 'dl-txn-1', data: { authorization_url: 'https://digilocker.deepvue.tech/auth?x=1' } });
  let accessToken: () => Response = () => json(200, { code: 200, data: { eaadhaar: 'Y' } });
  const eaadhaar: () => Response = () => json(200, {
    code: 200,
    data: {
      masked_uid: 'xxxxxxxx7777', uid: FULL_UID_SYNTHETIC,
      proof_of_identity: { name: 'Test Person Name', dob: '15-08-1990', gender: 'M' },
      proof_of_address: { district: 'Test District', state: 'Test State', pincode: '400001' },
      photo: AADHAAR_PHOTO.toString('base64'),
    },
  });
  let liveness: () => Response = () => json(200, { code: 200, data: { is_live: true, score: 0.95 } });
  let facematch: () => Response = () => json(200, { code: 200, data: { match: true, confidence: 0.92 } });
  const refuse = () => json(403, { detail: 'IP not whitelisted. Your current IP is 203.0.113.9.', sub_code: 'IP_NOT_ALLOWLISTED' });

  setProviderSleepForTesting(async () => undefined);
  setProviderFetcherForTesting(async (url, init) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith('/v1/authorize')) return json(200, { access_token: 'tok-72', token_type: 'bearer', expiry: new Date(Date.now() + 86400_000).toISOString() });
    if (u.includes('/v1/kyc/digilocker/initiate-session')) {
      try { lastRedirect = JSON.parse(String(init?.body || '{}')).redirect_url || ''; } catch { lastRedirect = ''; }
      return initiate();
    }
    if (u.includes('/v1/kyc/digilocker/access-token')) return accessToken();
    if (u.includes('/v1/kyc/digilocker/eaadhaar')) return eaadhaar();
    if (u.includes('/v1/liveness-check')) return liveness();
    if (u.includes('/v1/facematch')) return facematch();
    return json(404, { detail: 'unexpected call' });
  });
  setIdentityDocsClientForTesting(() => new DeepvueClient(cfg));
  const stateFrom = (redirect: string) => new URL(redirect).searchParams.get('ref') || '';

  try {
    const db = await PostgresConnectionManager.getClient(true);
    const tag = crypto.randomBytes(4).toString('hex');
    const mk = async (n: number) => {
      const p = await db.query(
        `INSERT INTO participants (id, participant_type, mobile_number, email, status)
         VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), 'BORROWER', $1, $2, 'PENDING_VERIFICATION') RETURNING id;`,
        [`9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p72.${n}.${tag}@sandbox.test`]
      );
      const pid = Number(p.rows[0].id);
      const a = await db.query(
        `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
         VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM auth_users), $1, 'h', 's', 'BORROWER', $2, TRUE, 'ACTIVE') RETURNING id;`,
        [`p72.${n}.${tag}@sandbox.test`, pid]
      );
      return { pid, uid: Number(a.rows[0].id) };
    };
    const A = await mk(1);
    const B = await mk(2);

    // ---- Availability gate -----------------------------------------------------------------------
    for (const k of Object.keys(PILOT_ENV)) delete process.env[k];
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    const off = await digilockerAvailability(A.pid);
    check('72.1 pilot off → DigiLocker not offered', off.available === false);
    Object.assign(process.env, PILOT_ENV, { APP_BASE_URL: 'http://localhost:3000' });
    const http = await digilockerAvailability(A.pid);
    check('72.2 pilot on but APP_BASE_URL not https → not offered', http.available === false && digilockerReturnBase() === null);
    process.env.APP_BASE_URL = PILOT_ENV.APP_BASE_URL;
    const on = await digilockerAvailability(A.pid);
    check('72.3 pilot on + https APP_BASE_URL → offered', on.available === true, on);
    check('72.4 no Deepvue call made just to check availability', calls.length === 0, calls);
    check('72.5 pilot off: start is refused (today\'s behaviour unchanged)',
      await (async () => { delete process.env.KYC_PROVIDER; const r = await rejects(() => startDigiLocker({ participantId: A.pid, authUserId: A.uid }), 'DIGILOCKER_UNAVAILABLE'); process.env.KYC_PROVIDER = 'deepvue'; return r; })());

    // ---- Start / complete: single use, bound to the login, short expiry ----------------------------
    resetProviderCircuitsForTesting();
    const s1 = await startDigiLocker({ participantId: A.pid, authUserId: A.uid });
    const state1 = stateFrom(lastRedirect);
    check('72.6 start returns the Deepvue authorization URL; return URL is https …/onboarding/digilocker/callback?ref=',
      s1.authorizationUrl.startsWith('https://digilocker.deepvue.tech/') && lastRedirect.startsWith('https://app.example.test/onboarding/digilocker/callback?ref=') && state1.length >= 32, lastRedirect);
    const row1 = (await db.query(`SELECT state_sha256, expires_at, status FROM identity_digilocker_sessions WHERE participant_id = $1 ORDER BY created_at DESC LIMIT 1;`, [A.pid])).rows[0];
    const mins = (new Date(row1.expires_at).getTime() - Date.now()) / 60000;
    check('72.7 only a hash of the state is stored; session expires in ~15 minutes',
      row1.state_sha256 !== state1 && row1.state_sha256 === crypto.createHash('sha256').update(state1).digest('hex') && mins > 13 && mins <= 15.5 && row1.status === 'INITIATED', { mins });
    check('72.8 another participant cannot use the state',
      await rejects(() => completeDigiLocker({ participantId: B.pid, authUserId: B.uid, state: state1, code: 'dl-code' }), 'DIGILOCKER_SESSION_INVALID'));
    check('72.9 same participant, different login cannot use the state',
      await rejects(() => completeDigiLocker({ participantId: A.pid, authUserId: B.uid, state: state1, code: 'dl-code' }), 'DIGILOCKER_SESSION_INVALID'));
    const done = await completeDigiLocker({ participantId: A.pid, authUserId: A.uid, state: state1, code: 'dl-code' });
    check('72.10 correct login completes → RETRIEVED, last 4 only', done.status === 'RETRIEVED' && done.aadhaarLast4 === '7777', done);
    check('72.11 the state is single use',
      await rejects(() => completeDigiLocker({ participantId: A.pid, authUserId: A.uid, state: state1, code: 'dl-code' }), 'DIGILOCKER_SESSION_INVALID'));
    const stored = (await db.query(`SELECT * FROM identity_digilocker_sessions WHERE participant_id = $1 AND status = 'RETRIEVED';`, [A.pid])).rows[0];
    const { photo_encrypted: _enc, ...plainCols } = stored;
    const storedJson = JSON.stringify(plainCols) + String(_enc);
    check('72.12 never stores a full Aadhaar number; keeps name, DOB, gender, address summary',
      !storedJson.includes(FULL_UID_SYNTHETIC) && !/\d{12}/.test(String(plainCols.aadhaar_last4) + (plainCols.full_name || '') + (plainCols.address_summary || '')) && stored.aadhaar_last4 === '7777'
        && stored.full_name === 'Test Person Name' && stored.gender === 'MALE' && /400001/.test(stored.address_summary || ''), { gender: stored.gender });
    check('72.13 Aadhaar photo is encrypted at rest (no raw base64), with a hash and a purge time',
      !!stored.photo_encrypted && !String(stored.photo_encrypted).includes(AADHAAR_PHOTO.toString('base64').slice(0, 40))
        && stored.photo_sha256 === crypto.createHash('sha256').update(AADHAAR_PHOTO).digest('hex') && !!stored.photo_purge_after);
    const latest = await latestRetrievedAadhaar(A.pid);
    check('72.14 latest retrieved Aadhaar is available to the decision engine', latest?.aadhaarLast4 === '7777' && latest?.dateOfBirth === '1990-08-15', latest);

    // Expired state
    const sExp = await startDigiLocker({ participantId: B.pid, authUserId: B.uid });
    void sExp;
    const stateExp = stateFrom(lastRedirect);
    await db.query(`UPDATE identity_digilocker_sessions SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE state_sha256 = $1;`, [crypto.createHash('sha256').update(stateExp).digest('hex')]);
    check('72.15 an expired state is rejected',
      await rejects(() => completeDigiLocker({ participantId: B.pid, authUserId: B.uid, state: stateExp, code: 'dl-code' }), 'DIGILOCKER_SESSION_INVALID'));

    // e-Aadhaar not in DigiLocker → FAILED (manual review), not a crash
    accessToken = () => json(200, { code: 200, data: { eaadhaar: 'N' } });
    await startDigiLocker({ participantId: B.pid, authUserId: B.uid });
    const noDoc = await completeDigiLocker({ participantId: B.pid, authUserId: B.uid, state: stateFrom(lastRedirect), code: 'dl-code' });
    check('72.16 no Aadhaar in DigiLocker → FAILED with a plain message', noDoc.status === 'FAILED' && /DigiLocker/.test(noDoc.customerMessage), noDoc);
    accessToken = () => json(200, { code: 200, data: { eaadhaar: 'Y' } });

    // ---- Selfie validation ----------------------------------------------------------------------
    check('72.17 selfie that is not JPEG/PNG is refused',
      await rejects(() => runSelfieCheck({ participantId: A.pid, image: Buffer.from('not an image at all') }), 'SELFIE_INVALID'));
    check('72.18 selfie over 3 MB is refused',
      await rejects(() => runSelfieCheck({ participantId: A.pid, image: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(SELFIE_MAX_BYTES)]) }), 'SELFIE_INVALID'));
    const C = await mk(3);
    check('72.19 selfie before DigiLocker is refused with a clear reason',
      await rejects(() => runSelfieCheck({ participantId: C.pid, image: JPEG }), 'SELFIE_NEEDS_AADHAAR'));

    // ---- Selfie pass → engine input MATCHED -------------------------------------------------------
    const pass = await runSelfieCheck({ participantId: A.pid, image: JPEG });
    check('72.20 live selfie + matching face → LIVE / MATCH', pass.liveness === 'LIVE' && pass.face === 'MATCH' && pass.customerMessage === 'Selfie checked.', pass);
    const purged = (await db.query(`SELECT photo_encrypted, photo_purge_after FROM identity_digilocker_sessions WHERE id = $1;`, [stored.id])).rows[0];
    check('72.21 Aadhaar photo is purged once the face comparison ran', purged.photo_encrypted === null && purged.photo_purge_after === null);
    const rec = await selfieCheckFor(A.pid, pass.captureRef);
    check('72.22 confidence 0–1 is stored as a 0–100 score', rec?.faceScore === 92 && rec?.livenessScore !== null, rec);
    check('72.23 a capture ref is only readable by its own participant', (await selfieCheckFor(B.pid, pass.captureRef)) === null && (await selfieCheckFor(A.pid, 'not-a-uuid')) === null);

    const provider = new DeepvueIdentityProvider(new DeepvueClient(cfg), A.pid, 'basic');
    const aad = await provider.fetchAadhaarEDocument({ pan: 'ABCPE1234F', consentGranted: true });
    check('72.24 provider maps the DigiLocker result → RETRIEVED, issuedViaDigiLocker, no signature claim',
      aad.status === 'RETRIEVED' && aad.issuedViaDigiLocker === true && aad.issuerSignatureValid !== true, aad);
    const declined = await provider.fetchAadhaarEDocument({ pan: 'ABCPE1234F', consentGranted: false });
    check('72.25 no consent → CONSENT_DECLINED (no provider call)', declined.status === 'CONSENT_DECLINED');
    const fm = await provider.matchFace({ pan: 'ABCPE1234F', livePhotoCaptureRef: pass.captureRef });
    check('72.26 provider face result → MATCHED, score 92, liveness passed', fm.status === 'MATCHED' && fm.score === 92 && fm.livenessPassed === true, fm);
    const noRef = await provider.matchFace({ pan: 'ABCPE1234F' });
    check('72.27 no selfie reference → NOT_CAPTURED', noRef.status === 'NOT_CAPTURED', noRef);

    // ---- Provider outage never auto-rejects -------------------------------------------------------
    resetProviderCircuitsForTesting();
    await startDigiLocker({ participantId: B.pid, authUserId: B.uid });
    const okB = await completeDigiLocker({ participantId: B.pid, authUserId: B.uid, state: stateFrom(lastRedirect), code: 'dl-code' });
    liveness = refuse;
    const down = await runSelfieCheck({ participantId: B.pid, image: JPEG });
    check('72.28 IP_NOT_ALLOWLISTED on liveness → UNAVAILABLE with the plain message (not a reject)',
      okB.status === 'RETRIEVED' && down.liveness === 'UNAVAILABLE' && down.face === 'NOT_PERFORMED' && down.customerMessage === CHECK_UNAVAILABLE_MESSAGE, down);
    const fmDown = await new DeepvueIdentityProvider(new DeepvueClient(cfg), B.pid, 'basic').matchFace({ pan: 'ABCPE1234F', livePhotoCaptureRef: down.captureRef });
    check('72.29 outage maps to face UNAVAILABLE (manual review), never MATCHED/score 0', fmDown.status === 'UNAVAILABLE', fmDown);
    const staffB = await identityDocChecksForStaff(B.pid);
    check('72.30 staff see the provider reason code', /IP_NOT_ALLOWLISTED/.test(staffB.selfie?.failureCode || '') && staffB.digilocker?.aadhaarLast4 === '7777', staffB);
    const keptB = (await db.query(`SELECT photo_encrypted FROM identity_digilocker_sessions WHERE participant_id = $1 AND status = 'RETRIEVED' ORDER BY retrieved_at DESC LIMIT 1;`, [B.pid])).rows[0];
    check('72.31 photo kept (not purged) when no comparison ran, so a retry is possible', !!keptB.photo_encrypted);
    liveness = () => json(200, { code: 200, data: { is_live: true, score: 0.95 } });
    facematch = refuse;
    resetProviderCircuitsForTesting();
    const fdown = await runSelfieCheck({ participantId: B.pid, image: JPEG });
    check('72.32 IP_NOT_ALLOWLISTED on face match → face UNAVAILABLE, plain message', fdown.liveness === 'LIVE' && fdown.face === 'UNAVAILABLE' && fdown.customerMessage === CHECK_UNAVAILABLE_MESSAGE, fdown);
    facematch = () => json(200, { code: 200, data: { match: true, confidence: 0.92 } });

    initiate = refuse;
    resetProviderCircuitsForTesting();
    check('72.33 IP_NOT_ALLOWLISTED on start → DIGILOCKER_PROVIDER_UNAVAILABLE (customer told to continue; staff review)',
      await rejects(() => startDigiLocker({ participantId: C.pid, authUserId: C.uid }), 'DIGILOCKER_PROVIDER_UNAVAILABLE'));
    const cRow = (await db.query(`SELECT status, failure_code FROM identity_digilocker_sessions WHERE participant_id = $1 ORDER BY created_at DESC LIMIT 1;`, [C.pid])).rows[0];
    check('72.34 failed start is recorded with its reason', cRow?.status === 'FAILED' && /IP_NOT_ALLOWLISTED/.test(cRow?.failure_code || ''), cRow);

    // ---- Staff view (A) -----------------------------------------------------------------------------
    const staffA = await identityDocChecksForStaff(A.pid);
    check('72.35 staff view shows DigiLocker last 4 and selfie scores',
      staffA.digilocker?.status === 'RETRIEVED' && staffA.selfie?.face === 'MATCH' && staffA.selfie?.faceScore === 92 && staffA.selfie?.liveness === 'LIVE', staffA);

    // ---- Decision engine ---------------------------------------------------------------------------
    const pan = { status: 'FOUND' as const, panStatus: 'ACTIVE' as const, holderType: 'INDIVIDUAL' as const, nameOnPan: 'Test Person Name', providerReference: 'x', mode: 'PRODUCTION' as const };
    const face = { status: 'MATCHED' as const, score: 92, livenessPassed: true, mode: 'PRODUCTION' as const };
    const withDl = IdentityVerificationService.evaluateChecks(pan as any, { status: 'RETRIEVED', issuedViaDigiLocker: true, fullName: 'Test Person Name', dateOfBirth: '1990-08-15', mode: 'PRODUCTION' } as any, face as any, false);
    const noSig = IdentityVerificationService.evaluateChecks(pan as any, { status: 'RETRIEVED', mode: 'PRODUCTION' } as any, face as any, false);
    const outcome = (cs: any[], id: string) => cs.find((c) => c.id === id)?.outcome;
    check('72.36 engine accepts a DigiLocker-issued e-Aadhaar as authentic', outcome(withDl, 'AADHAAR_EDOCUMENT_VERIFIED') === 'PASS', withDl);
    check('72.37 engine still refuses an e-Aadhaar with neither a validated signature nor DigiLocker origin', outcome(noSig, 'AADHAAR_EDOCUMENT_VERIFIED') === 'FAIL');
    check('72.38 PAN Basic (no link status) still fails PAN_AADHAAR_LINKED → manual review, not auto-verify', outcome(withDl, 'PAN_AADHAAR_LINKED') === 'FAIL');

    // ---- Source guards ------------------------------------------------------------------------------
    const mig = src('src/db/migrations/057_digilocker_aadhaar_and_selfie_checks.sql');
    check('72.39 migration 057 has no column for a full Aadhaar number', !/aadhaar_number|uid_number|full_aadhaar/i.test(mig) && /aadhaar_last4\s+CHAR\(4\)/i.test(mig));
    const routes = ['route.ts', 'complete/route.ts'].map((f) => src(`src/app/api/v1/onboarding/digilocker/${f}`)).join('\n') + src('src/app/api/v1/onboarding/selfie/route.ts');
    const shared = src('src/app/api/v1/onboarding/digilocker/_shared.ts');
    check('72.40 routes require a BORROWER/LENDER login and CSRF on mutations',
      /requireExactRole/.test(shared) && /requireCsrfForCookieMutation/.test(shared) && (routes.match(/customerContext\(/g) || []).length >= 4);
    check('72.41 callback page sends CSRF headers and reads ref/code', /csrfHeaders/.test(src('src/app/onboarding/digilocker/callback/page.tsx')) && /'ref'/.test(src('src/app/onboarding/digilocker/callback/page.tsx')));
    check('72.42 no Deepvue call left unstubbed', calls.every((c) => c.startsWith('https://production.deepvue.tech/')), calls.filter((c) => !c.startsWith('https://production.deepvue.tech/')));
  } catch (e) {
    errors.push(`72 suite crashed: ${(e as Error).stack?.slice(0, 600)}`);
  } finally {
    setProviderFetcherForTesting(null);
    setIdentityDocsClientForTesting(null);
    resetProviderCircuitsForTesting();
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  console.log(`\n  Phase 72 identity: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
