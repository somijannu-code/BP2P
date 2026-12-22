/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'pdfkit'],
  // Phase 82: PDF rendering reads fonts from disk at runtime (process.cwd()/assets/fonts); make sure
  // traced / standalone deployments copy them, plus the app fonts and the SQL migrations the runtime applies.
  outputFileTracingIncludes: {
    '/api/**/*': ['./assets/fonts/**/*', './src/fonts/**/*', './src/db/migrations/**/*.sql'],
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest-:portal.webmanifest',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
