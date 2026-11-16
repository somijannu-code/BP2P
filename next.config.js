/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: ['@electric-sql/pglite', 'better-sqlite3', 'pg'],
  },
};

module.exports = nextConfig;
