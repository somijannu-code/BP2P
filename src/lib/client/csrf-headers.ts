// Browser helper: double-submit CSRF header for cookie-authenticated mutations.
export function csrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const match =
    document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) || document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  return match ? { 'x-csrf-token': decodeURIComponent(match[1]) } : {};
}

/** Ends the server session, then leaves the portal (also when the session had already expired). */
export async function signOutAndRedirect(target = '/login'): Promise<void> {
  try {
    await fetch('/api/v1/auth/logout', { method: 'POST', headers: { ...csrfHeaders() }, credentials: 'same-origin' });
  } catch {
    // Network error or already-expired session: still leave the portal.
  } finally {
    window.location.assign(target);
  }
}
