// HTTP mapping for loan closure routes (Phase 70).
import { NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';

export function closureErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'CLOSURE_ERROR';
  const status =
    code === 'VALIDATION_ERROR' ? 400 :
    /NOT_FOUND$/.test(code) ? 404 :
    /^(LOAN_NOT_CLOSABLE|CLOSURE_ALREADY_REQUESTED|CLOSURE_NOT_PENDING)$/.test(code) ? 409 :
    500;
  return NextResponse.json({ success: false, code, error: status === 500 ? 'Something went wrong. Please try again.' : redactInternal(msg) }, { status });
}
