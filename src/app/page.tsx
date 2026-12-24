// Public site ("/"). The page itself (and the redirect of signed-in visitors to their portal) is
// HomePage; this server wrapper only reads the visitor's language cookie so the first render is
// already in English or Hindi, the same way /login does.
import React from 'react';
import { getRequestLang } from '@/lib/i18n/server';
import { LanguageProvider } from '@/lib/i18n/client';
import { HomePage } from '@/components/public/HomePage';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const lang = await getRequestLang();
  const q = await searchParams;
  const complaint = q.support ?? q.grievance;
  return (
    <LanguageProvider initialLang={lang} persist={false}>
      <HomePage initialTab={q.tab === 'onboarding_flow' ? 'onboarding_flow' : 'public_overview'} initialComplaint={complaint === 'open' || complaint === 'true'} />
    </LanguageProvider>
  );
}
