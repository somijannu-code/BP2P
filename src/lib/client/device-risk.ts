'use client';
// =============================================================================
// Deepvue Device Intelligence (Phase 67) — web SDK 3.2.3, manual collect mode.
// Active only when NEXT_PUBLIC_DEEPVUE_SDK_KEY is set (a publishable sk_… key from the Deepvue
// console). Collect at sensitive moments; the verdict is also recorded server-side for staff review.
// No personal data goes into linkedId or tags.
// =============================================================================

import { csrfHeaders } from '@/lib/client/csrf-headers';

const SDK_URL = 'https://d37t6u7aogmv50.cloudfront.net/v3.2.3/dist/deepvue-imprint.min.js';
export type DeviceFlow = 'BORROWER_ONBOARDING' | 'LENDER_ONBOARDING' | 'LOGIN' | 'SIGNUP';
export type DeviceAction = 'ALLOW' | 'REVIEW' | 'BLOCK' | 'UNAVAILABLE';

declare global {
  interface Window {
    DeepvueImprint?: {
      config: (opts: Record<string, unknown>) => void;
      collect: (opts?: Record<string, unknown>) => Promise<any>;
      getVisitorId: () => string | null;
    };
  }
}

let loading: Promise<boolean> | null = null;

function sdkKey(): string {
  return (process.env.NEXT_PUBLIC_DEEPVUE_SDK_KEY || '').trim();
}

export function deviceIntelligenceEnabled(): boolean {
  return /^sk_[A-Za-z0-9_-]{8,}$/.test(sdkKey());
}

function loadSdk(): Promise<boolean> {
  if (typeof window === 'undefined' || !deviceIntelligenceEnabled()) return Promise.resolve(false);
  if (window.DeepvueImprint) return Promise.resolve(true);
  if (loading) return loading;
  loading = new Promise<boolean>((resolve) => {
    const s = document.createElement('script');
    s.src = SDK_URL;
    s.async = true;
    s.onload = () => {
      try {
        window.DeepvueImprint?.config({ apiKey: sdkKey(), autoCollectOnLoad: false });
        resolve(Boolean(window.DeepvueImprint));
      } catch {
        resolve(false);
      }
    };
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return loading;
}

/** Runs one device check and records it. Never throws; UNAVAILABLE when the SDK is off or fails. */
export async function checkDevice(flow: DeviceFlow): Promise<{ action: DeviceAction }> {
  let action: DeviceAction = 'UNAVAILABLE';
  let visitorId: string | null = null;
  let requestId: string | null = null;
  try {
    if (await loadSdk()) {
      const res = await window.DeepvueImprint!.collect({ tag: { flow: flow.toLowerCase() } });
      if (res && !res._error && typeof res.risk?.action === 'string') {
        const a = res.risk.action.toUpperCase();
        action = a === 'BLOCK' ? 'BLOCK' : a === 'REVIEW' ? 'REVIEW' : 'ALLOW';
      }
      visitorId = window.DeepvueImprint!.getVisitorId?.() || null;
      requestId = (res && (res.requestId || res.request_id)) || null;
    }
  } catch {
    action = 'UNAVAILABLE';
  }
  if (deviceIntelligenceEnabled()) {
    try {
      await fetch('/api/v1/security/device-signal', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({ flow, action, visitorId, requestId }),
      });
    } catch {
      // Recording is best-effort; the verdict above still applies.
    }
  }
  return { action };
}
