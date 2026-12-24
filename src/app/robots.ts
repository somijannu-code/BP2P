// Phase 94: search engines may read the public pages only. While the site is a sandbox they may read nothing.
import type { MetadataRoute } from 'next';
import { getAppConfig } from '@/config/environment';
import { PRIVATE_PREFIXES, PUBLIC_PAGES } from '@/lib/public/pages';
import { isSandboxEnvironment } from '@/lib/public/sandbox';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  // "/admin/" covers the pages inside, "/admin$" the address itself.
  const signedIn = PRIVATE_PREFIXES.flatMap((p) => [`${p}/`, `${p}$`]);
  if (isSandboxEnvironment()) return { rules: [{ userAgent: '*', disallow: ['/', ...signedIn] }] };
  return {
    rules: [{ userAgent: '*', allow: [...PUBLIC_PAGES.map((x) => x.path), '/login'], disallow: signedIn }],
    sitemap: `${getAppConfig().appBaseUrl}/sitemap.xml`,
  };
}
