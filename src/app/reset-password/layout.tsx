import React from 'react';
import { getRequestLang } from '@/lib/i18n/server';
import { LanguageProvider } from '@/lib/i18n/client';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Reset password | Bankscart',
  robots: { index: false, follow: false },
};

// Same as /login: the page follows the visitor's language choice (cookie only; no account yet).
export default async function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  const lang = await getRequestLang();
  return (
    <LanguageProvider initialLang={lang} persist={false}>
      {children}
    </LanguageProvider>
  );
}
