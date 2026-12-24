// Phase 94: phone alerts are off until all three settings are present and the two keys belong together.
import { vapidKeysMatch, type VapidKeys } from './crypto';

export function pushConfig(env: Record<string, string | undefined> = process.env): VapidKeys | null {
  const publicKey = (env.WEB_PUSH_PUBLIC_KEY || '').trim();
  const privateKey = (env.WEB_PUSH_PRIVATE_KEY || '').trim();
  const contact = (env.WEB_PUSH_CONTACT || '').trim();
  if (!publicKey || !privateKey || !/^(mailto:[^@\s]+@[^@\s]+\.[^@\s]+|https:\/\/\S+)$/.test(contact)) return null;
  return vapidKeysMatch(publicKey, privateKey) ? { publicKey, privateKey, contact } : null;
}

/** The push services browsers use. A browser hands us an address to post to, so anything else is refused (SSRF). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)?push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}
