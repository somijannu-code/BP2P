// Phase 92: one mapping from staff-access errors to HTTP answers. Unknown errors never reach the browser.
import { NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';

const STATUS: Record<string, number> = {
  VALIDATION_ERROR: 400, INVALID_ROLE: 400, INVALID_STATUS: 400, INVALID_DISPLAY_NAME: 400, WEAK_PASSWORD: 400, WRONG_PASSWORD: 400, INVALID_CODE: 400,
  PASSWORD_NOT_ACCEPTED: 400, SELF_ROLE_MODIFICATION_FORBIDDEN: 400, SELF_RESET_NOT_ALLOWED: 400, BLOCK_CANNOT_BE_LOOSENED: 409, LINK_NOT_VALID: 410,
  SELF_APPROVAL_BLOCKED: 403, LINK_NOT_YOURS: 403, IMMUTABLE_REGULATORY_CONFIG: 403, SETTING_LOCKED: 403,
  STAFF_NOT_FOUND: 404, REQUEST_NOT_FOUND: 404, LINK_NOT_FOUND: 404, CUSTOMER_NOT_FOUND: 404, SETTING_NOT_FOUND: 404,
  EMAIL_ALREADY_EXISTS: 409, REQUEST_ALREADY_OPEN: 409, INVITE_ALREADY_OPEN: 409, REQUEST_CLOSED: 409, REQUEST_OUT_OF_DATE: 409, REQUESTER_NO_LONGER_ALLOWED: 409,
  LAST_ADMIN: 409, LINK_CLOSED: 409, ALREADY_BLOCKED: 409, NOT_BLOCKED: 409, ACCESS_SCHEMA_MISSING: 503, EMAIL_NOT_CONFIGURED: 503, TOO_MANY_ATTEMPTS: 429,
};
export const NO_STORE = { 'Cache-Control': 'no-store' };

export function accessErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const raw = err instanceof Error ? err.message : String(err);
  // Two people acting at the same moment: the database lets only one through.
  const msg = /uq_(staff|customer)_|could not serialize|duplicate key/i.test(raw) ? 'REQUEST_ALREADY_OPEN: Someone else has just done this. Refresh the page.' : raw;
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || '';
  const status = STATUS[code];
  if (!status) return NextResponse.json({ success: false, code: 'ACCESS_ERROR', error: internalErrorMessage(err, 'Something went wrong on our side.') }, { status: 500, headers: NO_STORE });
  return NextResponse.json({ success: false, code, error: redactInternal(msg.replace(/^[A-Z][A-Z0-9_]+:\s*/, '')) }, { status, headers: NO_STORE });
}
