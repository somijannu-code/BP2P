// =============================================================================
// Phase 74: public help centre — Route: /help (no sign-in). Plain-language answers on how lending
// works, risks, fees, EMIs, NPA, defaults, cooling-off, KYC, limits and complaints, built from the
// platform's own settings.
// =============================================================================
import Link from 'next/link';
import type { Metadata } from 'next';
import { GrievanceRedressalService } from '@/lib/compliance/grievance';
import { helpArticles, type GrievanceContact } from '@/lib/help/articles';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';
import { HelpCentre } from '@/components/help/HelpCentre';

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
  const articles = helpArticles(await grievanceContact());
  return (
    <main id="main" className="mx-auto max-w-3xl space-y-8 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <p className="text-sm font-medium text-brand-700 dark:text-brand-300"><Link href="/" className="hover:underline">Bankscart</Link></p>
        <h1 className="text-3xl font-semibold text-ink dark:text-white">Help centre</h1>
        <p className="text-ink-soft dark:text-slate-300">Answers about lending and borrowing on Bankscart, in plain words.</p>
      </header>

      <HelpCentre articles={articles} />

      <footer className="space-y-1 border-t border-rule pt-4 text-xs text-ink-muted dark:border-slate-800">
        <p>
          See also <Link href="/portfolio-performance" className="font-medium text-brand-700 hover:underline dark:text-brand-300">portfolio performance</Link>, published every month.
        </p>
        <p>{REGISTERED_NAME_LINE}</p>
        <p>{RBI_CAVEAT}</p>
      </footer>
    </main>
  );
}
