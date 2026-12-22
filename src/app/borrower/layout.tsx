import React from 'react';
import '@/styles/tokens.css';
import { LanguageProvider } from '@/lib/i18n/client';
import { getRequestLang } from '@/lib/i18n/server';
import { BorrowerAppShell } from '@/components/borrower/BorrowerAppShell';

export const metadata = {
  title: 'Bankscart — Borrower',
  description: 'Apply for a personal loan, sign agreements and manage repayments.',
  manifest: '/manifest-borrower.webmanifest',
};

export default async function BorrowerLayout({ children }: { children: React.ReactNode }) {
  const lang = await getRequestLang();
  return (
    <LanguageProvider initialLang={lang}>
      <BorrowerAppShell>{children}</BorrowerAppShell>
    </LanguageProvider>
  );
}
