// =============================================================================
// UX audit (Dec 2026): turn any error that reaches a screen into a sentence a customer can act on.
// Technical text (SQL, HTTP codes, stack traces, fetch failures) is never shown as-is.
// =============================================================================

const TECHNICAL = /(column|relation|constraint|syntax error|invalid input syntax|violates|duplicate key|does not exist|ECONN|ETIMEDOUT|postgres|SQLSTATE|TypeError|ReferenceError|Cannot read propert|undefined|Unexpected token|JSON|<!DOCTYPE|at \S+:\d+:\d+)/i;

import { translatePhrase } from '@/lib/i18n';
import { getUiLang } from '@/lib/i18n/current';
import { ERROR_CODES_HI } from '@/lib/i18n/error-codes-hi';

/** The customer-facing sentence, in the language the portal is showing (English unless Hindi is chosen). */
export function friendlyErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const english = friendlyErrorMessageEnglish(err, fallback);
  if (getUiLang() !== 'hi') return english;
  return toHindi(err, english);
}

/**
 * Show an error's own text in English (exactly as before), or its Hindi meaning when the portal is in Hindi.
 * For screens that showed `err.message` directly.
 */
export function errorTextInUiLang(err: unknown, fallback = ''): string {
  const english = (err instanceof Error ? err.message : typeof err === 'string' ? err : '') || fallback;
  if (getUiLang() !== 'hi') return english;
  return toHindi(err, english);
}

function toHindi(err: unknown, english: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const code = (typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '') || (/^([A-Z][A-Z0-9_]{2,}):/.exec(raw.trim())?.[1] ?? '');
  if (code && ERROR_CODES_HI[code]) return ERROR_CODES_HI[code];
  const ref = /reference ([a-f0-9]{8})/i.exec(english);
  if (ref && english.startsWith('Something went wrong on our side.')) {
    return `हमारी तरफ़ से कुछ गड़बड़ हुई। अगर बार-बार हो, तो सहायता से संपर्क करें और यह संदर्भ बताएँ: ${ref[1]}।`;
  }
  const plain = english.replace(/^HTTP\s*\d{3}:\s*/i, '').replace(/^[A-Z][A-Z0-9_]{2,}:\s*/, '');
  return translatePhrase('hi', plain);
}

/** The English sentence (unchanged behaviour). */
export function friendlyErrorMessageEnglish(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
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
