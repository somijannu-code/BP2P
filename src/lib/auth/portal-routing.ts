// =============================================================================
// Phase 57.3: Portal Routing & Safe Post-Login Redirects
// Pure, edge-safe helpers (no Node APIs) shared by middleware, /login and /.
// - Maps an authenticated role to its home portal.
// - Validates ?next= redirect targets against an allow-list of same-origin
//   portal paths to prevent open-redirect attacks.
// The server remains the authority: every portal API re-verifies the session.
// =============================================================================

export type PortalPath = '/lender' | '/borrower' | '/admin';

/** Page prefixes that require a signed-in session (cookie presence is checked in middleware). */
export const PROTECTED_PAGE_PREFIXES: readonly string[] = ['/lender', '/borrower', '/admin', '/agreements'];

/** Session cookie names issued by SessionManager (current + legacy name). */
export const SESSION_COOKIE_NAMES: readonly string[] = ['bankscart_session', 'ldc_session'];

const STAFF_ROLES: ReadonlySet<string> = new Set([
  'ADMIN',
  'OPERATIONS',
  'OPERATIONS_MAKER',
  'OPERATIONS_CHECKER',
  'KYC_OFFICER',
  'UNDERWRITER',
  'FINANCE_OPERATOR',
  'COLLECTIONS',
  'COMPLIANCE',
  'GRO',
  'AUDITOR',
]);

/** Returns the home portal for a role, or null for roles that have no interactive portal. */
export function portalForRole(role: string | null | undefined): PortalPath | null {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'LENDER') return '/lender';
  if (r === 'BORROWER') return '/borrower';
  if (STAFF_ROLES.has(r)) return '/admin';
  return null;
}

/** True when the pathname is (or is inside) a protected portal page. */
export function isProtectedPagePath(pathname: string): boolean {
  return PROTECTED_PAGE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

const SAFE_NEXT_PATTERN = /^\/(lender|borrower|admin|agreements)(\/[A-Za-z0-9._~\-\/]*)?(\?[A-Za-z0-9._~\-=&%]*)?$/;

/**
 * Validates a post-login redirect target. Only same-origin, relative portal paths are accepted.
 * Rejects absolute URLs, protocol-relative ('//'), backslashes, encoded slashes and traversal.
 */
export function isSafeNextPath(next: unknown): next is string {
  if (typeof next !== 'string') return false;
  if (next.length === 0 || next.length > 512) return false;
  if (!next.startsWith('/') || next.startsWith('//')) return false;
  if (next.includes('\\') || /%2f|%5c/i.test(next) || next.includes('..')) return false;
  return SAFE_NEXT_PATTERN.test(next);
}

/**
 * Decides where to send a user after sign-in: the requested `next` path when it is safe and
 * belongs to the user's own portal (agreements pages are shared), otherwise the role's portal.
 */
export function resolvePostLoginRedirect(role: string | null | undefined, next: unknown): string | null {
  const portal = portalForRole(role);
  if (!portal) return null;
  if (isSafeNextPath(next)) {
    if (next === portal || next.startsWith(`${portal}/`) || next.startsWith(`${portal}?`) || next.startsWith('/agreements/')) {
      return next;
    }
  }
  return portal;
}
