// =============================================================================
// Phase 98: the same name spelled differently in English letters ("Mohammad" / "Mohammed", "Shaikh" / "Sheikh").
// Used only to send a customer to a person: a spelling match is never more than "possible", and nothing is cleared by it.
// Two names are taken as one name spelled two ways when, in any order, every word pairs up and at least two words do.
// Two words pair up when they have the same consonants in the same order after common transliteration differences are
// evened out, and differ in only a few letters. Courtesy titles are ignored, and a leading or lone "Mohammad" may be missing.
// One-word names are left to the exact comparison: a single common word would match far too many people.
// =============================================================================
import { normalizeName } from './un-sanctions-refresh';

/** Part of the fingerprint of a check: changing the rules makes everyone due to be checked again. */
export const NAME_MATCHING_VERSION = 'names-3';

const TITLES = new Set(['MR', 'MRS', 'MS', 'DR', 'SHRI', 'SRI', 'SMT', 'HAJI', 'HAJJI', 'HAFIZ', 'HAFEEZ', 'HAFEZ', 'MAULANA', 'MAULVI', 'MOLVI', 'MUFTI', 'QARI', 'MULLAH', 'MULLA', 'USTAD', 'ENGINEER', 'DOCTOR']);
const MOHAMMAD = /^(M[OU]?H?A?M+[AEUI]?[DT]|M[OU]HD|MD|MOHMD|MHD)$/;
const PARTICLES = new Set(['UR', 'UL', 'AL', 'EL', 'BIN', 'IBN', 'S', 'O']);

/** Evens out spellings that sound the same. */
function fold(w: string): string {
  if (/\d/.test(w)) return w;
  if (/^ABD[UOE][LRSZNTD]$/.test(w)) return 'ABDUL'; // Abdur Rahman, Abdus Salam
  if (/^S(A|AI|E)?Y+[EI]+D$/.test(w)) return 'SYED';
  if (/^DA+[WVUO]+[OU]*D$/.test(w)) return 'DAUD'; // Dawood, Dawud, Daud
  return w.replace(/SH/g, '$').replace(/PH/g, 'F').replace(/CK|Q/g, 'K').replace(/W/g, 'V').replace(/X/g, 'KS').replace(/EE|IE|EI/g, 'I').replace(/OO|OU|O/g, 'U')
    .replace(/([KGDTB])H/g, '$1').replace(/C(?!H)/g, 'K').replace(/Z/g, 'J').replace(/Y$/, 'I').replace(/(.)\1+/g, '$1').replace(/(?<=.{2})H$/, '');
}
/** First letter (E and I count the same), then the consonants. */
const bones = (f: string) => (f[0] === 'E' ? 'I' : f[0]) + f.slice(1).replace(/[AEIUY]/g, '');

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

interface Word { f: string; b: string }
export interface NameShape { words: Word[]; mohammads: number; joined: Word | null }

const word = (w: string): Word => { const f = fold(w); return { f, b: bones(f) }; };

export function nameShape(name: string): NameShape | null {
  const all = normalizeName(name).split(' ').filter((w) => w && !TITLES.has(w));
  const rest = all.filter((w) => !MOHAMMAD.test(w));
  const words = rest.filter((w) => !PARTICLES.has(w));
  if (!all.length) return null;
  return { words: words.map(word), mohammads: all.length - rest.length, joined: rest.length ? word(rest.join('')) : null };
}

/** "Kumar" and "Kumari", "Amit" and "Amita" are different names, not spellings. */
const endsAlike = (a: string, b: string) => /[AIU]$/.test(a) === /[AIU]$/.test(b);

const samePart = (a: Word, b: Word): boolean => a.f === b.f || (endsAlike(a.f, b.f) && !/\d/.test(a.f + b.f) && a.b === b.b && distance(a.f, b.f) <= Math.max(1, Math.floor(Math.max(a.f.length, b.f.length) / 3)));

/** Every word of one pairs with a different word of the other. */
function pairUp(a: Word[], b: Word[]): boolean {
  if (a.length !== b.length) return false;
  const used = new Set<number>();
  const place = (i: number): boolean => {
    if (i === a.length) return true;
    for (let j = 0; j < b.length; j++) {
      if (used.has(j) || !samePart(a[i], b[j])) continue;
      used.add(j);
      if (place(i + 1)) return true;
      used.delete(j);
    }
    return false;
  };
  return a.length <= 8 && place(0);
}

export function sameNameSpelledDifferently(a: NameShape, b: NameShape): boolean {
  const total = Math.min(a.words.length + Math.min(1, a.mohammads), b.words.length + Math.min(1, b.mohammads));
  if (total < 2) return false;
  // "Mohammad Khan" and "Khan" are not enough alike; "Mohammad Anis Shaikh" and "Anis Shaikh" are.
  const mohammadOk = a.mohammads > 0 === b.mohammads > 0 || Math.min(a.words.length, b.words.length) >= 2;
  if (mohammadOk && pairUp(a.words, b.words)) return true;
  // The same letters written together or apart: "Abdul Rauf" / "Abdulrauf", "Zaki-ur-Rehman" / "Zakiur Rahman".
  return mohammadOk && Boolean(a.joined && b.joined && a.joined.f.length >= 8 && a.joined.b === b.joined.b && endsAlike(a.joined.f, b.joined.f) && distance(a.joined.f, b.joined.f) <= Math.floor(a.joined.f.length / 5));
}
