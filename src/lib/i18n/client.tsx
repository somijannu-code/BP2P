'use client';
// =============================================================================
// Phase 75: client language context. The server layout passes the cookie value as `initialLang` so
// the first render is already in the right language (no flash, no hydration mismatch). Changing the
// language sets the cookie, saves it to the signed-in customer's profile (best effort) and refreshes.
// When no cookie is set yet, the saved profile choice is fetched once and applied (other devices).
// =============================================================================
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { LANG_COOKIE, LEGAL_TRANSLATION_NOTE, interpolate, normaliseLang, translate, translatePhrase, type Lang, type MessageKey } from './index';
import { LEGAL_PHRASES_HI } from './phrases-hi';
import { setUiLang } from './current';

type Vars = Record<string, string | number | null | undefined>;
interface I18nValue {
  lang: Lang;
  t: (key: MessageKey, vars?: Vars) => string;
  /** Translate a fixed English UI phrase (the English text is the key; English is returned unchanged). */
  tp: (phrase: string) => string;
  /** Same as tp, for a phrase with {placeholders}: tpv('{n} days overdue', { n: 5 }). */
  tpv: (phrase: string, vars: Vars) => string;
  setLang: (lang: Lang) => Promise<void>;
}

const I18nContext = createContext<I18nValue>({
  lang: 'en',
  t: (key, vars) => translate('en', key, vars),
  tp: (phrase) => phrase,
  tpv: (phrase, vars) => interpolate(phrase, vars),
  setLang: async () => undefined,
});

function writeCookie(lang: Lang) {
  try {
    document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // ignore
  }
}

function hasCookie(): boolean {
  try {
    return new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=`).test(document.cookie);
  } catch {
    return true;
  }
}

export function LanguageProvider({ initialLang = 'en', persist = true, children }: { initialLang?: Lang; persist?: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const [lang, setLangState] = useState<Lang>(normaliseLang(initialLang));
  // Plain helpers (friendlyErrorMessage) follow the portal's language; staff screens stay English.
  setUiLang(lang);
  useEffect(() => () => setUiLang('en'), []);

  useEffect(() => {
    if (!persist || hasCookie()) return;
    let cancelled = false;
    fetch('/api/v1/me/language', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const saved = normaliseLang(d?.language);
        if (cancelled || !d?.success) return;
        writeCookie(saved);
        if (saved !== lang) {
          setLangState(saved);
          router.refresh();
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try { document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'; } catch { /* ignore */ }
  }, [lang]);

  const setLang = useCallback(async (next: Lang) => {
    const l = normaliseLang(next);
    writeCookie(l);
    setLangState(l);
    if (persist) {
      await fetch('/api/v1/me/language', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({ language: l }),
      }).catch(() => undefined);
    }
    router.refresh();
  }, [persist, router]);

  const value = useMemo<I18nValue>(() => ({ lang, t: (key, vars) => translate(lang, key, vars), tp: (phrase) => translatePhrase(lang, phrase), tpv: (phrase, vars) => interpolate(translatePhrase(lang, phrase), vars), setLang }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

/** English / हिन्दी switch. */
export function LanguageSwitch({ className = '' }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="group" aria-label={t('lang.switchLabel')} className={`inline-flex rounded-lg border border-rule text-xs font-medium dark:border-slate-700 ${className}`}>
      {(['en', 'hi'] as Lang[]).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          onClick={() => { if (lang !== l) void setLang(l); }}
          className={`px-2.5 py-1.5 first:rounded-l-lg last:rounded-r-lg ${lang === l ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
        >
          {l === 'en' ? 'English' : 'हिन्दी'}
        </button>
      ))}
    </div>
  );
}

/** Shows the authoritative English beneath a Hindi rendering of legal text. */
export function EnglishOriginal({ children }: { children: React.ReactNode }) {
  const { lang } = useI18n();
  if (lang !== 'hi') return null;
  return (
    <details className="mt-2 text-xs text-ink-muted">
      <summary className="cursor-pointer">English (authoritative)</summary>
      <div lang="en" className="mt-1 space-y-1">{children}</div>
    </details>
  );
}

/**
 * A legal or regulatory sentence (a declaration the customer ticks, a consent, a risk notice). The English
 * text is always shown and is the authoritative version; in Hindi a convenience translation appears beneath
 * it with the note that the English version prevails. English output is exactly the original text.
 */
export function LegalPhrase({ text }: { text: string }) {
  const { lang } = useI18n();
  const hindi = lang === 'hi' ? LEGAL_PHRASES_HI[text] : undefined;
  if (!hindi) return <>{text}</>;
  return (
    <>
      {text}
      <span lang="hi" className="block mt-1 text-[11px] leading-snug text-ink-muted">
        {hindi} <em>({LEGAL_TRANSLATION_NOTE})</em>
      </span>
    </>
  );
}
