// =============================================================================
// UX audit (Dec 2026): turn any error that reaches a screen into a sentence a customer can act on.
// Technical text (SQL, HTTP codes, stack traces, fetch failures) is never shown as-is.
// =============================================================================

const TECHNICAL = /(column|relation|constraint|syntax error|invalid input syntax|violates|duplicate key|does not exist|ECONN|ETIMEDOUT|postgres|SQLSTATE|TypeError|ReferenceError|Cannot read propert|undefined|Unexpected token|JSON|<!DOCTYPE|at \S+:\d+:\d+)/i;

export function friendlyErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const message = (raw || '').trim();
  if (!message) return fallback;
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return "Can't reach Bankscart right now. Check your connection and try again.";
  }
  const http = /HTTP\s*(\d{3})/i.exec(message);
  const status = http ? Number(http[1]) : 0;
  if (status === 401 || /AUTH_REQUIRED|INVALID_SESSION|session (has )?expired/i.test(message)) return 'Your session has ended. Please sign in again.';
  if (status === 403 || /^FORBIDDEN/.test(message)) return "You don't have access to this.";
  if (status === 404) return "We couldn't find what you were looking for.";
  if (status === 429 || /RATE_LIMIT/i.test(message)) return 'Too many attempts. Wait a minute and try again.';
  if (status >= 500 || TECHNICAL.test(message)) {
    // Keep a server-provided support reference if present.
    const ref = /reference ([a-f0-9]{8})/i.exec(message);
    return ref ? `Something went wrong on our side. If it keeps happening, contact support with reference ${ref[1]}.` : fallback;
  }
  // Deliberate app errors look like "CODE: message" — show the message part.
  const coded = /^[A-Z][A-Z0-9_]{2,}:\s*(.+)$/.exec(message);
  return coded ? coded[1] : message;
}
