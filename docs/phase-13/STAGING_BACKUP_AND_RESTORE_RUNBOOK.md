# PHASE 13 — STAGING BACKUP & RESTORE OPERATIONAL RUNBOOK

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Phase:** Phase 13 — Production-Grade Staging Infrastructure & Deployment Readiness  
**Database Engine:** Standalone PostgreSQL 16 (16.15)  
**Data Classification:** Synthetic non-production staging data only (never real customer PII)

---

## 1. Backup Strategy & Storage

- **Backup Directory (Local Staging):** `.staging-backups/` (gitignored; never committed to version control).
- **Backup Storage (Deployed Staging):** Encrypted private object storage bucket (e.g., S3/GCS with SSE-KMS and versioning) with strict IAM read/write isolation.
- **Retention Policy:** 14 days rolling daily backups for staging (`BACKUP_RETENTION_DAYS=14`), pruned automatically after each verified successful backup.
- **Integrity Verification:** Every backup artifact generates a companion `.sha256` checksum file verified prior to any restoration.
- **Failure Reporting:** Non-zero exit codes from `scripts/staging-backup-restore.sh` or `scripts/verify-pg16-backup-restore.ts` emit structured stderr alerts and halt retention pruning so existing valid backups are never deleted on a failed backup run.

---

## 2. Standard `pg_dump` / `pg_restore` Commands (Docker / Host with PG16 Client Tools)

### 2.1 Create Backup
```bash
# Via operational wrapper script (generates custom-format dump + SHA-256 + enforces 14-day retention)
PGPASSWORD="$PG_MIGRATOR_PASSWORD" \
POSTGRES_HOST=127.0.0.1 \
POSTGRES_PORT=5433 \
POSTGRES_DB=lendenclub_staging \
./scripts/staging-backup-restore.sh backup

# Or inside Docker staging container:
docker exec -e PGPASSWORD="$PG_MIGRATOR_PASSWORD" lendenclub-postgres-staging \
  pg_dump -U lendenclub_migrator -d lendenclub_staging -Fc -Z 6 --no-owner --no-privileges \
  > .staging-backups/lendenclub_staging_$(date -u +%Y%m%dT%H%M%SZ).dump
```

### 2.2 Verify Checksum & Restore Into Clean Target Database
```bash
# 1. Verify SHA-256 integrity
shasum -a 256 -c .staging-backups/<backup_file>.dump.sha256

# 2. Create clean target database & configure least-privilege roles
# (lendenclub_migrator + lendenclub_app)

# 3. Restore via pg_restore
PGPASSWORD="$PG_MIGRATOR_PASSWORD" \
./scripts/staging-backup-restore.sh restore .staging-backups/<backup_file>.dump lendenclub_staging_restore
```

---

## 3. Post-Restore Database & Financial Ledger Integrity Checks

Immediately after every restore, operators MUST verify:
1. **Migration Checksum Continuity:**
   ```sql
   SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC;
   ```
   Confirm all 15 migrations (`001`–`015`) are present and match expected SHA-256 checksums.
2. **Double-Entry General Ledger Balance (Zero Variance Invariant):**
   ```sql
   SELECT
     COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_paise ELSE 0 END), 0) AS total_debit_paise,
     COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_paise ELSE 0 END), 0) AS total_credit_paise
   FROM journal_lines;
   ```
   `total_debit_paise` MUST equal `total_credit_paise` to the exact integer paise (`0` variance).
3. **Loan Funding Bound & Exposure Cap Integrity:**
   ```sql
   SELECT count(*) AS invalid_loans FROM loans WHERE funded_amount_paise > principal_amount_paise;
   ```
   Must return `0`.
4. **Row-Count Parity:** Compare pre-backup vs post-restore row counts across core financial, compliance, and authentication tables (`participants`, `loans`, `loan_allocations`, `journal_entries`, `journal_lines`, `grievance_tickets`, `auth_users`).

---

## 4. Actual Phase 13 Verification Run Evidence

- **Date Executed:** 18 November 2026
- **Database Engine:** Standalone `PostgreSQL 16.15 on aarch64-apple-darwin24.6.0` (TCP `127.0.0.1:5433`)
- **Verification Script:** `scripts/verify-pg16-backup-restore.ts` (invoked via `scripts/run-phase-13-standalone-pg16-verification.ts`)
- **Host Tooling Note:** `pg_dump` and `pg_restore` CLI binaries are not pre-installed on this macOS host (`@embedded-postgres/darwin-arm64` bundles `postgres`, `initdb`, and `pg_ctl`). Therefore, the executed test performed an **authentic transactional logical SQL export + SHA-256 checksum verification + full restoration into a brand-new standalone PostgreSQL 16.15 database (`lendenclub_backup_restore`)** over TCP using least-privilege `lendenclub_app` / `lendenclub_migrator` connections. Container-level `pg_dump`/`pg_restore` CLI execution is scripted in `scripts/staging-backup-restore.sh` and marked `NOT_TESTED` on this Docker-less host.
- **Verified Results:**
  - **Source Database:** `lendenclub_backup_src` (Migrations `001`–`015` applied; synthetic participants, loan, allocation, balanced 2,500,000 paise journal entry, and grievance ticket populated).
  - **Backup Artifact:** Written to `.staging-backups/lendenclub_staging_<timestamp>.sql` with matching `.sha256` file; SHA-256 verified before restore.
  - **Target Database:** Brand-new standalone database `lendenclub_backup_restore` created on PostgreSQL 16.15, migrated `001`–`015`, restored transactionally.
  - **Post-Restore Verification:** **14/14 tables matched 100% row-count parity**; double-entry general ledger verified balanced (`2,500,000 paise DEBIT === 2,500,000 paise CREDIT`, 0 variance).
