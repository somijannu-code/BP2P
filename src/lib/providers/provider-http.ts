// =============================================================================
// Vendor-neutral provider-call layer (Phase 65).
// Every outbound call to an external provider (KYC, e-sign, payments, bureau) goes through here:
//  - hard timeout per call
//  - retries ONLY for calls marked idempotent, on 429/500/502/503/504 or network failure,
//    with exponential backoff + jitter (a non-idempotent call is never repeated)
//  - per-provider/operation circuit breaker (fail fast while a provider is down)
//  - one provider_call_log row per call with NO personal data (no bodies, no query strings)
//  - errors never echo URLs, headers, credentials or request data
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';

export type ProviderCallMode = 'SANDBOX' | 'PILOT' | 'PRODUCTION' | 'TEST';
export type ProviderOutcome = 'SUCCESS' | 'CLIENT_ERROR' | 'SERVER_ERROR' | 'TIMEOUT' | 'NETWORK_ERROR' | 'CIRCUIT_OPEN';

export interface ProviderCallSpec {
  provider: string;
  operation: string;
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  body?: string | FormData;
  /** Safe to repeat (no side effect, or the provider de-duplicates). Only idempotent calls are retried. */
  idempotent: boolean;
  /**
   * For providers that bill only successful (HTTP 2xx) calls (e.g. Deepvue, confirmed by Deepvue 9 Dec 2026):
   * a read-only lookup that got a DEFINITE failure response (429 / 5xx, or a SOURCE_FAILURE sub-code) was not
   * billed and may be retried with backoff. Timeouts and network errors are never retried for such calls,
   * because the provider may have completed (and billed) them.
   */
  retryUnbilledFailures?: boolean;
  /** First backoff delay in ms (doubles per retry, capped at 8 s). Default 400. Deepvue documents starting at 1 s. */
  backoffBaseMs?: number;
  mode: ProviderCallMode;
  timeoutMs?: number;
  participantId?: string | null;
}

export interface ProviderCallResult {
  status: number;
  json: any;
  attempts: number;
  latencyMs: number;
}

export class ProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus?: number,
    public readonly subCode?: string,
    public readonly retryable = false,
    /** The provider's own short reason (e.g. "invalid Deepvue credentials"); URLs stripped, max 160 chars. For operators, not end users. */
    public readonly providerReason?: string
  ) {
    super(`${code}: ${message}`);
    this.name = 'ProviderError';
  }
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, init);
let sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Test hooks: inject a fake transport / instant backoff. Pass null to restore defaults. */
export function setProviderFetcherForTesting(f: Fetcher | null): void {
  fetcher = f || ((url, init) => fetch(url, init));
}
export function setProviderSleepForTesting(f: ((ms: number) => Promise<void>) | null): void {
  sleep = f || ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
}

// ---- Circuit breaker --------------------------------------------------------------------------
const FAILURE_THRESHOLD = 5;
const OPEN_MS = 60_000;
const breakers = new Map<string, { failures: number; openUntil: number }>();
export function resetProviderCircuitsForTesting(): void {
  breakers.clear();
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

function safeSubCode(json: any): string | null {
  const v = json && typeof json.sub_code === 'string' ? json.sub_code : null;
  return v && /^[A-Z0-9_]{1,64}$/.test(v) ? v : null;
}
function safeTxnId(json: any): string | null {
  const v = json && typeof json.transaction_id === 'string' ? json.transaction_id : null;
  return v && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null;
}

async function logCall(spec: ProviderCallSpec, row: { outcome: ProviderOutcome; httpStatus?: number; json?: any; attempts: number; latencyMs?: number }) {
  try {
    const db = await PostgresConnectionManager.getClient();
    await db.query(
      `INSERT INTO provider_call_log (provider, operation, outcome, http_status, provider_sub_code, provider_transaction_id, attempts, latency_ms, participant_id, mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
      [
        spec.provider, spec.operation, row.outcome, row.httpStatus ?? null, safeSubCode(row.json), safeTxnId(row.json),
        row.attempts, row.latencyMs ?? null, spec.participantId && /^\d+$/.test(spec.participantId) ? spec.participantId : null, spec.mode,
      ]
    );
  } catch {
    // Logging must never break or alter the provider call.
  }
}

export async function callProvider(spec: ProviderCallSpec): Promise<ProviderCallResult> {
  const key = `${spec.provider}:${spec.operation}`;
  const breaker = breakers.get(key) || { failures: 0, openUntil: 0 };
  if (breaker.openUntil > Date.now()) {
    await logCall(spec, { outcome: 'CIRCUIT_OPEN', attempts: 0 });
    throw new ProviderError('PROVIDER_CIRCUIT_OPEN', `${spec.provider} ${spec.operation} is temporarily unavailable`, undefined, undefined, true);
  }

  const started = Date.now();
  const maxAttempts = spec.idempotent || spec.retryUnbilledFailures ? MAX_ATTEMPTS : 1;
  let attempt = 0;
  let last: { outcome: ProviderOutcome; httpStatus?: number; json?: any } = { outcome: 'NETWORK_ERROR' };

  while (attempt < maxAttempts) {
    attempt++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), spec.timeoutMs ?? 20_000);
    try {
      const res = await fetcher(spec.url, { method: spec.method, headers: spec.headers, body: spec.body, signal: controller.signal });
      clearTimeout(timer);
      let json: any = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      if (res.status < 400) {
        breakers.set(key, { failures: 0, openUntil: 0 });
        const latencyMs = Date.now() - started;
        await logCall(spec, { outcome: 'SUCCESS', httpStatus: res.status, json, attempts: attempt, latencyMs });
        return { status: res.status, json, attempts: attempt, latencyMs };
      }
      last = { outcome: res.status >= 500 ? 'SERVER_ERROR' : 'CLIENT_ERROR', httpStatus: res.status, json };
      const transient = RETRYABLE_STATUS.has(res.status) || safeSubCode(json) === 'SOURCE_FAILURE';
      if (!((spec.idempotent && RETRYABLE_STATUS.has(res.status)) || (spec.retryUnbilledFailures && transient))) break;
    } catch (err: any) {
      clearTimeout(timer);
      last = { outcome: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR' };
      if (!spec.idempotent) break;
    }
    if (attempt < maxAttempts) await sleep(Math.min(8000, (spec.backoffBaseMs ?? 400) * 2 ** (attempt - 1)) + Math.floor(Math.random() * 200));
  }

  const latencyMs = Date.now() - started;
  const serverSide = last.outcome !== 'CLIENT_ERROR' || last.httpStatus === 429;
  if (serverSide) {
    const failures = breaker.failures + 1;
    breakers.set(key, { failures, openUntil: failures >= FAILURE_THRESHOLD ? Date.now() + OPEN_MS : 0 });
  }
  await logCall(spec, { ...last, attempts: attempt, latencyMs });
  const subCode = safeSubCode(last.json) || undefined;
  const retryable = last.outcome !== 'CLIENT_ERROR' || last.httpStatus === 429;
  throw new ProviderError(
    last.outcome === 'TIMEOUT' ? 'PROVIDER_TIMEOUT' : last.outcome === 'NETWORK_ERROR' ? 'PROVIDER_UNREACHABLE' : 'PROVIDER_HTTP_ERROR',
    `${spec.provider} ${spec.operation} failed${last.httpStatus ? ` with HTTP ${last.httpStatus}` : ''}${subCode ? ` (${subCode})` : ''}`,
    last.httpStatus,
    subCode,
    retryable,
    safeReason(last.json)
  );
}

/** Provider's short error text for operators: {error}|{detail}|{message}, URLs and long tokens removed. */
function safeReason(json: any): string | undefined {
  const raw = json && (typeof json.error === 'string' ? json.error : typeof json.detail === 'string' ? json.detail : typeof json.message === 'string' ? json.message : '');
  if (!raw) return undefined;
  return raw.replace(/https?:\/\/\S+/g, '<url>').replace(/[A-Za-z0-9_-]{32,}/g, '<redacted>').slice(0, 160);
}
