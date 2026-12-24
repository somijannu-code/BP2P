// Phase 90: shared request helpers and error mapping for the income check routes. Not a route.
import { NextRequest, NextResponse } from 'next/server';
import { authErrorResponse, resolveActorUserId } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';
import { clientIp } from '@/lib/security/request-throttle';
import type { AuthContext } from '@/lib/auth/rbac';
import type { StaffActor } from '@/lib/income/income-check-service';

export function staffActor(req: NextRequest, auth: AuthContext): StaffActor {
  return { auth, userId: resolveActorUserId(auth), ipAddress: clientIp(req), userAgent: (req.headers.get('user-agent') || '').slice(0, 300) || undefined };
}

const STATUS: Record<string, number> = {
  VALIDATION_ERROR: 400,
  INCOME_CHECK_SAME_PERSON: 403,
  INCOME_CHECK_OWN_RECORD: 403,
  LOAN_REQUEST_NOT_FOUND: 404,
  INCOME_CHECK_NOT_FOUND: 404,
  DOCUMENTS_NOT_OPENED: 409,
  INCOME_CHECK_ALREADY_PENDING: 409,
  INCOME_CHECK_ALREADY_DECIDED: 409,
  INCOME_DECLARATION_CHANGED: 409,
  INCOME_CHECK_TOO_OLD: 409,
  INCOME_SCHEMA_MISSING: 503,
};

export function incomeErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || '';
  const status = STATUS[code] || 500;
  return NextResponse.json(
    status === 500
      ? { success: false, code: 'INCOME_CHECK_ERROR', error: 'Something went wrong. Please try again.' }
      : { success: false, code, error: redactInternal(msg.replace(/^[A-Z][A-Z0-9_]+:\s*/, '')) },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}
