// Phase 94: links to the other public pages, for the two pages that have their own simple footer.
import Link from 'next/link';
import { translatePhrase, type Lang } from '@/lib/i18n';
import { PUBLIC_PAGES } from '@/lib/public/pages';

export function PublicLinks({ lang, here }: { lang: Lang; here: string }) {
  return (
    <nav aria-label={translatePhrase(lang, 'About Bankscart')}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {PUBLIC_PAGES.filter((x) => x.footer && x.path !== here).map((x) => (
          <li key={x.path}><Link href={x.path} className="inline-block py-1 font-medium text-brand-700 hover:underline dark:text-brand-300">{translatePhrase(lang, x.footer!)}</Link></li>
        ))}
      </ul>
    </nav>
  );
}
