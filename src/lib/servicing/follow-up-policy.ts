// Phase 95: the rules for following up overdue loans, shared by the screen and the API.
// Fair practices: contact only between 8 am and 7 pm India time, about overdue loans only, in plain and civil words.
// Nothing here contacts anyone: staff log what they did.

export const FOLLOW_UP_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'] as const;

export const CONTACT_CHANNELS = { PHONE: 'Phone call', EMAIL: 'Email', MESSAGE: 'Text message', LETTER: 'Letter', MEETING: 'Meeting' } as const;
export const CONTACT_OUTCOMES = {
  SPOKE: 'Spoke to the borrower', PROMISED_TO_PAY: 'Promised to pay', NO_ANSWER: 'No answer', ASKED_TO_CALL_LATER: 'Asked us to call later',
  SAYS_ALREADY_PAID: 'Says they have paid', DISPUTES_AMOUNT: 'Disputes the amount', CANNOT_PAY_NOW: 'Cannot pay right now', WRONG_CONTACT: 'Wrong number or address',
} as const;
export type ContactChannel = keyof typeof CONTACT_CHANNELS;
export type ContactOutcome = keyof typeof CONTACT_OUTCOMES;
export type PromiseState = 'OPEN' | 'KEPT' | 'BROKEN';

export const NOTE_MIN = 10;
export const NOTE_MAX = 1000;
/** A contact can be logged up to this many days after it happened. */
export const LOG_WITHIN_DAYS = 7;
export const FIRST_MINUTE = 8 * 60;
export const LAST_MINUTE = 19 * 60;

/** Date and time on the clock in India. */
export function indiaClock(at: Date): { date: string; time: string; seconds: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, seconds: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second) };
}

export function withinContactHours(at: Date): boolean {
  const { seconds } = indiaClock(at);
  return seconds >= FIRST_MINUTE * 60 && seconds <= LAST_MINUTE * 60;
}

/** "2026-12-23T18:45", as typed on a clock in India. Null when it is not a real date and time. */
export function parseIndiaDateTime(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const at = new Date(`${v}:00+05:30`);
  if (Number.isNaN(at.getTime())) return null;
  const c = indiaClock(at);
  return `${c.date}T${c.time}` === v ? at : null;
}
