// Phase 89B: shared response shape for the "Contact and bank details" routes.
import { NextResponse } from 'next/server';
import type { AuthContext } from '@/lib/auth/rbac';
import { authErrorResponse, resolveActorUserId } from '@/lib/auth/route-auth';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';
import type { CustomerActor } from './reauth';

const STATUS: Record<string, number> = {
  INVALID_DETAILS: 400, INVALID_ACTION: 400, WRONG_PASSWORD: 400, WRONG_TWO_STEP_CODE: 400, TWO_STEP_CODE_REQUIRED: 400, WRONG_CODE: 400,
  NAME_MISMATCH: 400, ACCOUNT_NOT_CONFIRMED: 400, ACCOUNT_NOT_ACTIVE: 403, ACCOUNT_ACTION_PAUSED: 403, ACCOUNT_NOT_FOUND: 404, NO_PENDING_CHANGE: 409, CHANGE_ALREADY_PENDING: 409,
  CHANGE_ALREADY_WAITING: 409, NOTHING_TO_CANCEL: 409, ALREADY_YOURS: 409, SAME_ACCOUNT: 409, CONTACT_NOT_AVAILABLE: 409, BANK_NOT_VERIFIED_YET: 409,
  IDENTITY_NOT_VERIFIED: 409, CODE_LOCKED: 429, TOO_MANY_ATTEMPTS: 429, TOO_MANY_CHANGES: 429, NO_MORE_CODES: 429, RESEND_TOO_SOON: 429,
  CODE_NOT_SENT: 502, CONTACT_CHANNEL_UNAVAILABLE: 503, BANK_CHECK_UNAVAILABLE: 503, UPDATE_NEEDED: 503,
};
const NO_STORE = { 'Cache-Control': 'no-store' };

export const customerJson = (body: Record<string, unknown>) => NextResponse.json({ success: true, ...body }, { headers: NO_STORE });

export function customerError(err: unknown, fallback: string): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || '';
  const status = STATUS[code];
  return NextResponse.json(
    status
      ? { success: false, code, error: redactInternal(msg.replace(/^[A-Z0-9_]+:\s*/, '')) }
      : { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err instanceof Error ? new Error(err.message.replace(/^[A-Z0-9_]+:\s*/, '')) : err, fallback) },
    { status: status || 500, headers: NO_STORE }
  );
}

/** They can only ever act on their own record: the login comes from the session, no id is read from the request. */
export const customerActor = (auth: AuthContext): CustomerActor => ({ authUserId: resolveActorUserId(auth), sessionId: auth.sessionId });
