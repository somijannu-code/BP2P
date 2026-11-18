#!/bin/bash
set -euo pipefail

# =============================================================================
# Standalone PostgreSQL 16 Staging Bootstrap Script
# Enforces Least-Privilege Role Separation:
#   - lendenclub_migrator : schema owner & DDL migration execution ONLY
#   - lendenclub_app      : runtime DML only (SELECT, INSERT, UPDATE, DELETE, USAGE)
#   - Superuser is NEVER used by the Next.js application runtime.
# =============================================================================

PG_DB="${POSTGRES_DB:-lendenclub_staging}"
MIGRATOR="${PG_MIGRATOR_USER:-lendenclub_migrator}"
MIGRATOR_PASS="${PG_MIGRATOR_PASSWORD:?PG_MIGRATOR_PASSWORD required}"
APP_USER="${PG_APP_USER:-lendenclub_app}"
APP_PASS="${PG_APP_PASSWORD:?PG_APP_PASSWORD required}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$PG_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${MIGRATOR}') THEN
      CREATE ROLE ${MIGRATOR} LOGIN PASSWORD '${MIGRATOR_PASS}' NOSUPERUSER NOCREATEDB NOCREATEROLE;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${APP_USER}') THEN
      CREATE ROLE ${APP_USER} LOGIN PASSWORD '${APP_PASS}' NOSUPERUSER NOCREATEDB NOCREATEROLE;
    END IF;
  END
  \$\$;

  -- Lock down public schema creation from PUBLIC
  REVOKE CREATE ON SCHEMA public FROM PUBLIC;

  -- Migrator owns the public schema for forward-only DDL migrations
  GRANT CONNECT, TEMP ON DATABASE ${PG_DB} TO ${MIGRATOR};
  GRANT USAGE, CREATE ON SCHEMA public TO ${MIGRATOR};
  ALTER SCHEMA public OWNER TO ${MIGRATOR};

  -- Application user receives strictly DML permissions (no DDL, no DROP, no ALTER)
  GRANT CONNECT ON DATABASE ${PG_DB} TO ${APP_USER};
  GRANT USAGE ON SCHEMA public TO ${APP_USER};

  -- Default privileges so tables/sequences created by migrator are automatically DML-accessible by app user
  ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATOR} IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_USER};
  ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATOR} IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO ${APP_USER};
EOSQL

echo "Staging PostgreSQL 16 least-privilege roles (${MIGRATOR}, ${APP_USER}) configured cleanly."
