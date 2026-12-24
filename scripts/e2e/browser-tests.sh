#!/usr/bin/env bash
# Phase 96: opens every page and clicks through the main journeys in a real browser, on this machine only.
#   npm run test:browser                     everything
#   npm run test:browser -- journeys         one file or test name (passed to Playwright)
# Needs a PostgreSQL server on this machine. Default: postgres://postgres@127.0.0.1:5432. Set E2E_PG_URL to change it.
# First time: npx playwright install chromium
# Makes its own database (bankscart_e2e), test accounts and keys, and reads only the names in .env.local, never the values.
set -euo pipefail
cd "$(dirname "$0")/../.."
PG="${E2E_PG_URL:-postgres://postgres@127.0.0.1:5432}"; PG="${PG%/}"
PORT="${E2E_PORT:-3100}"; DB=bankscart_e2e; OUT="$PWD/.e2e"
host="$(printf '%s' "$PG" | sed -E 's#^[a-z]+://([^@/]*@)?([^:/]+).*#\2#')"
case "$host" in localhost|127.0.0.1) ;; *) echo "REFUSED: browser tests use only a database on this machine."; exit 1;; esac
command -v psql >/dev/null || { echo "psql was not found. Install PostgreSQL first."; exit 1; }
psql "$PG/postgres" -qc 'SELECT 1' >/dev/null 2>&1 || { echo "No PostgreSQL server answered on this machine. Start it, or set E2E_PG_URL."; exit 1; }

# next reads .env.local by itself; a value already in the environment wins, so every setting that matters is set here.
if [ -f .env.local ]; then
  while IFS='=' read -r name _; do
    name="${name#export }"
    case "$name" in ''|\#*|*[!A-Za-z0-9_]*) ;; *) export "$name=";; esac
  done < .env.local
fi
mkdir -p "$OUT"; rm -rf "$OUT/e2e-sessions" "$OUT/accounts.json"
for n in SESSION_SECRET CSRF_SECRET DOCUMENT_VAULT_MASTER_KEY DOCUMENT_VAULT_TOKEN_SECRET SERVICING_VAULT_KEY CRON_SECRET; do export "$n=$(openssl rand -base64 48 | tr -d '\n')"; done
export ENCRYPTION_MASTER_KEY="$(openssl rand -hex 32)" BLIND_INDEX_SALT="$(openssl rand -hex 24)"
export APP_ENV=development FINANCIAL_ENVIRONMENT=sandbox KYC_PROVIDER=sandbox NEXT_TELEMETRY_DISABLED=1
export DATABASE_URL="$PG/$DB" APP_BASE_URL="http://localhost:$PORT"
export E2E_ACCOUNTS="$OUT/accounts.json" E2E_BASE_URL="http://localhost:$PORT"

echo "1/4 Fresh database and test accounts"
psql "$PG/postgres" -qc "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB" 2>/dev/null
npx tsx scripts/e2e/seed-local-app.ts --out="$E2E_ACCOUNTS" > "$OUT/seed.log" 2>&1 || { tail -20 "$OUT/seed.log"; exit 1; }
echo "2/4 Building the app"
if [ -z "${E2E_SKIP_BUILD:-}" ]; then npm run build > "$OUT/build.log" 2>&1 || { tail -30 "$OUT/build.log"; exit 1; }; fi
echo "3/4 Starting it on port $PORT"
npx next start -p "$PORT" > "$OUT/app.log" 2>&1 &
APP=$!; trap 'kill $APP 2>/dev/null || true' EXIT
for _ in $(seq 60); do curl -sf -o /dev/null "$E2E_BASE_URL/api/health" && break; sleep 1; done
curl -sf -o /dev/null "$E2E_BASE_URL/api/health" || { tail -20 "$OUT/app.log"; exit 1; }
echo "4/4 Browser tests"
npx playwright test -c e2e "$@"
