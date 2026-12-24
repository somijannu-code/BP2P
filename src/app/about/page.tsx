// Phase 94: public page — Route: /about (no sign-in).
import Link from 'next/link';
import { PageIntro, PublicPageFrame, PublicSections } from '@/components/public/PublicText';
import { translatePhrase } from '@/lib/i18n';
import { getRequestLang } from '@/lib/i18n/server';
import { ABOUT_INTRO, ABOUT_SECTIONS, ABOUT_TITLE } from '@/lib/public/about';
import { publicMetadata } from '@/lib/public/pages';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => publicMetadata('/about');

export default async function AboutPage() {
  const lang = await getRequestLang();
  const tp = (s: string) => translatePhrase(lang, s);
  const link = 'font-semibold text-brand-700 hover:underline dark:text-brand-400';
  return (
    <PublicPageFrame lang={lang}>
      <article className="space-y-10">
        <PageIntro lang={lang} title={ABOUT_TITLE} intro={ABOUT_INTRO} />
        <PublicSections lang={lang} sections={ABOUT_SECTIONS} />
        <p className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href="/how-we-assess" className={link}>{tp('How we assess borrowers')}</Link>
          <Link href="/portfolio-performance" className={link}>{tp('Portfolio performance')}</Link>
          <Link href="/contact" className={link}>{tp('Contact and complaints')}</Link>
        </p>
      </article>
    </PublicPageFrame>
  );
}
