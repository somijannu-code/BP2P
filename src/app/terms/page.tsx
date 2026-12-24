// Phase 94: public page — Route: /terms (no sign-in). The text is in src/lib/public/terms.ts.
import { LegalDocument, PublicPageFrame } from '@/components/public/PublicText';
import { getRequestLang } from '@/lib/i18n/server';
import { publicMetadata } from '@/lib/public/pages';
import { TERMS } from '@/lib/public/terms';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => publicMetadata('/terms');

export default async function Page() {
  const lang = await getRequestLang();
  return <PublicPageFrame lang={lang}><LegalDocument lang={lang} doc={TERMS} /></PublicPageFrame>;
}
