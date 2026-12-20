// HTTP error mapping for borrower KFS, cooling-off and statement routes (Phase 73).
import { NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';

export function borrowerFeatureErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'REQUEST_FAILED';
  const status =
    code === 'VALIDATION_ERROR' ? 400 :
    /NOT_FOUND$/.test(code) ? 404 :
    code === 'MAKER_CHECKER_VIOLATION' ? 403 :
    /^(COOLING_OFF_NOT_AVAILABLE|COOLING_OFF_ALREADY_REQUESTED|COOLING_OFF_INVALID_STATE|COOLING_OFF_ALREADY_SETTLED|KFS_CHANGED|LOAN_NOT_ACTIVE|LOAN_ALREADY_CLOSED|CLOSURE_CONFLICT)$/.test(code) ? 409 :
    /^(SETTLEMENT_RECONCILIATION_FAILED|SETTLEMENT_TRANSFER_FAILED|LENDER_BANK_NOT_VERIFIED|ESCROW_ACCOUNT_NOT_CONFIGURED)$/.test(code) ? 422 :
    code === 'SANDBOX_ONLY' ? 423 :
    500;
  return NextResponse.json(
    { success: false, code, error: status === 500 ? 'Something went wrong. Please try again.' : redactInternal(msg) },
    { status }
  );
}

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))), { status });
}
