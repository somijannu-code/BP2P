// Phase 95: CSV for staff list exports. Same rules as the continuity register's CSV (registerToCsv):
// every cell quoted, and text a spreadsheet would run as a formula is neutralised.

const cell = (v: unknown): string => {
  const t = v === null || v === undefined ? '' : String(v);
  const plainNumber = /^-?\d+(\.\d+)?$/.test(t);
  // A leading space does not stop a spreadsheet from reading a formula, so look past it.
  const safe = !plainNumber && /^\s*[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function toCsv(head: string[], rows: unknown[][]): string {
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Paise as rupees with two decimals, by whole-number arithmetic. Empty when there is no amount. */
export function csvRupees(paise: unknown): string {
  if (paise === null || paise === undefined || paise === '') return '';
  const n = BigInt(String(paise));
  const a = n < 0n ? -n : n;
  return `${n < 0n ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}
