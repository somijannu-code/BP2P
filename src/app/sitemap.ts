import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const rawBase = (process.env.APP_BASE_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
  const now = new Date();
  return [
    { url: `${rawBase}/`, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${rawBase}/help`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${rawBase}/portfolio-performance`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${rawBase}/login`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
  ];
}
