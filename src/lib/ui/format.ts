// Phase 66: display helpers — names as people write them, not as databases store them.
const KEEP_UPPER = /^(II|III|IV|HUF|LLP|PVT|LTD)$/;

/** "TARA FIXTURAN" / "tara fixturan" → "Tara Fixturan". Mixed-case input is left as typed. */
export function formatPersonName(name?: string | null): string {
  const n = (name || '').trim().replace(/\s+/g, ' ');
  if (!n) return '';
  if (n !== n.toUpperCase() && n !== n.toLowerCase()) return n;
  return n
    .toLowerCase()
    .split(' ')
    .map((w) => (KEEP_UPPER.test(w.toUpperCase()) ? w.toUpperCase() : w.replace(/(^|[-'.])([a-z])/g, (_m, p, c) => p + c.toUpperCase())))
    .join(' ');
}

/** "UNDERWRITING_REVIEW" → "Underwriting review" for status codes that have no specific label. */
export function humanizeCode(code?: string | null): string {
  const c = (code || '').trim();
  if (!c) return '';
  const s = c.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
