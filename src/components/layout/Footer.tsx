'use client';

import React from 'react';
import Link from 'next/link';
import { Scale, Landmark, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { usePublicCompany } from '@/lib/company/client';
import { registeredNameLine } from '@/lib/company/details';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';
import { BankscartLogo } from '../brand/BankscartLogo';
import { LegalPhrase, useI18n } from '@/lib/i18n/client';
import { PUBLIC_PAGES } from '@/lib/public/pages';

// Public grievance contact; set NEXT_PUBLIC_GRIEVANCE_EMAIL (mirrors GRIEVANCE_EMAIL) before launch.
const GRIEVANCE_EMAIL = (process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL || '').trim();

interface FooterProps {
  openGrievance?: () => void;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2">
      <dt className="text-ink-muted dark:text-slate-400">{label}</dt>
      <dd className="text-ink-soft dark:text-slate-300">{children}</dd>
    </div>
  );
}

// Phase 66: every required grievance, escalation and risk detail is kept (RBI NBFC-P2P Directions,
// 2025, paragraphs 46 and 51–53), laid out as three short, scannable columns.
export function Footer({ openGrievance }: FooterProps) {
  const { tp } = useI18n();
  const { company, officer } = usePublicCompany();
  const complaintEmail = officer?.email || GRIEVANCE_EMAIL;
  return (
    <footer className="mt-16 border-t border-rule dark:border-slate-800/80 bg-white dark:bg-[#0B0F19] py-12 text-sm">
      <div className="mx-auto max-w-6xl space-y-8 px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex flex-col items-start gap-1.5 min-w-0">
            <BankscartLogo variant="full" size="md" />
            <p className="text-xs font-medium text-ink dark:text-slate-200">{tp('Bankscart P2P Lending Platform')}</p>
            <p className="text-xs text-ink-muted dark:text-slate-400">{tp('Built for the RBI NBFC-P2P Directions, 2025. Lenders choose every loan themselves.')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs lg:shrink-0 lg:flex-nowrap lg:justify-end">
            <Badge variant="warning" size="sm" dot className="whitespace-nowrap">
              {tp('Sandbox preview — no real money')}
            </Badge>
            <Link href="/login" className="whitespace-nowrap text-ink-muted hover:text-ink hover:underline dark:text-slate-400">
              {tp('Staff sign in')}
            </Link>
          </div>
        </div>

        {/* Phase 94: every public page, from one list (RBI NBFC-P2P Directions, 2025, paragraphs 40(3) and 45). */}
        <nav aria-label={tp('About Bankscart')}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 border-y border-rule py-3 text-sm dark:border-slate-800">
            {PUBLIC_PAGES.filter((x) => x.footer).map((x) => (
              <li key={x.path}>
                <Link href={x.path} className="inline-block py-1 font-medium text-brand-700 hover:underline dark:text-brand-400">{tp(x.footer!)}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <section aria-labelledby="footer-complaints" className="space-y-3">
            <h2 id="footer-complaints" className="flex items-center gap-2 text-base font-semibold text-ink dark:text-slate-100">
              <Scale className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {tp('Complaints')}
            </h2>
            <p className="text-ink-soft dark:text-slate-300">{tp('Contact our Grievance Redressal Officer about any problem with your account or a loan.')}</p>
            <dl className="space-y-1.5 text-xs">
              <Row label={tp('Officer')}>{officer ? `${officer.name}, ${officer.designation}` : tp('Principal Grievance Redressal Officer (designate)')}</Row>
              <Row label={tp('Address')}>{officer?.address || tp('To be published on registration')}</Row>
              {officer && <Row label={tp('Phone')}>{officer.phone}</Row>}
              <Row label={tp('Email')}>
                {complaintEmail ? (
                  <a href={`mailto:${complaintEmail}`} className="break-all text-brand-700 hover:underline dark:text-brand-400">{complaintEmail}</a>
                ) : (
                  tp('To be published on registration. Until then, use the complaint form.')
                )}
              </Row>
              <Row label={tp('We acknowledge')}>{tp('Within 48 hours (our own target)')}</Row>
              <Row label={tp('We resolve')}>{tp('Within one month (30 days), the RBI limit')}</Row>
            </dl>
            {openGrievance && (
              <button
                type="button"
                onClick={openGrievance}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition-colors shadow-sm shadow-brand-600/15 cursor-pointer"
              >
                {tp('Make a complaint')}
              </button>
            )}
          </section>

          <section aria-labelledby="footer-escalate" className="space-y-3 md:border-l md:border-rule md:pl-6 dark:md:border-slate-800">
            <h2 id="footer-escalate" className="flex items-center gap-2 text-base font-semibold text-ink dark:text-slate-100">
              <Landmark className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {tp('If we don\'t resolve it')}
            </h2>
            <p className="text-ink-soft dark:text-slate-300">
              <LegalPhrase text={'If we haven\'t resolved your complaint within one month, or you\'re not satisfied, you can go to the Officer-in-Charge of the RBI Regional Office. If your complaint is eligible, you can also use the Reserve Bank – Integrated Ombudsman Scheme, 2026.'} />
            </p>
            <dl className="space-y-1.5 text-xs">
              <Row label={tp('Online')}>
                <a href="https://cms.rbi.org.in" target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline dark:text-brand-400">cms.rbi.org.in</a>
              </Row>
              <Row label={tp('Email')}>crpc@rbi.org.in</Row>
              <Row label={tp('Phone')}>{tp('14448 (toll-free, 9:30 am to 5:15 pm IST)')}</Row>
              <Row label={tp('Post')}>Centralised Receipt and Processing Centre (CRPC), Reserve Bank of India, 4th Floor, Sector 17, Chandigarh 160017</Row>
            </dl>
          </section>

          <section aria-labelledby="footer-risk" className="space-y-3 md:border-l md:border-rule md:pl-6 dark:md:border-slate-800">
            <h2 id="footer-risk" className="flex items-center gap-2 text-base font-semibold text-ink dark:text-slate-100">
              <ShieldAlert className="h-4 w-4 text-caution" aria-hidden="true" />
              {tp('Risk')}
            </h2>
            <p className="text-ink-soft dark:text-slate-300">
              <LegalPhrase text={'P2P lending is not an assured investment. Bankscart does not guarantee your principal or any interest. If a borrower doesn\'t repay, you can lose all the money you lent.'} />
            </p>
            <p className="text-ink-soft dark:text-slate-300">
              {tp('Every loan needs the lender\'s own approval of the borrower. There is no auto-invest and no pooling of lenders\' money.')}
            </p>
          </section>
        </div>

        <div className="space-y-2 border-t border-rule pt-4 text-xs leading-relaxed text-ink-muted dark:border-slate-800/60 dark:text-slate-400">
          <p>{company ? registeredNameLine(company) : REGISTERED_NAME_LINE}</p>
          {company && <p>{company.registeredOffice} · <a href={`mailto:${company.supportEmail}`} className="hover:underline">{company.supportEmail}</a>{company.supportPhone ? ` · ${company.supportPhone}` : ''}</p>}
          <p>{RBI_CAVEAT}</p>
          <div className="flex flex-col items-start justify-between gap-1 pt-1 sm:flex-row sm:items-center">
            <p>© {new Date().getFullYear()} {tp('Bankscart. All rights reserved.')}</p>
            <p>Preview before registration — Bankscart is not yet registered with the RBI. Rules: RBI NBFC-P2P Directions, 2025, paragraphs 34, 46 and 51–53.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
