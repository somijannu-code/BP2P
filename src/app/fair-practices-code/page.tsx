// Phase 94: public page — Route: /fair-practices-code (no sign-in). The text is in src/lib/public/fair-practices.ts.
import { LegalDocument, PublicPageFrame } from '@/components/public/PublicText';
import { getRequestLang } from '@/lib/i18n/server';
import { publicMetadata } from '@/lib/public/pages';
import { FAIR_PRACTICES } from '@/lib/public/fair-practices';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => publicMetadata('/fair-practices-code');

export default async function Page() {
  const lang = await getRequestLang();
  return <PublicPageFrame lang={lang}><LegalDocument lang={lang} doc={FAIR_PRACTICES} /></PublicPageFrame>;
}
