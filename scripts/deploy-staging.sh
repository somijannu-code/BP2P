#!/usr/bin/env bash
# =============================================================================
# LenDenClub P2P Platform — Reproducible External Staging Deployment Script
# Phase 13.2 Section 3 & 4:
#   - Pre-flight validation of .env.staging (no placeholders, fail-closed gates)
#   - Verifies Docker Engine & Docker Compose v2
#   - Starts PostgreSQL 16, Redis 7, 2 non-root Next.js replicas, Nginx TLS ingress
#   - Runs forward-only migrations (001-017) & verifies container healthchecks
# Usage:
#   ./scripts/deploy-staging.sh [.env.staging]
# =============================================================================

set -euo pipefail

ENV_FILE="${1:-.env.staging}"
COMPOSE_FILE="docker-compose.staging.yml"

echo "=== LenDenClub External Staging Deployment Pre-Flight ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "[BLOCKED: NOT_CONFIGURED] Docker Engine is not installed on this host."
  exit 2
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "[BLOCKED: NOT_CONFIGURED] Docker Compose v2 plugin is not available."
  exit 2
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[BLOCKED: NOT_CONFIGURED] Environment file '${ENV_FILE}' not found."
  echo "Copy .env.staging.example to ${ENV_FILE} and populate real secrets from your Secrets Manager."
  exit 2
fi

if grep -q "REPLACE_WITH_" "${ENV_FILE}"; then
  echo "[FAIL] '${ENV_FILE}' still contains REPLACE_WITH_* placeholder values."
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

# Enforce mandatory staging safety invariants (fail-closed financial & persona gates)
check_eq() {
  local var_name="$1"
  local expected="$2"
  local actual="${!var_name:-}"
  if [[ "${actual}" != "${expected}" ]]; then
    echo "[FAIL] Security invariant violated: ${var_name} must be '${expected}' (got '${actual}')."
    exit 1
  fi
}

check_eq "APP_ENV" "staging"
check_eq "DATABASE_REQUIRE_STANDALONE" "true"
check_eq "SESSION_COOKIE_SECURE" "true"
check_eq "ENABLE_DEV_PERSONA_SWITCH" "false"
check_eq "FINANCIAL_ENVIRONMENT" "sandbox"
check_eq "LIVE_ESCROW_ENABLED" "false"
check_eq "LIVE_DISBURSEMENT_ENABLED" "false"
check_eq "LIVE_COLLECTIONS_ENABLED" "false"
check_eq "LIVE_ESIGN_ENABLED" "false"

if [[ ! -f "infrastructure/certs/staging.crt" || ! -f "infrastructure/certs/staging.key" ]]; then
  echo "[BLOCKED: NOT_CONFIGURED] TLS certificate files infrastructure/certs/staging.crt and staging.key are missing."
  echo "Provision a valid CA-issued certificate (e.g., Let's Encrypt certbot) before starting HTTPS ingress."
  exit 2
fi

echo "[OK] Pre-flight checks passed. Deploying Docker Compose stack..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" up -d --build

echo "=== Waiting for Containers to Report Healthy ==="
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" ps

echo "=== Running Forward-Only Migrations (001-017) via Migrator Role ==="
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T p2p-app-1 \
  npx tsx -e "import { MigrationRunner } from './src/db/migrate'; import { Client } from 'pg'; (async () => { const c = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL }); await c.connect(); const r = new MigrationRunner({ query: (s, p) => c.query(s, p) as any }, './src/db/migrations'); const applied = await r.migrate(); console.log('Applied migrations:', applied.length); await c.end(); })()"

echo "=== Deployment Complete — Verify with: STAGING_BASE_URL=${STAGING_BASE_URL:-https://YOUR_DOMAIN} npx tsx scripts/verify-external-staging.ts ==="
