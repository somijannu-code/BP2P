// HTTP mapping for the payoff routes (local, so the shared disbursement mapping is untouched).
import { NextResponse } from 'next/server';
import { disbursementErrorResponse } from '@/lib/disbursement/http';
import { redactInternal } from '@/lib/http/safe-error';

export function payoffErrorResponse(err: unknown): NextResponse {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1];
  if (code && /^(QUOTE_STALE|PREPAYMENT_POLICY_NOT_APPROVED|LOAN_NOT_ACTIVE)$/.test(code)) {
    return NextResponse.json({ success: false, code, error: redactInternal(msg) }, { status: 409 });
  }
  return disbursementErrorResponse(err);
}
