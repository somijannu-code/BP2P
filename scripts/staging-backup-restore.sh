#!/bin/bash
set -euo pipefail

# =============================================================================
# LenDenClub Staging PostgreSQL 16 Backup & Restore Operational Script
# Phase 13 Workstream E: Repeatable pg_dump / pg_restore with SHA-256 verification
# Usage:
#   ./scripts/staging-backup-restore.sh backup
#   ./scripts/staging-backup-restore.sh restore <backup_file.dump> <target_db>
# =============================================================================

ACTION="${1:-backup}"
BACKUP_DIR="${BACKUP_DIR:-.staging-backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
PG_HOST="${POSTGRES_HOST:-127.0.0.1}"
PG_PORT="${POSTGRES_PORT:-5433}"
PG_USER="${PG_MIGRATOR_USER:-lendenclub_migrator}"
PG_DB="${POSTGRES_DB:-lendenclub_staging}"

mkdir -p "$BACKUP_DIR"

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "[ERROR] pg_dump CLI binary not found in PATH. In Docker staging, run inside postgres:16-alpine container or use scripts/verify-pg16-backup-restore.ts." >&2
  exit 2
fi

if [ "$ACTION" = "backup" ]; then
  TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  OUT_FILE="${BACKUP_DIR}/${PG_DB}_${TIMESTAMP}.dump"
  echo "[BACKUP] Dumping standalone PostgreSQL 16 database '${PG_DB}' -> ${OUT_FILE}..."
  pg_dump \
    --host="$PG_HOST" \
    --port="$PG_PORT" \
    --username="$PG_USER" \
    --format=custom \
    --compress=6 \
    --no-owner \
    --no-privileges \
    --file="$OUT_FILE" \
    "$PG_DB"

  shasum -a 256 "$OUT_FILE" > "${OUT_FILE}.sha256"
  echo "[BACKUP] Success. SHA-256 checksum saved to ${OUT_FILE}.sha256"

  # Prune backups older than retention policy
  find "$BACKUP_DIR" -name "${PG_DB}_*.dump*" -mtime +"$RETENTION_DAYS" -delete
  echo "[BACKUP] Retention policy enforced (${RETENTION_DAYS} days)."
elif [ "$ACTION" = "restore" ]; then
  BACKUP_FILE="${2:?Provide backup file path as argument 2}"
  TARGET_DB="${3:-${PG_DB}_restore}"

  if [ -f "${BACKUP_FILE}.sha256" ]; then
    echo "[RESTORE] Verifying SHA-256 checksum..."
    shasum -a 256 -c "${BACKUP_FILE}.sha256"
  fi

  echo "[RESTORE] Restoring '${BACKUP_FILE}' into '${TARGET_DB}'..."
  pg_restore \
    --host="$PG_HOST" \
    --port="$PG_PORT" \
    --username="$PG_USER" \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --dbname="$TARGET_DB" \
    "$BACKUP_FILE"
  echo "[RESTORE] Complete. Run post-restore ledger & row-count verification."
else
  echo "Usage: $0 {backup|restore <dump_file> <target_db>}" >&2
  exit 1
fi
