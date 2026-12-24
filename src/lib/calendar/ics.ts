// Phase 94: a calendar file (RFC 5545) of all-day events. Dates are India calendar dates, so an EMI due on the 5th is on
// the 5th wherever the calendar is opened. Text lines are escaped, folded at 75 bytes and end in CRLF, as the format asks.

export interface CalendarEvent {
  /** Stable id: importing the file again updates the event instead of adding a second one. */
  uid: string;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  details: string;
  /** Reminders as days before the date, at 9 am. 0 is the day itself. */
  remindDaysBefore?: number[];
}

const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Splits a line longer than 75 bytes, never inside a character. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > 75) {
      out.push(current);
      current = ' ';
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n');
}

const compact = (date: string) => date.replace(/-/g, '');
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const nineAm = (daysBefore: number) => (daysBefore <= 0 ? 'PT9H' : daysBefore === 1 ? '-PT15H' : `-P${daysBefore - 1}DT15H`);

export function buildCalendar(name: string, events: CalendarEvent[], now: Date = new Date()): string {
  const stamp = `${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bankscart//Due dates//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeText(name)}`];
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new Error(`INVALID_CALENDAR_DATE: ${e.date}`);
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@bankscart.com`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.date))}`,
      `SUMMARY:${escapeText(e.title)}`, `DESCRIPTION:${escapeText(e.details)}`, 'TRANSP:TRANSPARENT');
    for (const d of e.remindDaysBefore ?? []) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:${nineAm(d)}`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

export function calendarHeaders(fileName: string): Record<string, string> {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100);
  return { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${safe}.ics"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
}
