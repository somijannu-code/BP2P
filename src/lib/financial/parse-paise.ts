/**
 * Strictly parses a positive whole-integer paise amount from JSON input.
 * Rejects decimals, scientific notation, NaN, booleans, arrays, zero, and negatives.
 */
export function parsePositivePaise(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value > 0n ? value : null;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    return BigInt(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = BigInt(trimmed);
    return parsed > 0n ? parsed : null;
  }
  return null;
}
