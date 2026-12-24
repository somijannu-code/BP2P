// Shared HTTP mapping for disbursement routes (Phase 65C).
import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth/route-auth';

export function serialize(data: unknown): unknown {
  return JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

export function disbursementErrorResponse(err: unknown): NextResponse {
  const paused = pausedResponse(err);
  if (paused) return paused;
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'DISBURSEMENT_ERROR';
  const status =
    /NOT_FOUND$/.test(code) ? 404 :
    /^(AGREEMENT_NOT_READY|INVALID_DISBURSEMENT_STATE|DISBURSEMENT_ALREADY_ACTIVE|IDEMPOTENCY_KEY_REUSED|FUNDING_NOT_RECEIVED|INVALID_RECON_ITEM_STATE|TRANSFER_IN_FLIGHT|LOAN_NOT_ACTIVE|NOTHING_DUE|BORROWER_BANK_NOT_VERIFIED|BORROWER_BANK_CHANGED|TRANSFER_NOT_UNKNOWN|ACTION_NOT_ALLOWED_FOR_ITEM|PAYIN_T1_EXPIRED|INVALID_PAYIN_STATE|PAYIN_WINDOW_CLOSED|LENDER_BANK_NOT_VERIFIED)$/.test(code) ? 409 :
    /^(LIVE_ESCROW_ADAPTER_NOT_CONFIGURED|LIVE_PAYIN_COLLECTION_NOT_CONFIGURED|LIVE_COLLECTION_NOT_CONFIGURED|SANDBOX_ONLY)$/.test(code) || /UNAPPROVED_PRODUCTION|LIVE_.*_DISABLED|Blocked/.test(msg) ? 423 :
    400;
  return NextResponse.json({ success: false, code: /Blocked/.test(msg) && code === 'DISBURSEMENT_ERROR' ? 'LIVE_DISBURSEMENT_BLOCKED' : code, error: redactInternal(msg) }, { status });
}
