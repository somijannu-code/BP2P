// Phase 77: the language the customer portal is showing right now, for plain helpers that run outside React
// (friendlyErrorMessage). Set by LanguageProvider; English everywhere else (server, staff screens).
import type { Lang } from './index';

let current: Lang = 'en';

export function getUiLang(): Lang {
  return typeof window === 'undefined' ? 'en' : current;
}

export function setUiLang(lang: Lang): void {
  current = lang === 'hi' ? 'hi' : 'en';
}
