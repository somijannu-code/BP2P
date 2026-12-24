// Phase 94: the look of the public information pages (server-rendered; no browser code).
import React from 'react';
import type { Lang } from '@/lib/i18n';
import { translatePhrase, LEGAL_TRANSLATION_NOTE } from '@/lib/i18n';
import { LanguageProvider } from '@/lib/i18n/client';
import { formatIndiaDate } from '@/lib/ui/format';
import { DRAFT_NOTICE, pick, type Bi, type LegalDoc, type Section } from '@/lib/public/content';
import { PublicShell } from './PublicShell';

export function PublicPageFrame({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <LanguageProvider initialLang={lang} persist={false}>
      <PublicShell>{children}</PublicShell>
    </LanguageProvider>
  );
}

export function PageIntro({ lang, title, intro, children }: { lang: Lang; title: Bi; intro: Bi; children?: React.ReactNode }) {
  return (
    <header className="max-w-3xl space-y-3">
      <h1 className="text-3xl font-bold tracking-tight text-ink [text-wrap:balance] dark:text-white sm:text-4xl">{pick(lang, title)}</h1>
      <p className="text-base leading-relaxed text-ink-soft dark:text-slate-300">{pick(lang, intro)}</p>
      {children}
    </header>
  );
}

/** Legal text: English is always shown and prevails; in Hindi a convenience line follows it. */
function Text({ lang, text, legal }: { lang: Lang; text: Bi; legal: boolean }) {
  if (!legal) return <>{pick(lang, text)}</>;
  return (
    <>
      <span lang="en">{text.en}</span>
      {lang === 'hi' && <span lang="hi" className="mt-1 block text-[0.9em] text-ink-muted dark:text-slate-400">{text.hi}</span>}
    </>
  );
}

export function PublicSections({ lang, sections, legal = false }: { lang: Lang; sections: Section[]; legal?: boolean }) {
  return (
    <div className="space-y-9">
      {sections.map((s) => (
        <section key={s.id} aria-labelledby={`${s.id}-h`} id={s.id} className="scroll-mt-24 space-y-3">
          <h2 id={`${s.id}-h`} className="text-xl font-semibold text-ink dark:text-white"><Text lang={lang} text={s.title} legal={legal} /></h2>
          {s.blocks.map((b, i) => b.kind === 'p' ? (
            <p key={i} className="max-w-[70ch] leading-relaxed text-ink-soft dark:text-slate-300"><Text lang={lang} text={b.text} legal={legal} /></p>
          ) : (
            <ul key={i} className="max-w-[70ch] list-disc space-y-2 pl-5 leading-relaxed text-ink-soft marker:text-brand-600 dark:text-slate-300 dark:marker:text-brand-400">
              {b.items.map((it, j) => <li key={j}><Text lang={lang} text={it} legal={legal} /></li>)}
            </ul>
          ))}
        </section>
      ))}
    </div>
  );
}

export function LegalDocument({ lang, doc }: { lang: Lang; doc: LegalDoc }) {
  const tp = (s: string) => translatePhrase(lang, s);
  return (
    <article className="space-y-8">
      <PageIntro lang={lang} title={doc.title} intro={doc.intro}>
        <div role="note" className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="font-semibold">{pick(lang, DRAFT_NOTICE)}</p>
          <p>{tp('Version')} {doc.version.replace(/^v/, '')} · {formatIndiaDate(doc.date)}</p>
          {lang === 'hi' && <p>{LEGAL_TRANSLATION_NOTE}</p>}
        </div>
      </PageIntro>
      <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
        <nav aria-label={tp('On this page')} className="hidden lg:block">
          <ol className="sticky top-24 space-y-1 border-l border-rule text-sm dark:border-slate-800">
            {doc.sections.map((s) => (
              <li key={s.id}><a href={`#${s.id}`} className="block py-1 pl-3 text-ink-soft hover:text-brand-700 hover:underline dark:text-slate-300 dark:hover:text-brand-400">{pick(lang, s.title)}</a></li>
            ))}
          </ol>
        </nav>
        <PublicSections lang={lang} sections={doc.sections} legal />
      </div>
    </article>
  );
}
