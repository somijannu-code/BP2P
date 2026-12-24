// =============================================================================
// Phase 72: minimal operational alerts. When ALERT_WEBHOOK_URL (https) is set, a short JSON
// summary is POSTed for unhandled server errors and failed scheduled jobs; unset → no-op.
// The payload never carries personal data or secrets: an event kind, a reference, an error class
// name or job outcome, the environment and a timestamp. Fire-and-forget with a 5 s timeout, and
// rate-limited (same event at most once per 5 minutes; at most 30 alerts per hour per server).
// Works with Slack/Teams incoming webhooks (they read the `text` field) or any JSON receiver.
// =============================================================================

export type AlertKind = 'API_INTERNAL_ERROR' | 'SCHEDULED_JOB_FAILED' | 'REDIS_FALLBACK' | 'SCREEN_PROBLEM' | 'UNCAUGHT_SERVER_ERROR' | 'COMPLAINT_DEADLINE';

const SAME_EVENT_WINDOW_MS = 5 * 60 * 1000;
const HOURLY_CAP = 30;
const lastSent = new Map<string, number>();
let hourStart = 0;
let hourCount = 0;

type Sender = (url: string, init: RequestInit) => Promise<unknown>;
let sender: Sender = (u, i) => fetch(u, i);
/** Tests only. */
export function setAlertSenderForTesting(s: Sender | null) {
  sender = s || ((u, i) => fetch(u, i));
  lastSent.clear();
  hourStart = 0;
  hourCount = 0;
}

export function alertsConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^https:\/\/\S+$/i.test((env.ALERT_WEBHOOK_URL || '').trim());
}

const SAFE = /[^A-Za-z0-9 _.:\-/()]/g;
const clean = (v: unknown, max = 80) => String(v ?? '').replace(SAFE, '').slice(0, max);

/** Returns true when an alert was handed to the sender (for tests); never throws. */
export function sendAlert(a: { kind: AlertKind; key: string; summary: string; reference?: string; detail?: string }): boolean {
  try {
    if (!alertsConfigured()) return false;
    const now = Date.now();
    const dedupe = `${a.kind}|${clean(a.key, 120)}`;
    if (now - (lastSent.get(dedupe) || 0) < SAME_EVENT_WINDOW_MS) return false;
    if (now - hourStart > 3_600_000) { hourStart = now; hourCount = 0; }
    if (hourCount >= HOURLY_CAP) return false;
    lastSent.set(dedupe, now);
    hourCount++;
    const env = clean(process.env.APP_ENV || 'unknown', 20);
    const body = {
      text: `[Bankscart ${env}] ${clean(a.summary, 160)}${a.reference ? ` (ref ${clean(a.reference, 20)})` : ''}`,
      kind: a.kind,
      reference: a.reference ? clean(a.reference, 20) : null,
      detail: a.detail ? clean(a.detail, 120) : null,
      environment: env,
      at: new Date(now).toISOString(),
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    Promise.resolve(
      sender(process.env.ALERT_WEBHOOK_URL!.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      })
    )
      .catch(() => undefined)
      .finally(() => clearTimeout(timer));
    return true;
  } catch {
    return false;
  }
}
