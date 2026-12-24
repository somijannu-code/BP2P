import React from 'react';
import { getRequestLang } from '@/lib/i18n/server';
import { LanguageProvider } from '@/lib/i18n/client';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Sign in | Bankscart',
  robots: { index: false, follow: false },
};

export default async function LoginLayout({ children }: { children: React.ReactNode }) {
  const lang = await getRequestLang();
  return (
    <LanguageProvider initialLang={lang} persist={false}>
      {children}
    </LanguageProvider>
  );
}
