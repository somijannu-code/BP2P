// =============================================================================
// Phase 75: lightweight, dependency-free translations (English default, Hindi optional).
// - Flat, typed message keys; `{name}` placeholders.
// - English is always the authoritative text for legal and regulatory wording; the Hindi
//   version is a convenience translation and says so (LEGAL_TRANSLATION_NOTE).
// - Missing or empty Hindi strings fall back to English, so a gap never shows a blank.
// =============================================================================
import { en, type MessageKey } from './en';
import { hi } from './hi';
import { PHRASES_HI } from './phrases-hi';

export type Lang = 'en' | 'hi';
export type { MessageKey };
export const LANGS: Lang[] = ['en', 'hi'];
export const DEFAULT_LANG: Lang = 'en';
export const LANG_COOKIE = 'bkc_lang';
export const LANG_LABELS: Record<Lang, string> = { en: 'English', hi: 'हिन्दी' };

const DICTS: Record<Lang, Partial<Record<MessageKey, string>>> = { en, hi };

export function normaliseLang(v: unknown): Lang {
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'hi' ? 'hi' : 'en';
}

export function interpolate(s: string, vars?: Record<string, string | number | null | undefined>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

/** Translate a key into a language, falling back to English. */
export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number | null | undefined>): string {
  const v = DICTS[lang]?.[key];
  return interpolate(v && v.trim() ? v : en[key], vars);
}

/**
 * Translate a fixed English UI phrase. The English text itself is the key, so English output is
 * always exactly the original text; a phrase with no Hindi entry falls back to English.
 */
export function translatePhrase(lang: Lang, phrase: string): string {
  if (lang !== 'hi') return phrase;
  const v = PHRASES_HI[phrase];
  return v && v.trim() ? v : phrase;
}

/** A bound translator: `const t = translator('hi'); t('nav.home')`. */
export function translator(lang: Lang) {
  return (key: MessageKey, vars?: Record<string, string | number | null | undefined>) => translate(lang, key, vars);
}

/** Server-side `t` in English (default) — for code paths with no language context. */
export const t = translator(DEFAULT_LANG);

/** Placeholders used in a string, sorted — tests use this to check translations keep them. */
export function placeholders(s: string): string[] {
  return [...new Set((s.match(/\{(\w+)\}/g) || []))].sort();
}

/** Shown beside any Hindi rendering of legal or regulatory text. */
export const LEGAL_TRANSLATION_NOTE = 'हिन्दी अनुवाद केवल सुविधा के लिए है; अंग्रेज़ी संस्करण मान्य होगा';

/** Read the language from a raw Cookie header (server routes, edge-safe). */
export function langFromCookieHeader(cookieHeader: string | null | undefined): Lang {
  const m = /(?:^|;\s*)bkc_lang=([^;]+)/.exec(cookieHeader || '');
  return normaliseLang(m ? decodeURIComponent(m[1]) : DEFAULT_LANG);
}
