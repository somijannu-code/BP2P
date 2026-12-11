// Phase 67: Deepvue Device Intelligence — verdict recording endpoint, CSP and the client switch.
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, call, createParticipantUser, disableUatData } from '../../scripts/uat/uat-kit';
import { POST as deviceSignalPost } from '../../src/app/api/v1/security/device-signal/route';
import { buildContentSecurityPolicy } from '../../src/lib/security/csp';
import { deviceIntelligenceEnabled } from '../../src/lib/client/device-risk';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase67DeviceIntelligenceTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 67: Deepvue Device Intelligence');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`67 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p67'));
  try {
    const b = await createParticipantUser(db, rec, 'BORROWER', 'dev1');
    const ok = await call(deviceSignalPost, '/api/v1/security/device-signal', b.token, { flow: 'BORROWER_ONBOARDING', action: 'REVIEW', visitorId: 'vis_abc123', requestId: 'req_xyz789' });
    const row = (await db.query(`SELECT * FROM device_risk_signals WHERE auth_user_id = $1 ORDER BY id DESC LIMIT 1;`, [b.authUserId])).rows[0];
    check('67.1 a signed-in customer’s verdict is recorded against their account', ok.status === 200 && row?.action === 'REVIEW' && row?.flow === 'BORROWER_ONBOARDING' && String(row?.participant_id) === b.participantId && row?.visitor_id === 'vis_abc123', { status: ok.status, row });

    const bad = await call(deviceSignalPost, '/api/v1/security/device-signal', b.token, { flow: 'CHECKOUT', action: 'ALLOW' });
    check('67.2 unknown flow or action is refused (400)', bad.status === 400, bad.status);

    const odd = await call(deviceSignalPost, '/api/v1/security/device-signal', b.token, { flow: 'LOGIN', action: 'ALLOW', visitorId: '<script>x</script>' });
    const oddRow = (await db.query(`SELECT visitor_id FROM device_risk_signals WHERE auth_user_id = $1 ORDER BY id DESC LIMIT 1;`, [b.authUserId])).rows[0];
    check('67.3 non-opaque IDs are not stored', odd.status === 200 && oddRow?.visitor_id === null, oddRow);

    const anon = await call(deviceSignalPost, '/api/v1/security/device-signal', null, { flow: 'LOGIN', action: 'ALLOW' });
    check('67.4 anonymous requests are refused', anon.status === 401 || anon.status === 403, anon.status);

    const csp = buildContentSecurityPolicy('n0nce', { isDevelopment: false });
    check('67.5 CSP allows only the Deepvue collector in connect-src and keeps strict-dynamic scripts', /connect-src 'self' https:\/\/sidc\.deepvue\.ai(;|$)/.test(csp) && /'strict-dynamic'/.test(csp) && !/unsafe-inline'.*script|script-src[^;]*unsafe-inline/.test(csp), csp);

    const saved = process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY;
    process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY = '';
    const off = deviceIntelligenceEnabled();
    process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY = 'sk_test_abcdef1234';
    const on = deviceIntelligenceEnabled();
    process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY = 'not-a-key';
    const bogus = deviceIntelligenceEnabled();
    if (saved === undefined) delete process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY; else process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY = saved;
    check('67.6 the SDK is off until a real sk_ key is configured', !off && on && !bogus, { off, on, bogus });

    await db.query(`DELETE FROM device_risk_signals WHERE auth_user_id = $1;`, [b.authUserId]);
  } catch (e: any) {
    check('67.x suite threw', false, String(e?.stack || e).slice(0, 300));
  } finally {
    try { await disableUatData(db, rec); } catch { /* cleanup best-effort */ }
  }
  console.log(`\n  Phase 67 device-intelligence suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
