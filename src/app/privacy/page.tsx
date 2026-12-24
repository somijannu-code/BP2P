// Phase 94: public page — Route: /privacy (no sign-in). The text is in src/lib/public/privacy.ts.
import { LegalDocument, PublicPageFrame } from '@/components/public/PublicText';
import { getRequestLang } from '@/lib/i18n/server';
import { publicMetadata } from '@/lib/public/pages';
import { PRIVACY } from '@/lib/public/privacy';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => publicMetadata('/privacy');

export default async function Page() {
  const lang = await getRequestLang();
  return <PublicPageFrame lang={lang}><LegalDocument lang={lang} doc={PRIVACY} /></PublicPageFrame>;
}
