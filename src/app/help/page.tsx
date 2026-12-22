// =============================================================================
// Phase 74: public help centre — Route: /help (no sign-in). Plain-language answers on how lending
// works, risks, fees, EMIs, NPA, defaults, cooling-off, KYC, limits and complaints, built from the
// platform's own settings.
// =============================================================================
import Link from 'next/link';
import type { Metadata } from 'next';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { GrievanceRedressalService } from '@/lib/compliance/grievance';
import { helpArticles, type GrievanceContact } from '@/lib/help/articles';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';
import { HelpCentre } from '@/components/help/HelpCentre';
import { helpArticlesHi } from '@/lib/help/articles-hi';
import { getRequestLang } from '@/lib/i18n/server';
import { translator } from '@/lib/i18n';
import { LanguageProvider, LanguageSwitch } from '@/lib/i18n/client';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Help centre | Bankscart' };

async function grievanceContact(): Promise<GrievanceContact> {
  try {
    const g = await GrievanceRedressalService.getGovernanceConfig();
    // Never show placeholder contact details as if they were real.
    if (g.configStatus === 'CONFIGURED') return { configured: true, name: g.officerName, email: g.email || null, telephone: g.telephone || null };
  } catch {
    // fall through
  }
  return { configured: false, name: 'To be appointed', email: null, telephone: null };
}

export default async function HelpPage() {
  const grievance = await grievanceContact();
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
        <p>
          {t('help.seeAlso')} <Link href="/portfolio-performance" className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t('help.perfLink')}</Link>{t('help.perfSuffix')}
        </p>
        {hi && (
          <>
            <p>{t('shell.registeredName')}</p>
            <p>{t('shell.rbiCaveat')}</p>
          </>
        )}
        <p lang="en">{REGISTERED_NAME_LINE}</p>
        <p lang="en">{RBI_CAVEAT}</p>
      </footer>
    </main>
    </LanguageProvider>
  );
}
