/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'better-sqlite3', 'pg'],
};

module.exports = nextConfig;
