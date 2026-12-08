// =============================================================================
// F65-33: server-recorded consent text.
// The consent text whose hash is stored with a consent record is always produced by the server
// from the versioned consent catalogue (consent_purposes) — never taken from the client. The
// client sends only the purpose code and an explicit affirmative boolean.
// =============================================================================

import { DISCLOSURE_CONSENT_TEXT, DISCLOSURE_PURPOSE } from './identity-disclosure-consent';

export interface CanonicalConsent {
  purposeCode: string;
  version: string;
  text: string;
}

/** Purpose codes are short upper-case identifiers; anything else is refused before any lookup. */
export const PURPOSE_CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

/**
 * Returns the server's versioned consent text for an active catalogue purpose.
 * Throws UNKNOWN_CONSENT_PURPOSE when the purpose is malformed, absent or (unless allowInactive,
 * used for withdrawals so a retired purpose can still be withdrawn) inactive.
 */
export async function canonicalConsentText(
  db: any,
  purposeCode: unknown,
  opts: { allowInactive?: boolean } = {}
): Promise<CanonicalConsent> {
  if (typeof purposeCode !== 'string' || !PURPOSE_CODE_RE.test(purposeCode)) {
    throw new Error('UNKNOWN_CONSENT_PURPOSE: purposeCode is missing or not a recognised consent purpose.');
  }
  const row = (await db.query(
    `SELECT purpose_code, title, description, version FROM consent_purposes
      WHERE purpose_code = $1 AND (is_active = TRUE OR $2::boolean);`,
    [purposeCode, opts.allowInactive === true]
  )).rows[0];
  if (!row) {
    throw new Error(`UNKNOWN_CONSENT_PURPOSE: '${purposeCode}' is not an active consent purpose in the catalogue.`);
  }
  const version = String(row.version);
  if (purposeCode === DISCLOSURE_PURPOSE) {
    return { purposeCode, version, text: DISCLOSURE_CONSENT_TEXT };
  }
  return { purposeCode, version, text: `${row.title} (${version}): ${row.description}` };
}
