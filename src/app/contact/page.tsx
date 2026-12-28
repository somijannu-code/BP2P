// Phase 94: public page — Route: /contact (no sign-in). RBI NBFC-P2P Directions, 2025, paras 51–53.
import Link from 'next/link';
import { PageIntro, PublicPageFrame, PublicSections } from '@/components/public/PublicText';
import { translatePhrase } from '@/lib/i18n';
import { getRequestLang } from '@/lib/i18n/server';
import { COMPLAINT_STEPS, CONTACT_INTRO, CONTACT_TITLE, ESCALATE_SECTION, FRAUD_SECTION } from '@/lib/public/contact';
import { publicCompany } from '@/lib/company/public-details';
import { grievanceContact } from '@/lib/public/grievance-contact';
import { publicMetadata } from '@/lib/public/pages';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => publicMetadata('/contact');

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-ink-muted dark:text-slate-400">{label}</dt>
      <dd className="text-ink dark:text-slate-100">{children}</dd>
    </div>
  );
}

export default async function ContactPage() {
  const lang = await getRequestLang();
  const { company } = await publicCompany();
  const tp = (s: string) => translatePhrase(lang, s);
  const officer = await grievanceContact();
  const link = 'font-semibold text-brand-700 hover:underline dark:text-brand-400';
  const publicEmail = officer.email || (process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL || '').trim();
  const card = 'max-w-3xl divide-y divide-rule rounded-xl border border-rule bg-white px-4 text-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900';
  return (
    <PublicPageFrame lang={lang}>
      <article className="space-y-10">
        <PageIntro lang={lang} title={CONTACT_TITLE} intro={CONTACT_INTRO}>
          <p className="flex flex-wrap gap-3 pt-1">
            <Link href="/login" className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">{tp('Sign in to complain')}</Link>
            <Link href="/help" className="inline-flex min-h-[44px] items-center rounded-xl border border-rule bg-white px-5 text-sm font-semibold text-ink hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800">{tp('Help centre')}</Link>
          </p>
        </PageIntro>

        <PublicSections lang={lang} sections={COMPLAINT_STEPS} />

        <section aria-labelledby="officer-h" className="space-y-3">
          <h2 id="officer-h" className="text-xl font-semibold text-ink dark:text-white">{tp('Grievance redressal officer')}</h2>
          <dl className={card}>
            <Row label={tp('Name')}>{officer.configured ? officer.name : tp('To be appointed')}</Row>
            <Row label={tp('Email')}>{publicEmail ? <a href={`mailto:${publicEmail}`} className={link}>{publicEmail}</a> : tp('To be published once the officer is appointed')}</Row>
            <Row label={tp('Phone')}>{officer.telephone || tp('To be published once the officer is appointed')}</Row>
            <Row label={tp('Address')}>{(officer.configured && officer.address) || tp('To be published on registration')}</Row>
          </dl>
          {!publicEmail && <p className="max-w-[70ch] text-sm text-ink-soft dark:text-slate-300">{tp('Until then, the complaint form in your account is the only way to reach us. If you can’t sign in, reset your password first.')}</p>}
        </section>

        {company && (
          <section aria-labelledby="company-h" className="space-y-3">
            <h2 id="company-h" className="text-xl font-semibold text-ink dark:text-white">{tp('The company')}</h2>
            <dl className={card}>
              <Row label={tp('Name')}>{company.legalName}</Row>
              <Row label={tp('Company number (CIN)')}>{company.cin}</Row>
              <Row label={tp('Registered office')}>{company.registeredOffice}</Row>
              <Row label={tp('Email')}><a href={`mailto:${company.supportEmail}`} className={link}>{company.supportEmail}</a></Row>
              {company.supportPhone && <Row label={tp('Phone')}>{company.supportPhone}</Row>}
            </dl>
            <p className="max-w-[70ch] text-sm text-ink-soft dark:text-slate-300">{tp('Bankscart is not yet registered with the RBI. This is a sandbox: no real money moves.')}</p>
          </section>
        )}

        <PublicSections lang={lang} sections={[ESCALATE_SECTION]} legal />
        <dl className={`${card} !mt-4`}>
          <Row label={tp('Online')}><a href="https://cms.rbi.org.in" target="_blank" rel="noopener noreferrer" className={link}>cms.rbi.org.in</a></Row>
          <Row label={tp('Email')}><a href="mailto:crpc@rbi.org.in" className={link}>crpc@rbi.org.in</a></Row>
          <Row label={tp('Phone')}>{tp('14448 (toll-free, 9:30 am to 5:15 pm IST)')}</Row>
          <Row label={tp('Post')}><span lang="en">Centralised Receipt and Processing Centre (CRPC), Reserve Bank of India, 4th Floor, Sector 17, Chandigarh 160017</span></Row>
        </dl>

        <PublicSections lang={lang} sections={[FRAUD_SECTION]} />
      </article>
    </PublicPageFrame>
  );
}
