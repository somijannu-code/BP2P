// Phase 94 — phone alerts (web push). The encryption and the sender token are checked against the worked examples in
// RFC 8291 (appendix A) and RFC 8292 (section 2.4). Nothing is ever sent: the transport is replaced by a stub.
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { BASE, UatRecorder, call, createParticipantUser, createStaff, disableUatData, issueSession, newTag } from '../../scripts/uat/uat-kit';
import { b64u, encryptPush, unb64u, vapidAuthorization, vapidKeysMatch, verifyVapidToken } from '../../src/lib/notifications/web-push/crypto';
import { isPushEndpoint, pushConfig } from '../../src/lib/notifications/web-push/config';
import { pushTransport, setPushTransport, type PushRequest } from '../../src/lib/notifications/web-push/transport';
import { sendPush } from '../../src/lib/notifications/web-push/service';
import { notify } from '../../src/lib/notifications/lifecycle';
import { GET as getPush, POST as postPush } from '../../src/app/api/v1/me/push/route';
import { POST as logout } from '../../src/app/api/v1/auth/logout/route';

const ROOT = path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ENV = ['WEB_PUSH_PUBLIC_KEY', 'WEB_PUSH_PRIVATE_KEY', 'WEB_PUSH_CONTACT'] as const;

function pair() {
  const e = crypto.createECDH('prime256v1');
  e.generateKeys();
  return { ecdh: e, publicKey: b64u(e.getPublicKey()), privateKey: b64u(Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32)) };
}
/** Opens a message the way a browser does (RFC 8188 / 8291), independently of the code under test. */
function browserOpens(body: Buffer, me: ReturnType<typeof pair>, auth: Buffer): string {
  const hmac = (k: Buffer, d: Buffer) => crypto.createHmac('sha256', k).update(d).digest();
  const salt = body.subarray(0, 16);
  const sender = body.subarray(21, 21 + body[20]);
  const one = Buffer.from([1]);
  const ikm = hmac(hmac(auth, me.ecdh.computeSecret(sender)), Buffer.concat([Buffer.from('WebPush: info\0'), me.ecdh.getPublicKey(), sender, one]));
  const prk = hmac(salt, ikm);
  const key = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), one])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), one])).subarray(0, 12);
  const data = body.subarray(21 + body[20]);
  const d = crypto.createDecipheriv('aes-128-gcm', key, nonce);
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  if (plain[plain.length - 1] !== 2) throw new Error('last record marker missing');
  return plain.subarray(0, -1).toString('utf8');
}

export async function runPhase94WebPushTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=== Phase 94: phone alerts (web push) ===\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { const d = JSON.stringify(detail ?? '').slice(0, 400); errors.push(`${name}: ${d}`); console.log(`  ✗ ${name} ${d}`); }
  };

  // ---- 1. The RFC examples --------------------------------------------------------------------------------------
  const rfc = encryptPush(Buffer.from('When I grow up, I want to be a watermelon'),
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { salt: unb64u('DGv6ra1nlYgDCS1FRnbzlw'), privateKey: unb64u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  check('94P.1 RFC 8291 appendix A: the encrypted message matches byte for byte', b64u(rfc) ===
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const t = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA';
  const k = 'BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs';
  const flipped = `${t.slice(0, -4)}${t.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA'}`;
  check('94P.2 RFC 8292 section 2.4: the example token verifies, and an altered one does not', verifyVapidToken(t, k) && !verifyVapidToken(flipped, k));

  const server = pair();
  const phone = pair();
  const auth = crypto.randomBytes(16);
  const a1 = encryptPush(Buffer.from('hello'), phone.publicKey, b64u(auth));
  const a2 = encryptPush(Buffer.from('hello'), phone.publicKey, b64u(auth));
  check('94P.3 a browser can open our message, and no two messages use the same salt or key', browserOpens(a1, phone, auth) === 'hello' && !a1.subarray(0, 86).equals(a2.subarray(0, 86)) && !a1.subarray(0, 16).equals(a2.subarray(0, 16)));
  const keys = { publicKey: server.publicKey, privateKey: server.privateKey, contact: 'mailto:alerts@example.invalid' };
  const header = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, new Date('2026-12-24T00:00:00Z'));
  const token = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  const claims = JSON.parse(unb64u(token![1].split('.')[1]).toString());
  check('94P.4 our token names only the push service, lasts 12 hours and verifies with our public key', token![2] === server.publicKey && verifyVapidToken(token![1], server.publicKey)
    && claims.aud === 'https://fcm.googleapis.com' && claims.exp === Date.parse('2026-12-24T12:00:00Z') / 1000 && claims.sub === keys.contact && Object.keys(claims).length === 3, claims);
  const good = 'https://fcm.googleapis.com/fcm/send/abc:def';
  check('94P.5 only the browser makers\u2019 push services are accepted as an address',
    [good, 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Qx', 'https://wns2-pn1p.notify.windows.com/w/?token=x'].every(isPushEndpoint)
    && !['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://169.254.169.254/', 'https://localhost/x', 'https://evil.test/push.apple.com', '', null, 5].some(isPushEndpoint));
  check('94P.6 it stays off unless all three settings are there and the keys belong together',
    pushConfig({}) === null && pushConfig({ WEB_PUSH_PUBLIC_KEY: server.publicKey, WEB_PUSH_PRIVATE_KEY: server.privateKey }) === null
    && pushConfig({ WEB_PUSH_PUBLIC_KEY: phone.publicKey, WEB_PUSH_PRIVATE_KEY: server.privateKey, WEB_PUSH_CONTACT: keys.contact }) === null && !vapidKeysMatch('x', 'y')
    && pushConfig({ WEB_PUSH_PUBLIC_KEY: server.publicKey, WEB_PUSH_PRIVATE_KEY: server.privateKey, WEB_PUSH_CONTACT: keys.contact }) !== null);
  let blocked = '';
  try { await pushTransport()({ endpoint: good, headers: {}, body: Buffer.alloc(0) }); } catch (e: any) { blocked = String(e.message); }
  check('94P.7 without a stub, a test run refuses to send', blocked === 'PUSH_BLOCKED_IN_TESTS', blocked);

  // ---- 2. Through the routes ------------------------------------------------------------------------------------
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p94p'));
  const before = Object.fromEntries(ENV.map((e) => [e, process.env[e]]));
  const sent: PushRequest[] = [];
  let answer = 201;
  setPushTransport(async (r) => { sent.push(r); return { status: answer }; });
  try {
    for (const e of ENV) delete process.env[e];
    const lender = await createParticipantUser(db, rec, 'LENDER', 'push-lender');
    const borrower = await createParticipantUser(db, rec, 'BORROWER', 'push-borrower');
    const staff = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const P = '/api/v1/me/push';
    const post = (tok: string | null, body: unknown) => call(postPush, P, tok, body);
    const subscription = { endpoint: `${good}-${rec.tag}`, keys: { p256dh: phone.publicKey, auth: b64u(auth) } };
    const rows = async () => (await db.query(`SELECT * FROM web_push_subscriptions WHERE auth_user_id IN ($1, $2) ORDER BY id;`, [lender.authUserId, borrower.authUserId])).rows;
    const say = (n: number) => notify('REPAYMENT_PAID_OUT', [lender.participantId], { entityKey: `p94-${rec.tag}-${n}`, reference: 'BKC-SECRET-94', amountPaise: 123456 }, db);

    const off = await call(getPush, P, lender.token);
    const offPost = await post(lender.token, { action: 'on', subscription });
    await say(0);
    check('94P.8 without keys the switch says it is not set up, and nothing is sent', off.status === 200 && off.json.available === false && off.json.publicKey === null && offPost.status === 409 && offPost.json.code === 'PUSH_NOT_AVAILABLE' && sent.length === 0, [off.json, offPost.json]);

    process.env.WEB_PUSH_PUBLIC_KEY = server.publicKey;
    process.env.WEB_PUSH_PRIVATE_KEY = server.privateKey;
    process.env.WEB_PUSH_CONTACT = keys.contact;
    const cfg = await call(getPush, P, lender.token);
    const on = await post(lender.token, { action: 'on', subscription });
    const again = await post(lender.token, { action: 'on', subscription });
    const stored = await rows();
    check('94P.9 a lender switches it on; the address and secret are stored encrypted, once', cfg.json.available === true && cfg.json.publicKey === server.publicKey && !JSON.stringify(cfg.json).includes(server.privateKey)
      && on.status === 200 && again.status === 200 && stored.length === 1 && !JSON.stringify(stored[0]).includes('googleapis') && !JSON.stringify(stored[0]).includes(b64u(auth)), [on.json, stored.length]);
    const refused = [await call(getPush, P, staff.token), await post(staff.token, { action: 'on', subscription }), await call(getPush, P, null),
      await post(lender.token, { action: 'on', subscription: { ...subscription, endpoint: 'https://evil.test/x' } }), await post(lender.token, { action: 'on', subscription: { ...subscription, keys: { p256dh: b64u(Buffer.alloc(65, 4)), auth: b64u(auth) } } }),
      await post(lender.token, { action: 'nonsense', endpoint: good })].map((r) => r.status);
    check('94P.10 staff and signed-out visitors are refused; a foreign address, a false key and an unknown action are rejected', refused.join() === '403,403,401,400,400,400', refused);

    await say(1);
    await say(1); // the same event again
    const text = sent[0] ? browserOpens(sent[0].body, phone, auth) : '';
    check('94P.11 a new notification sends one alert that carries only a language and a portal', sent.length === 1 && sent[0].endpoint === subscription.endpoint && text === JSON.stringify({ lang: 'en', portal: 'lender' })
      && sent[0].headers['Content-Encoding'] === 'aes128gcm' && sent[0].headers.TTL === '86400' && !/BKC|1,?234/.test(text + JSON.stringify(sent[0].headers)), { n: sent.length, text });

    // Another person signs in on the same browser.
    const other = await post(borrower.token, { action: 'check', endpoint: subscription.endpoint });
    check('94P.12 when somebody else signs in on that browser, the alerts stop instead of following it', other.json.on === false && (await rows()).length === 0, other.json);
    await post(lender.token, { action: 'on', subscription });
    const foreignOff = await post(borrower.token, { action: 'off', endpoint: subscription.endpoint });
    check('94P.13 switching off reaches only your own browsers', foreignOff.status === 200 && (await rows()).length === 1);
    await post(lender.token, { action: 'off', endpoint: subscription.endpoint });
    check('94P.14 switching off removes it', (await rows()).length === 0);

    // Expired, renewed and ended sign-ins.
    await post(lender.token, { action: 'on', subscription });
    const sid = String((await rows())[0].session_id);
    await db.query(`UPDATE auth_sessions SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 day' WHERE session_id = $1;`, [sid]);
    sent.length = 0;
    const s1 = await sendPush(db, lender.authUserId, { role: 'LENDER' });
    await db.query(`UPDATE auth_sessions SET revoked_at = NOW(), revocation_reason = 'SESSION_ROTATED' WHERE session_id = $1;`, [sid]);
    const newer = `rot${rec.tag}`.slice(0, 60);
    await db.query(`INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, mfa_verified, expires_at, rotated_from_session_id) VALUES ($1, $2, $3, 'LENDER', 'x', TRUE, NOW() + INTERVAL '1 hour', $4);`, [newer, lender.authUserId, lender.participantId, sid]);
    const s2 = await sendPush(db, lender.authUserId, { role: 'LENDER' });
    await db.query(`UPDATE auth_sessions SET revoked_at = NOW(), revocation_reason = 'USER_LOGOUT' WHERE session_id = $1;`, [newer]);
    const s3 = await sendPush(db, lender.authUserId, { role: 'LENDER' });
    check('94P.15 alerts survive an expired or renewed sign-in, and end when the sign-in is ended on purpose', s1.sent === 1 && s2.sent === 1 && s3.sent === 0 && sent.length === 2 && (await rows()).length === 0, { s1, s2, s3 });

    const fresh = await issueSession(db, lender.authUserId, lender.participantId, 'LENDER');
    await post(fresh, { action: 'on', subscription });
    const out: Response = await logout(new NextRequest(`${BASE}/api/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${fresh}` } }));
    check('94P.16 signing out removes it at once', out.status === 200 && (await rows()).length === 0, out.status);

    const last = await issueSession(db, lender.authUserId, lender.participantId, 'LENDER');
    await post(last, { action: 'on', subscription });
    answer = 500;
    const f = await sendPush(db, lender.authUserId, { role: 'LENDER', lang: 'hi' });
    const kept = (await rows()).length;
    answer = 410;
    const gone = await sendPush(db, lender.authUserId, { role: 'LENDER' });
    check('94P.17 a busy push service changes nothing; "gone" (410) removes the browser', f.failed === 1 && kept === 1 && gone.gone === 1 && (await rows()).length === 0, { f, gone });
    answer = 201;
    await post(last, { action: 'on', subscription });
    setPushTransport(async () => { throw new Error('network down https://fcm.googleapis.com/secret'); });
    const res = await say(2);
    check('94P.18 a failed alert never breaks the notification itself', res[0]?.inApp === 'CREATED', res);

    await db.query(`ALTER TABLE web_push_subscriptions RENAME TO web_push_subscriptions_off;`);
    try {
      const g = await call(getPush, P, last);
      const n = await say(3);
      check('94P.19 before the database update the switch is off and notifications work as before', g.status === 200 && g.json.available === false && n[0]?.inApp === 'CREATED', g.json);
    } finally {
      await db.query(`ALTER TABLE web_push_subscriptions_off RENAME TO web_push_subscriptions;`);
    }
  } catch (e: any) {
    errors.push(`94P unexpected: ${String(e?.stack || e).slice(0, 500)}`);
    console.log(`  ✗ unexpected: ${String(e?.message || e)}`);
  } finally {
    setPushTransport(null);
    for (const e of ENV) { if (before[e] === undefined) delete process.env[e]; else process.env[e] = before[e]; }
    await db.query(`DELETE FROM web_push_subscriptions WHERE auth_user_id = ANY($1::bigint[]);`, [(await db.query(`SELECT id FROM auth_users WHERE participant_id::text = ANY($1::text[]);`, [rec.participants])).rows.map((r: any) => r.id)]).catch(() => undefined);
    await disableUatData(db, rec).catch(() => undefined);
  }

  // ---- 3. The service worker ------------------------------------------------------------------------------------
  const sw = read('public/sw.js');
  const pushPart = sw.slice(sw.indexOf("addEventListener('push'"));
  check('94P.20 the service worker shows fixed words, opens only the notifications pages and still caches nothing personal',
    /showNotification\('Bankscart'/.test(pushPart) && !/message\.(title|body|url|text)/.test(pushPart) && !/caches|fetch\(/.test(pushPart) && sw.includes("'/api/',") && sw.includes("if (request.mode === 'navigate') return false;"));

  console.log(`\n  Phase 94 phone alerts: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
