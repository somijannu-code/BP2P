// Phase 94: how the credit score works — Route: /how-we-assess (no sign-in).
// RBI NBFC-P2P Directions, 2025, para 40(3)(i): the credit assessment or score method must be public.
import { PageIntro, PublicPageFrame, PublicSections } from '@/components/public/PublicText';
import { translatePhrase } from '@/lib/i18n';
import { getRequestLang } from '@/lib/i18n/server';
import { PRICING_POLICY_NOTICE } from '@/lib/pricing/draft-pricing-policy';
import { pick } from '@/lib/public/content';
import { AFTER_SCORE, ASSESS_INTRO, ASSESS_TITLE, BEFORE_SCORE, NOT_A_BUREAU_SCORE, policyChecks } from '@/lib/public/how-we-assess';
import { publicMetadata } from '@/lib/public/pages';
import { gradeRows, SCORE_MAX, SCORE_PARTS, SCORE_START } from '@/lib/public/score-method';
import { UnderwritingService } from '@/lib/underwriting/service';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => publicMetadata('/how-we-assess');

const H2 = 'text-xl font-semibold text-ink dark:text-white';
const BODY = 'max-w-[70ch] leading-relaxed text-ink-soft dark:text-slate-300';

export default async function HowWeAssessPage() {
  const lang = await getRequestLang();
  const tp = (s: string) => translatePhrase(lang, s);
  const policy = await UnderwritingService.getPolicy().catch(() => null);
  return (
    <PublicPageFrame lang={lang}>
      <article className="space-y-10">
        <PageIntro lang={lang} title={ASSESS_TITLE} intro={ASSESS_INTRO}>
          <p role="note" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">{pick(lang, NOT_A_BUREAU_SCORE)}</p>
        </PageIntro>

        <PublicSections lang={lang} sections={BEFORE_SCORE} />

        <section aria-labelledby="grades-h" className="space-y-3">
          <h2 id="grades-h" className={H2}>{tp('What the grades mean')}</h2>
          <div className="overflow-x-auto rounded-xl border border-rule bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{tp('Grades, scores and interest rates')}</caption>
              <thead className="border-b border-rule text-xs text-ink-muted dark:border-slate-800 dark:text-slate-400">
                <tr><th scope="col" className="px-3 py-3 sm:px-4">{tp('Grade')}</th><th scope="col" className="px-3 py-3 sm:px-4">{tp('Score')}</th><th scope="col" className="px-3 py-3 sm:px-4">{tp('Interest a year')}</th><th scope="col" className="hidden px-4 py-3 sm:table-cell">{tp('In short')}</th></tr>
              </thead>
              <tbody className="divide-y divide-rule dark:divide-slate-800">
                {gradeRows().map((g) => (
                  <tr key={g.grade} className="align-top text-ink dark:text-slate-100">
                    <th scope="row" className="px-3 py-3 text-base font-bold sm:px-4">{g.grade}</th>
                    <td className="px-3 py-3 sm:px-4">{pick(lang, g.scores)}</td>
                    <td className="money px-3 py-3 sm:px-4">{g.ratePct}</td>
                    <td className="hidden px-4 py-3 text-ink-soft dark:text-slate-300 sm:table-cell">{pick(lang, g.meaning)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-ink-muted dark:text-slate-400">{tp(PRICING_POLICY_NOTICE)} {tp('The rate is what the borrower agrees to pay. It is not a promised return to a lender.')}</p>
        </section>

        <section aria-labelledby="score-h" className="space-y-3">
          <h2 id="score-h" className={H2}>{tp('How the score adds up')}</h2>
          <p className={BODY}>{tp('Everyone starts at')} {SCORE_START}. {tp('Points are added for five things. The highest score is')} {SCORE_MAX}.</p>
          <div className="grid gap-4 md:grid-cols-2">
            {SCORE_PARTS.map((part) => (
              <div key={part.id} className="rounded-xl border border-rule bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-semibold text-ink dark:text-white">{pick(lang, part.title)}</h3>
                <dl className="mt-2 divide-y divide-rule text-sm dark:divide-slate-800">
                  {part.steps.map((st) => (
                    <div key={st.when.en} className="flex justify-between gap-4 py-1.5">
                      <dt className="text-ink-soft dark:text-slate-300">{pick(lang, st.when)}</dt>
                      <dd className="money shrink-0 text-ink dark:text-slate-100">+{st.points}</dd>
                    </div>
                  ))}
                </dl>
                {part.id === 'checks' && <p className="mt-1 text-xs text-ink-muted dark:text-slate-400">{tp('These three can all be earned together.')}</p>}
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="policy-h" className="space-y-3">
          <h2 id="policy-h" className={H2}>{tp('What a request must meet')}</h2>
          {policy ? (
            <ul className={`${BODY} list-disc space-y-2 pl-5 marker:text-brand-600`}>
              {policyChecks(policy).map((x) => <li key={x.en}>{pick(lang, x)}</li>)}
            </ul>
          ) : (
            <p className={BODY}>{tp('The current limits can’t be shown right now. Please try again later.')}</p>
          )}
          <p className={BODY}>{tp('Breaking an RBI limit stops a request. Missing one of our own limits means staff look closely or say no.')}</p>
        </section>

        <PublicSections lang={lang} sections={AFTER_SCORE} />
      </article>
    </PublicPageFrame>
  );
}
