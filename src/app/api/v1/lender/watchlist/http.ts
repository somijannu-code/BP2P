// Shared helpers for the Phase 84 lender saved-search and watchlist routes.
import { NextResponse } from 'next/server';
import { LenderAuthHelper, type VerifiedLenderContext } from '@/lib/lender/lender-auth';

const STATUS: Record<string, number> = {
  INVALID_NAME: 400, INVALID_CRITERIA: 400, EMPTY_SEARCH: 400, TOO_MANY_SEARCHES: 409, WATCHLIST_FULL: 409, NOT_FOUND: 404, LENDER_ONLY: 403,
};

/** Staff can open lender pages for support, but saved searches and the watchlist belong to lenders. */
export function lenderOnly(ctx: VerifiedLenderContext): VerifiedLenderContext {
  if (ctx.isOperations || ctx.role !== 'LENDER') throw new Error('LENDER_ONLY: Only lenders can save searches and listings.');
  return ctx;
}

export function savedSearchError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || '';
  if (STATUS[code]) return NextResponse.json({ success: false, code, error: msg.replace(/^[A-Z0-9_]+:\s*/, '') }, { status: STATUS[code] });
  return LenderAuthHelper.handleError(err);
}
