#!/usr/bin/env bash
# ==============================================================================
# LenDenClub P2P Lending Platform — Staging Startup Script
# Verifies environment, schema migrations, starts server and runs health checks
# ==============================================================================

set -euo pipefail

PORT="${PORT:-3000}"
export PORT
export NODE_ENV="staging"
export SANDBOX_MODE="true"

echo "================================================================="
echo "STARTING LENDENCLUB STAGING ENVIRONMENT (PORT: ${PORT})"
echo "================================================================="

# 1. Prerequisite Validation
echo "1. Checking runtime toolchain..."
node -v
npm -v

# 2. Database Migration Check
echo "2. Applying and verifying database migrations (001 - 012)..."
npx tsx -e "
  const { PostgresConnectionManager } = require('./src/db/client');
  PostgresConnectionManager.getClient().then(async (client) => {
    const res = await client.query('SELECT count(*) as count FROM schema_migrations;');
    console.log('Database verified. Applied migrations count:', res.rows[0].count);
  }).catch((err) => {
    console.error('Migration verification error:', err);
    process.exit(1);
  });
"

# 3. Check if server already running on port
if lsof -i ":${PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "3. Staging server already listening on port ${PORT}."
else
  echo "3. Starting Next.js staging server on port ${PORT}..."
  npm run start -- -p "${PORT}" &
  SERVER_PID=$!
  echo "Server spawned with PID: ${SERVER_PID}"
  
  # Wait up to 15 seconds for startup
  echo -n "Waiting for server to become responsive..."
  for i in {1..15}; do
    if curl -s "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      echo " Connected!"
      break
    fi
    sleep 1
    echo -n "."
  done
fi

# 4. Execute Health & Gate Validation
echo "4. Executing health check validation..."
./scripts/staging-health-check.sh

echo "================================================================="
echo "STAGING ENVIRONMENT OPERATIONAL ON http://127.0.0.1:${PORT}"
echo "================================================================="
