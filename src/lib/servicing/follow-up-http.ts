// Phase 95: shared request handling for the overdue-case follow-up routes.
import { NextRequest, NextResponse } from 'next/server';
import type { AuthContext } from '@/lib/auth/rbac';
import { authErrorResponse, resolveActorUserId } from '@/lib/auth/route-auth';
import { clientIp } from '@/lib/security/request-throttle';
import { internalErrorMessage } from '@/lib/http/safe-error';
import { FollowUpError, type FollowUpActor } from './follow-ups';

export const NO_STORE = { 'Cache-Control': 'no-store' };

export function followUpActor(req: NextRequest, auth: AuthContext): FollowUpActor {
  return { auth, userId: resolveActorUserId(auth), ipAddress: clientIp(req), userAgent: req.headers.get('user-agent') || undefined };
}

export function followUpErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  if (err instanceof FollowUpError) return NextResponse.json({ success: false, code: err.code, error: err.message }, { status: err.status, headers: NO_STORE });
  return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err) }, { status: 500, headers: NO_STORE });
}
