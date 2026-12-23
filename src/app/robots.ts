import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/help', '/portfolio-performance', '/login'],
        disallow: ['/admin/', '/borrower/', '/lender/', '/onboarding/', '/api/', '/verify-email', '/reset-password'],
      },
    ],
  };
}
