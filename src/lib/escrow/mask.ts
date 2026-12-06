// Bank-account masking for escrow records (Phase 65D, finding F65-2).
// Escrow tables store only masked numbers; a live adapter must resolve the full number from the
// encrypted, verified bank record at call time and never persist it.
export const MASKED_ACCOUNT_RE = /^[X*][X* -]*[0-9]{0,4}$/;

export function maskAccountNumber(value: string): string {
  const v = String(value || '').trim();
  if (MASKED_ACCOUNT_RE.test(v)) return v;
  const digits = v.replace(/[^0-9]/g, '');
  return `XXXX-XXXX-${digits.slice(-4)}`;
}
