// =============================================================================
// Phase 58 (ADR-001): Deterministic Indian name matching for PAN ↔ Aadhaar.
// Normalises case, punctuation and honorifics; tolerates initials and token order.
// Score 0..100. Conservative by design: anything below the threshold goes to an officer.
// =============================================================================

const HONORIFICS = new Set(['MR', 'MRS', 'MS', 'MISS', 'DR', 'SHRI', 'SMT', 'KUMARI', 'KUM', 'SRI']);

export function normalizeNameTokens(name: string | undefined | null): string[] {
  return String(name || '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && !HONORIFICS.has(t));
}

/** Token-level Dice similarity where a single-letter initial matches a token starting with it. */
export function nameMatchScore(a: string | undefined | null, b: string | undefined | null): number {
  const ta = normalizeNameTokens(a);
  const tb = normalizeNameTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  if (ta.join(' ') === tb.join(' ')) return 100;

  const remaining = [...tb];
  let matches = 0;
  for (const tok of ta) {
    let idx = remaining.indexOf(tok);
    if (idx < 0 && tok.length === 1) idx = remaining.findIndex((r) => r.startsWith(tok));
    if (idx < 0) idx = remaining.findIndex((r) => r.length === 1 && tok.startsWith(r));
    if (idx >= 0) {
      matches++;
      remaining.splice(idx, 1);
    }
  }
  return Math.round((200 * matches) / (ta.length + tb.length));
}

/** Completed years of age on the given date, using the Indian (IST) calendar date. */
export function ageInYearsIst(dateOfBirth: string, now: Date = new Date()): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth || '');
  if (!m) return -1;
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const mo = ist.getUTCMonth() + 1;
  const d = ist.getUTCDate();
  let age = y - Number(m[1]);
  if (mo < Number(m[2]) || (mo === Number(m[2]) && d < Number(m[3]))) age--;
  return age;
}
