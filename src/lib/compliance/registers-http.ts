// Phase 93: shared request and error helpers for the re-screening, KYC refresh, suspicious-activity and provider routes.
import { NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';

export const NO_STORE = { 'Cache-Control': 'no-store' };
export const NEEDS_083 = 'SCHEMA_MISSING: This needs a database update (migration 083).';

const STATUS: Record<string, number> = {
  VALIDATION_ERROR: 400, SELF_APPROVAL_BLOCKED: 403, RECORD_NOT_FOUND: 404, RECORD_CHANGED: 409, NOT_ALLOWED_NOW: 409, SCHEMA_MISSING: 503, TOO_MANY_REQUESTS: 429,
};

export function registerErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const raw = err instanceof Error ? err.message : String(err);
  const msg = /duplicate key|could not serialize/i.test(raw) ? 'RECORD_CHANGED: Someone else has just done this. Refresh the page.' : raw;
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || '';
  const status = STATUS[code];
  if (!status) return NextResponse.json({ success: false, code: 'REGISTER_ERROR', error: internalErrorMessage(err) }, { status: 500, headers: NO_STORE });
  return NextResponse.json({ success: false, code, error: redactInternal(msg.replace(/^[A-Z][A-Z0-9_]+:\s*/, '')) }, { status, headers: NO_STORE });
}

/** A typed reason, or a VALIDATION_ERROR saying what is missing. */
export function typed(v: unknown, what: string, min = 10, max = 4000): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new Error(`VALIDATION_ERROR: ${what} (${min} to ${max.toLocaleString('en-IN')} characters).`);
  return s;
}

/** A real calendar date as YYYY-MM-DD, null when empty. */
export function typedDate(v: unknown, what: string): string | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v);
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error(`VALIDATION_ERROR: ${what} is not a valid date.`);
  return s;
}
