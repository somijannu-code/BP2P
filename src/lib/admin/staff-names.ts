// =============================================================================
// Staff display names (Phase 65P). Used to show who requested / approved an action on staff screens
// without exposing emails. Validation mirrors the database CHECK in migration 051.
// =============================================================================

const ROLE_LABEL: Record<string, string> = {
  OPERATIONS_MAKER: 'Operations maker', OPERATIONS_CHECKER: 'Operations checker', OPERATIONS: 'Operations',
  ADMIN: 'Administrator', COMPLIANCE: 'Compliance', AUDITOR: 'Auditor', GRO: 'Grievance officer',
  KYC_OFFICER: 'KYC officer', UNDERWRITER: 'Underwriter', FINANCE_OPERATOR: 'Finance operator', COLLECTIONS: 'Collections',
};

/** Letters (any script), spaces, dot, apostrophe and hyphen; 2–80 characters; starts with a letter. */
const NAME_RE = /^\p{L}[\p{L}\p{M} .'-]{0,78}[\p{L}\p{M}.]$/u;

/**
 * Normalises a staff display name. Returns null to clear the name.
 * Throws INVALID_DISPLAY_NAME for anything else (emails, symbols, digits, control characters, bad length).
 */
export function normalizeDisplayName(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') throw new Error('INVALID_DISPLAY_NAME: display name must be text.');
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name === '') return null;
  if (!NAME_RE.test(name)) {
    throw new Error('INVALID_DISPLAY_NAME: use 2–80 letters, spaces, dots, apostrophes or hyphens (no digits, symbols or email addresses).');
  }
  return name;
}

/**
 * Label for a staff member on staff screens: their display name when set, otherwise role and staff number,
 * e.g. "Priya Sharma (you)" or "Operations checker #12". Never includes an email.
 */
export function staffLabel(id: unknown, role: unknown, viewerUserId?: number, displayName?: unknown): string | null {
  if (id === null || id === undefined) return null;
  const name = typeof displayName === 'string' && displayName.trim() ? displayName.trim() : null;
  const base = name || `${ROLE_LABEL[String(role)] || 'Staff'} #${id}`;
  return viewerUserId !== undefined && String(viewerUserId) === String(id) ? `${base} (you)` : base;
}
