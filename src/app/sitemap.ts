// Phase 94: the public pages and the sign-in page, and nothing that needs a sign-in.
import type { MetadataRoute } from 'next';
import { getAppConfig } from '@/config/environment';
import { FAIR_PRACTICES } from '@/lib/public/fair-practices';
import { PUBLIC_PAGES } from '@/lib/public/pages';
import { PRIVACY } from '@/lib/public/privacy';
import { TERMS } from '@/lib/public/terms';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = getAppConfig().appBaseUrl;
  const dated = new Map([TERMS, PRIVACY, FAIR_PRACTICES].map((d) => [`/${d.slug}`, d.date]));
  return [
    ...PUBLIC_PAGES.map((x) => ({
      url: x.path === '/' ? `${base}/` : `${base}${x.path}`,
      changeFrequency: x.path === '/portfolio-performance' ? 'daily' as const : 'monthly' as const,
      priority: x.path === '/' ? 1 : 0.7,
      ...(dated.has(x.path) ? { lastModified: dated.get(x.path) } : {}),
    })),
    { url: `${base}/login`, changeFrequency: 'monthly' as const, priority: 0.4 },
  ];
}
