// Phase 94: any address that does not exist, and any notFound() call.
import type { Metadata } from 'next';
import { PageProblem } from '@/components/public/PageProblem';
import { getRequestLang } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Page not found | Bankscart', robots: { index: false, follow: false } };

export default async function NotFound() {
  return (
    <PageProblem
      lang={await getRequestLang()}
      title="We can’t find that page"
      body="The address may be mistyped, or the page may have moved. If you followed a link here, please tell us which one."
      signIn
    />
  );
}
