import React from 'react';
import '@/styles/tokens.css';
import { LanguageProvider } from '@/lib/i18n/client';
import { getRequestLang } from '@/lib/i18n/server';
import { LenderAppShell } from '@/components/lender/LenderAppShell';

export const metadata = {
  title: 'Bankscart — Lender',
  description: 'Browse loans, choose what to fund and track your repayments.',
  manifest: '/manifest-lender.webmanifest',
};

export default async function LenderLayout({ children }: { children: React.ReactNode }) {
  const lang = await getRequestLang();
  return (
    <LanguageProvider initialLang={lang}>
      <LenderAppShell>{children}</LenderAppShell>
    </LanguageProvider>
  );
}
