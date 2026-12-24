// Phase 94: how the public information pages hold their text. Every sentence is an English/Hindi pair kept side by
// side, so a change to one is seen next to the other. On legal pages the English is authoritative and the Hindi is
// shown beneath it as a convenience line; on the other pages the reader's language is shown on its own.
import type { Lang } from '@/lib/i18n';

export interface Bi { en: string; hi: string }
export type Block = { kind: 'p'; text: Bi } | { kind: 'ul'; items: Bi[] };
export interface Section { id: string; title: Bi; blocks: Block[] }
export interface LegalDoc {
  slug: 'terms' | 'privacy' | 'fair-practices-code';
  title: Bi;
  intro: Bi;
  /** Same version as the consent recorded at sign-up (consent_purposes.version) for the Terms and Privacy notice. */
  version: string;
  /** India calendar date of this text (YYYY-MM-DD). */
  date: string;
  sections: Section[];
}

export const p = (en: string, hi: string): Block => ({ kind: 'p', text: { en, hi } });
export const ul = (...items: Array<[string, string]>): Block => ({ kind: 'ul', items: items.map(([en, hi]) => ({ en, hi })) });
export const section = (id: string, title: [string, string], ...blocks: Block[]): Section => ({ id, title: { en: title[0], hi: title[1] }, blocks });
export const pick = (lang: Lang, b: Bi): string => (lang === 'hi' ? b.hi : b.en);

/** Every sentence pair of a set of sections, for the translation checks. */
export function allPairs(sections: Section[]): Bi[] {
  return sections.flatMap((s) => [s.title, ...s.blocks.flatMap((b) => (b.kind === 'p' ? [b.text] : b.items))]);
}

export const DRAFT_NOTICE: Bi = {
  en: 'Draft: awaiting Board and legal approval',
  hi: 'ड्राफ़्ट: बोर्ड और क़ानूनी मंज़ूरी का इंतज़ार',
};
