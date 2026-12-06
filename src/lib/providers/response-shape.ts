// Redacted response "shape" for reviewing a provider's live response format (Phase 65).
// Field names and types are kept; only status-type values are shown; everything else
// (names, identifiers, dates, numbers in identifiers) is masked.
const REVEAL_KEY = /(^|_)(status|sub_code|code|category|type|valid|linked|seeding|seeded|exists|match|is_live|message)$/i;

export function responseShape(value: unknown, key = ''): unknown {
  if (value === null || value === undefined) return value === null ? null : '<undefined>';
  if (Array.isArray(value)) return value.length ? [responseShape(value[0], key)] : [];
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = responseShape(v, k);
    return out;
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return REVEAL_KEY.test(key) ? value : '<number>';
  const s = String(value);
  if (REVEAL_KEY.test(key) && s.length <= 40 && !/\d{4,}/.test(s)) return s;
  return `<string len=${s.length}>`;
}
