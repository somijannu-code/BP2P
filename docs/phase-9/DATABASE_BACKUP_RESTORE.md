# Database Security, Backup & Disaster Recovery Specification

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Domain Authority:** RBI Master Direction on Information Technology Governance, Risk, Controls & Cyber Security (2023)  
**Date:** 2026-11-17  
**Status:** Pre-Production Verified Baseline  

---

## 1. Database Architecture & Engine Roles

The platform enforces a strict separation between sandbox local testing and production relational architecture:

1. **Production Engine:** **PostgreSQL 16** with JSONB support, strict type checking, and row-level triggers. Operates under connection pooling via `pg.Pool` with TLS 1.3 encrypted transport.
2. **Local Sandbox Prototype:** Embedded WebAssembly PostgreSQL 16 (`@electric-sql/pglite`) and in-memory/file SQLite (`better-sqlite3` in WAL mode) used strictly for offline unit testing, interactive mock interfaces, and CI sandbox verification.
3. **Engine Portability Invariant:** No financial transaction logic, triggers, or constraints rely on SQLite-specific idiosyncrasies (such as dynamic typing or relaxed constraints). All 12 migrations in `src/db/migrations/` use standard ANSI/PostgreSQL DDL with strict foreign keys, check constraints, and unique indexes.

---

## 2. Least-Privilege Database Role Separation (PostgreSQL 16)

For production deployment, database access is divided into three segregated role tiers:

| Role Name | Scope & Authority | Allowed Permissions | Prohibited Actions |
| :--- | :--- | :--- | :--- |
| `p2p_app_runtime` | Day-to-day application API connection | `SELECT, INSERT, UPDATE` on business tables; `SELECT, INSERT` on ledger tables | `DROP, ALTER, TRUNCATE`, `UPDATE/DELETE` on `journal_entries` and `journal_lines` |
| `p2p_migration_owner` | CI/CD automated migration runner | `CREATE TABLE, ALTER TABLE, ADD CONSTRAINT, CREATE INDEX` | Direct application queries during runtime |
| `p2p_readonly_auditor` | Compliance & statutory auditor access | `SELECT` on anonymized/masked views | Any write, mutation, or DDL execution |

### Immutable Financial Ledger Trigger (PostgreSQL DDL):
```sql
CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'CRITICAL INVARIANT VIOLATION: Financial journal entries and lines are strictly immutable. Updates and deletes are prohibited.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_journal_entries
BEFORE UPDATE OR DELETE ON journal_entries
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();

CREATE TRIGGER trg_immutable_journal_lines
BEFORE UPDATE OR DELETE ON journal_lines
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();
```

---

## 3. Automated Backup & Restoration Verification Evidence

The backup, integrity verification, and restoration pipeline was executed and validated via `scripts/verify-backup-restore.ts`:

### 6-Step Verification Workflow:
1. **Migration Execution:** Applied sequential migrations `001` through `012` to the primary database.
2. **Financial Seeding:** Posted atomic debit and credit entries (`LENDER_ESCROW_CREDIT` and `DISBURSEMENT`). Verified pre-backup trial balance (`15,000,000 paise` debits === `15,000,000 paise` credits).
3. **Snapshot Extraction:** Extracted schema migrations, accounts, journal entries, and lines to `docs/phase-9/backups/sandbox_backup_*.json`.
4. **Cryptographic Integrity Check:** Generated and validated SHA-256 digest (`cbd4388ce3431f259008d8012bb68e4856c1e2fe59ae24e3b94767089bc05f21`). Zero bit corruption.
5. **Isolated Target Restore:** Initialized a completely new, clean secondary database instance; migrated schema; and restored records.
6. **Mathematical Ledger Proof:** Re-executed `LedgerService.generateTrialBalance()` on the restored instance:
   - **Post-Restoration Trial Balance Balanced:** `true`
   - **Restored Debits:** `15,000,000 paise` (₹1,50,000.00)
   - **Restored Credits:** `15,000,000 paise` (₹1,50,000.00)
   - **Discrepancy:** `0 paise` (Zero drift).

---

## 4. Proposed Recovery Point (RPO) & Recovery Time (RTO) Objectives

> [!NOTE]
> The following metrics represent **proposed operational design targets** for production cloud infrastructure, not proven live guarantees:

- **Recovery Point Objective (RPO): <= 15 minutes**
  - Continuous Write-Ahead Log (WAL) archiving to encrypted multi-region object storage (S3/GCS with Object Lock).
  - Automated hourly incremental snapshots; daily full logical dumps.
- **Recovery Time Objective (RTO): <= 1 hour**
  - Automated containerized database cluster failover using Patroni / AWS RDS Multi-AZ.
  - Automated recovery runbook with dry-run restore scripts executed weekly.
- **Retention Schedule:**
  - Operational backups: 30 days retention.
  - Quarterly statutory financial archives: 5 years retention under PMLA 2002 Section 12(1)(a).
