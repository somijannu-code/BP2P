// =============================================================================
// Phase 74: public help centre — Route: /help (no sign-in). Plain-language answers on how lending
// works, risks, fees, EMIs, NPA, defaults, cooling-off, KYC, limits and complaints, built from the
// platform's own settings.
// =============================================================================
import Link from 'next/link';
import type { Metadata } from 'next';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { helpArticles } from '@/lib/help/articles';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';
import { registeredNameLine } from '@/lib/company/details';
import { publicCompany } from '@/lib/company/public-details';
import { grievanceContact } from '@/lib/public/grievance-contact';
import { publicMetadata } from '@/lib/public/pages';
import { PublicLinks } from '@/components/public/PublicLinks';
import { HelpCentre } from '@/components/help/HelpCentre';
import { helpArticlesHi } from '@/lib/help/articles-hi';
import { getRequestLang } from '@/lib/i18n/server';
import { translator } from '@/lib/i18n';
import { LanguageProvider, LanguageSwitch } from '@/lib/i18n/client';

export const dynamic = 'force-dynamic';
export const generateMetadata = (): Metadata => publicMetadata('/help');

export default async function HelpPage() {
  const grievance = await grievanceContact();
  const { company } = await publicCompany();
  const english = helpArticles(grievance);
  const lang = await getRequestLang();
  const hi = lang === 'hi';
  const t = translator(lang);
  const articles = hi ? helpArticlesHi(grievance) : english;
  return (
    <LanguageProvider initialLang={lang} persist={false}>
    <main id="main" className="mx-auto max-w-3xl space-y-8 px-4 py-10 sm:px-6">
      <header className="bkc-card p-6 space-y-3">
        <p><Link href="/" aria-label="Bankscart home" className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><BankscartLogo variant="full" size="sm" /></Link></p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-semibold text-ink dark:text-white">{t('help.title')}</h1>
          <LanguageSwitch />
        </div>
        <p className="text-ink-soft dark:text-slate-300">{t('help.subtitle')}</p>
        {hi && <p className="text-xs italic text-ink-muted">{t('lang.legalNote')}</p>}
      </header>

      <HelpCentre articles={articles} englishArticles={hi ? english : undefined} />

      <footer className="space-y-1 border-t border-rule pt-4 text-xs text-ink-muted dark:border-slate-800">
        <PublicLinks lang={lang} here="/help" />
        <p>
          {t('help.seeAlso')} <Link href="/portfolio-performance" className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t('help.perfLink')}</Link>{t('help.perfSuffix')}
        </p>
        {hi && (
          <>
            {!company && <p>{t('shell.registeredName')}</p>}
            <p>{t('shell.rbiCaveat')}</p>
          </>
        )}
        <p lang="en">{company ? registeredNameLine(company) : REGISTERED_NAME_LINE}</p>
        <p lang="en">{RBI_CAVEAT}</p>
      </footer>
    </main>
    </LanguageProvider>
  );
}
