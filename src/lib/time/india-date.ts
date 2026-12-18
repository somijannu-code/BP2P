// A DATE column's calendar day (YYYY-MM-DD) as India sees it.
// node-postgres turns a DATE into a Date at local midnight; toISOString() then shifts it to the
// previous day whenever the server runs east of UTC (e.g. in India). Formatting in Asia/Kolkata
// returns the stored calendar day whether the server runs in IST or UTC.
export function indiaDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') return v.slice(0, 10);
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
