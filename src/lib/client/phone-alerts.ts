'use client';
// Phase 94: the browser side of phone alerts. The browser asks the person first; nothing is switched on without that.
import { csrfHeaders } from '@/lib/client/csrf-headers';

export const pushSupported = (): boolean => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function post(body: unknown): Promise<any> {
  const r = await fetch('/api/v1/me/push', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw Object.assign(new Error(j.error || 'We couldn’t change phone alerts. Please try again.'), { code: j.code });
  return j;
}

/** This browser's subscription, or null. Does not wait for ever when there is no service worker. */
async function current(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Is it on for this login on this browser? If the browser was somebody else's, their subscription is removed. */
export async function checkThisBrowser(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const sub = await current();
  if (!sub) return false;
  const { on } = await post({ action: 'check', endpoint: sub.endpoint });
  if (!on) await sub.unsubscribe().catch(() => undefined);
  return Boolean(on);
}

export async function switchOn(publicKey: string): Promise<'ON' | 'BLOCKED'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'BLOCKED';
  const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }));
  await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const old = await reg.pushManager.getSubscription();
  if (old) await old.unsubscribe(); // it may have been made with an earlier key
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post({ action: 'on', subscription: sub.toJSON() });
  return 'ON';
}

export async function switchOff(): Promise<void> {
  const sub = await current();
  if (!sub) return;
  await post({ action: 'off', endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => undefined);
}
