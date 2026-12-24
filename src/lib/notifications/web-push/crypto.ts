// =============================================================================
// Phase 94: Web Push cryptography with Node's own crypto, no dependency.
// - encryptPush: RFC 8291 message encryption over RFC 8188 "aes128gcm" content coding (one record).
// - vapidAuthorization: RFC 8292 signed token (ES256) that tells the push service who is sending.
// Both are checked against the worked examples in the RFCs (tests/phase-94/web-push.test.ts).
// =============================================================================
import crypto from 'crypto';

export const b64u = (b: Buffer | Uint8Array): string => Buffer.from(b).toString('base64url');
export const unb64u = (s: string): Buffer => Buffer.from(s, 'base64url');

const RECORD_SIZE = 4096;
/** One record, minus the 16-byte tag and the 1-byte end marker. */
export const MAX_PLAINTEXT = RECORD_SIZE - 17;

const hkdf = (secret: Buffer, salt: Buffer, info: Buffer, length: number) => Buffer.from(crypto.hkdfSync('sha256', secret, salt, info, length));

/** An uncompressed P-256 point that is really on the curve. */
export function isP256Point(raw: Buffer): boolean {
  if (raw.length !== 65 || raw[0] !== 4) return false;
  try {
    crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33)) }, format: 'jwk' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Encrypts a message to one browser. `p256dh` and `auth` are what the browser gave us, in base64url. The salt and the
 * sender key are new and random for every message; they can be given only so that the RFC example can be checked.
 */
export function encryptPush(plaintext: Buffer, p256dh: string, auth: string, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error('PUSH_MESSAGE_TOO_LONG');
  const receiver = unb64u(p256dh);
  const authSecret = unb64u(auth);
  if (!isP256Point(receiver) || authSecret.length !== 16) throw new Error('PUSH_KEYS_INVALID');
  const sender = crypto.createECDH('prime256v1');
  if (fixed) sender.setPrivateKey(fixed.privateKey); else sender.generateKeys();
  const senderPublic = sender.getPublicKey();
  const salt = fixed?.salt ?? crypto.randomBytes(16);

  // RFC 8291 section 3.4: mix the shared secret with the browser's auth secret and both public keys.
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), receiver, senderPublic]);
  const ikm = hkdf(sender.computeSecret(receiver), authSecret, keyInfo, 32);
  // RFC 8188 section 2.2: the content key and nonce for this message.
  const key = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(plaintext), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, size, Buffer.from([senderPublic.length]), senderPublic, body]);
}

export interface VapidKeys { publicKey: string; privateKey: string; contact: string }

function signingKey(k: VapidKeys): crypto.KeyObject {
  const pub = unb64u(k.publicKey);
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)), d: k.privateKey }, format: 'jwk' });
}

/** True when the pair is well formed and the private key really belongs to the public one. */
export function vapidKeysMatch(publicKey: string, privateKey: string): boolean {
  try {
    if (!isP256Point(unb64u(publicKey)) || unb64u(privateKey).length !== 32) return false;
    const e = crypto.createECDH('prime256v1');
    e.setPrivateKey(unb64u(privateKey));
    return crypto.timingSafeEqual(e.getPublicKey(), unb64u(publicKey));
  } catch {
    return false;
  }
}

/** The Authorization header for one push service. Valid for 12 hours (the RFC allows at most 24). */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now: Date = new Date()): string {
  const part = (o: unknown) => b64u(Buffer.from(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: keys.contact })}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key: signingKey(keys), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64u(signature)}, k=${keys.publicKey}`;
}

/** Checks a VAPID token the way a push service does. Used by the tests. */
export function verifyVapidToken(token: string, publicKey: string): boolean {
  const [h, p, s] = token.split('.');
  const pub = unb64u(publicKey);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) }, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, unb64u(s));
}
