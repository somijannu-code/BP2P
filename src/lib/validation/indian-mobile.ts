// =============================================================================
// Phase 89: Shared Indian mobile number validation and masking.
// Normalizes optional +91 / 91 country code, spaces, and hyphens, then enforces
// strict 10-digit Indian mobile format (^[6-9]\d{9}$).
// =============================================================================

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * Normalizes and validates an Indian mobile number.
 * Returns the 10-digit canonical number, or null if invalid.
 */
export function normalizeIndianMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+91')) cleaned = cleaned.slice(3);
  else if (cleaned.length === 12 && cleaned.startsWith('91')) cleaned = cleaned.slice(2);
  else if (cleaned.length === 11 && cleaned.startsWith('0')) cleaned = cleaned.slice(1);
  return INDIAN_MOBILE_REGEX.test(cleaned) ? cleaned : null;
}

/**
 * Masks a mobile number for audit logs and staff directory display.
 * Never returns the raw number.
 */
export function maskIndianMobile(mobile: string | null | undefined): string {
  if (!mobile || mobile.trim().length < 4) return 'MISSING';
  const s = mobile.trim();
  return `XXXXXX${s.slice(-4)}`;
}
