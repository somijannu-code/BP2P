'use client';
// Phase 74: searchable help centre (articles come from the server, built from platform settings).
import React, { useMemo, useState } from 'react';
import type { HelpArticle, HelpAudience } from '@/lib/help/articles';
import { useI18n } from '@/lib/i18n/client';

const AUDIENCES: Array<'All' | HelpAudience> = ['All', 'Lenders', 'Borrowers'];

export function HelpCentre({ articles, englishArticles }: { articles: HelpArticle[]; englishArticles?: HelpArticle[] }) {
  const { t: tr } = useI18n();
  const englishById = useMemo(() => new Map((englishArticles || []).map((a) => [a.id, a])), [englishArticles]);
  const audienceLabel = (a: HelpAudience | 'All') => (a === 'All' || a === 'Everyone' ? tr('help.everyone') : a === 'Lenders' ? tr('help.lenders') : tr('help.borrowers'));
  const [q, setQ] = useState('');
  const [who, setWho] = useState<'All' | HelpAudience>('All');
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return articles.filter((a) => (who === 'All' || a.audience === who || a.audience === 'Everyone')
      && words.every((w) => `${a.question} ${a.answer.join(' ')} ${a.topic} ${englishById.get(a.id)?.question || ''} ${(englishById.get(a.id)?.answer || []).join(' ')}`.toLowerCase().includes(w)));
  }, [articles, q, who, englishById]);
  const topics = [...new Set(shown.map((a) => a.topic))];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="flex-1">
          <span className="sr-only">{tr('help.search')}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('help.searchPlaceholder')}
            className="w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
        </label>
        <div role="group" aria-label={tr('help.showFor')} className="flex gap-1">
          {AUDIENCES.map((a) => (
            <button key={a} type="button" aria-pressed={who === a} onClick={() => setWho(a)}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${who === a ? 'bg-brand-600 text-white' : 'border border-rule text-ink-soft dark:border-slate-700 dark:text-slate-300'}`}>
              {audienceLabel(a)}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 && <p className="text-sm text-ink-soft">{tr('help.noMatch', { q })}</p>}

      {topics.map((t) => (
        <section key={t} aria-labelledby={`topic-${t}`} className="space-y-2">
          <h2 id={`topic-${t}`} className="text-lg font-semibold text-ink dark:text-white">{t}</h2>
          <div className="divide-y divide-rule rounded-xl border border-rule bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {shown.filter((a) => a.topic === t).map((a) => (
              <details key={a.id} id={a.id} className="group px-4 py-3">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-medium text-ink dark:text-white">
                  <span>{a.question}</span>
                  <span className="shrink-0 text-xs font-normal text-ink-muted">{a.audience === 'Everyone' ? '' : audienceLabel(a.audience)}</span>
                </summary>
                <div className="mt-2 space-y-2 text-sm text-ink-soft dark:text-slate-300">
                  {a.answer.map((p, i) => <p key={i}>{p}</p>)}
                  {englishById.get(a.id) && (
                    <details className="text-xs text-ink-muted">
                      <summary className="cursor-pointer">{tr('help.englishOriginal')}</summary>
                      <div lang="en" className="mt-1 space-y-1">
                        <p className="font-medium">{englishById.get(a.id)!.question}</p>
                        {englishById.get(a.id)!.answer.map((p, i) => <p key={i}>{p}</p>)}
                      </div>
                    </details>
                  )}
                </div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
