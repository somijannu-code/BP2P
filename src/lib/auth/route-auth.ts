// =============================================================================
// Route-level authorization helpers (Phase 61).
//  - requireExactRole: the route's role list is authoritative (no blanket
//    "any operations role" shortcut), so checker-only routes refuse makers.
//  - resolveActorUserId: the acting user always comes from the session; there is
//    no default user id, so audit records can never be misattributed.
//  - authErrorResponse: authorization failures are 401/403, never 400/500.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextResponse } from 'next/server';
import { RBACGuard, type AuthContext, type UserRole } from './rbac';

export function requireExactRole(auth: AuthContext, allowedRoles: UserRole[]): void {
  RBACGuard.requireAuthenticated(auth);
  if (!allowedRoles.includes(auth.role)) {
    throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to perform this action.`);
  }
  if ((auth.role === 'BORROWER' || auth.role === 'LENDER') && auth.emailVerified === false) {
    throw new Error('EMAIL_VERIFICATION_REQUIRED: You must verify your email address before accessing protected borrower or lender features.');
  }
}

export function resolveActorUserId(auth: AuthContext): number {
  const id = auth.authUserId ?? (auth.userId ? Number.parseInt(auth.userId, 10) : NaN);
  if (!auth.isAuthenticated || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error('Authentication Required: Valid session user identity could not be resolved.');
  }
  return id;
}

const RULES: Array<{ pattern: RegExp; status: number; code?: string }> = [
  { pattern: /^Authentication Required/, status: 401, code: 'AUTHENTICATION_REQUIRED' },
  { pattern: /^Unauthorized:/, status: 403, code: 'FORBIDDEN' },
  { pattern: /CSRF_/, status: 403, code: 'CSRF_VALIDATION_FAILED' },
  { pattern: /^EMAIL_VERIFICATION_REQUIRED/, status: 403, code: 'EMAIL_VERIFICATION_REQUIRED' },
  { pattern: /^(Tenant Isolation Violation|BOLA_IDOR_VIOLATION)/, status: 403, code: 'ACCESS_DENIED' },
  { pattern: /^(UNAUTHORIZED_[A-Z_]+|MAKER_CHECKER_[A-Z_]+)/, status: 403 },
];

/** Returns a 401/403 response for authorization failures, or null for any other error. */
export function authErrorResponse(err: unknown): NextResponse | null {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  for (const rule of RULES) {
    const m = rule.pattern.exec(msg);
    if (m) {
      return NextResponse.json({ success: false, code: rule.code || m[1], error: redactInternal(msg) }, { status: rule.status });
    }
  }
  return null;
}
