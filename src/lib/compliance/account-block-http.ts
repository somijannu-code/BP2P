// Phase 92: the HTTP answer when a block stops something. Call it first in a route's catch: null for any other error.
import { NextResponse } from 'next/server';

const CODES = /^(ACCOUNT_ACTION_PAUSED|CUSTOMER_ACCOUNT_BLOCKED|NOT_AVAILABLE_NOW): ([\s\S]+)$/;

export function pausedResponse(err: unknown): NextResponse | null {
  const m = CODES.exec(err instanceof Error ? err.message : '');
  return m ? NextResponse.json({ success: false, code: m[1], error: m[2] }, { status: 409, headers: { 'Cache-Control': 'no-store' } }) : null;
}
