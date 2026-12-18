// =============================================================================
// UX audit (Dec 2026): never send internal error text (SQL, driver, stack) to the browser.
// Deliberate application errors are thrown as "UPPER_SNAKE_CODE: human message" and are kept;
// anything else on a 500 path is logged server-side and replaced with a plain message + reference.
// =============================================================================

import { randomUUID } from 'crypto';
import { sendAlert } from '@/lib/infra/alerts';

const APP_ERROR = /^[A-Z][A-Z0-9_]{2,}(:|\b)/;
const INTERNAL_HINTS = /(column|relation|table|constraint|syntax error|invalid input syntax|violates|duplicate key|does not exist|ECONN|ETIMEDOUT|ENOTFOUND|deadlock|pg_|postgres|SQLSTATE|TypeError|ReferenceError|Cannot read propert|undefined is not|at \S+:\d+:\d+)/i;

export function isInternalErrorText(message: string): boolean {
  if (!message) return true;
  if (APP_ERROR.test(message) && !INTERNAL_HINTS.test(message)) return false;
  return true;
}

/** For 500 responses: keep deliberate app errors, hide everything else (logged with a reference). */
export function internalErrorMessage(err: unknown, fallback = 'Something went wrong on our side.'): string {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!isInternalErrorText(message)) return message;
  const ref = randomUUID().slice(0, 8);
  // Server log only — the browser gets the reference, never the detail.
  console.error(`[internal-error ref=${ref}]`, err instanceof Error ? err.stack || err.message : err);
  // Phase 72: alert operators (no personal data: error class and reference only).
  sendAlert({
    kind: 'API_INTERNAL_ERROR',
    key: err instanceof Error ? err.name : 'unknown',
    summary: `Unhandled server error (${err instanceof Error ? err.name : 'Error'})`,
    reference: ref,
  });
  return `${fallback.replace(/\s*$/, '')} Please try again. If it keeps happening, contact support with reference ${ref}.`;
}

// Narrow leak detector for any status code: database / driver / runtime text only. Ordinary validation
// and not-found sentences ("Loan request does not exist") pass through unchanged.
const LEAK_HINTS = /(\bcolumn\b|\brelation\b|constraint|syntax error|invalid input syntax|violates|duplicate key|ECONN|ETIMEDOUT|ENOTFOUND|deadlock detected|\bpg_|SQLSTATE|TypeError|ReferenceError|Cannot read propert|is not a function|at \S+:\d+:\d+)/i;

export function looksLikeInternalLeak(message: unknown): boolean {
  return typeof message === 'string' && LEAK_HINTS.test(message);
}

/** Use for any error text returned to the browser: leaks are logged with a reference and replaced. */
export function redactInternal<T>(message: T): T | string {
  return looksLikeInternalLeak(message) ? internalErrorMessage(new Error(String(message))) : message;
}
