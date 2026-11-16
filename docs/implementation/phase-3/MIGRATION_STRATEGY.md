# Database Migration Strategy & Lifecycle Governance
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND VERIFIED  

---

## 1. Migration Philosophy & Core Rules

In an institutional lending platform, database integrity is synonymous with financial solvency. Any undocumented or uncontrolled schema mutation creates risks of ledger discrepancies, regulatory breach, and audit failure.

### Immutable Principles
1. **Forward-Only Migrations:**
   In financial systems, destructive rollbacks (`DOWN` migrations) risk irreversible data truncation. All production schema modifications are strictly forward-only: fixes or structural changes are applied via new, sequentially numbered migrations (`004_...sql`, `005_...sql`).
2. **Deterministic Checksum Validation:**
   Every migration file is fingerprinted with a SHA-256 cryptographic checksum upon initial application. If an already-applied migration file is tampered with or modified in Git, the migration runner halts immediately and refuses to boot the application.
3. **Transactionally Atomic Execution:**
   Each migration script runs inside an explicit database transaction (`BEGIN ... COMMIT`). If any statement fails (e.g. invalid check constraint syntax or foreign key mismatch), the entire migration is rolled back cleanly, leaving `schema_migrations` untouched.
4. **Zero Ambient Configuration:**
   Migrations do not depend on external environment variables for table creation or constraint definitions; all types, defaults, and invariants are fully codified in SQL.

---

## 2. Migration Architecture (`src/db/migrate.ts`)

### `schema_migrations` Tracking Table
The migration engine automatically bootstraps a tracking table before executing any user migrations:

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(50) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    checksum VARCHAR(64) NOT NULL,
    applied_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

### Execution Flow
```mermaid
flowchart TD
    Start["Boot Application / MigrationRunner"] --> EnsureTable["Ensure 'schema_migrations' Table Exists"]
    EnsureTable --> ReadApplied["Query Applied Migrations (version, checksum)"]
    ReadApplied --> ScanDir["Scan 'src/db/migrations/*.sql' (Ordered Ascending)"]
    
    ScanDir --> CheckFiles{"For Each File"}
    CheckFiles --> IsApplied{"Already Applied?"}
    
    IsApplied -- Yes --> VerifyChecksum{"Checksum Matches Recorded?"}
    VerifyChecksum -- Match --> NextFile["Proceed to Next Migration"]
    VerifyChecksum -- Mismatch --> HaltTamper["HALT: Tampered Migration Detected! Throw Error"]
    
    IsApplied -- No --> OpenTx["BEGIN TRANSACTION"]
    OpenTx --> ExecSQL["Execute Multi-Statement SQL (db.exec)"]
    ExecSQL --> RecordRow["INSERT INTO schema_migrations (version, name, checksum)"]
    RecordRow --> CommitTx["COMMIT TRANSACTION"]
    CommitTx --> NextFile
    
    NextFile --> AllDone{"All Files Processed?"}
    AllDone -- Yes --> Success["Report Applied Migrations & Continue"]
```

---

## 3. Dual-Engine Driver Support: Embedded PGlite vs. Live PostgreSQL

To eliminate external dependencies during local development and automated CI testing while ensuring complete compatibility with production PostgreSQL 16:

1. **Embedded Mode (PGlite - WebAssembly PostgreSQL 16):**
   - Utilizes `@electric-sql/pglite`, which runs genuine PostgreSQL 16 compiled to WebAssembly inside the Node.js runtime.
   - Provides native PostgreSQL data types (`BIGINT`, `TIMESTAMPTZ`, `CHECK` constraints, foreign keys, sequences, and indexes) with zero host requirements (no Docker daemon or native `psql` required).
   - In-memory database isolation enables instantaneous test execution (<2 seconds for 93 assertions).
2. **Live Service Mode (`pg.Pool`):**
   - Standard Node.js `pg` driver connecting via connection pool to local Docker Compose (`infrastructure/docker/docker-compose.yml`) or cloud managed PostgreSQL 16 (AWS RDS / GCP Cloud SQL).
   - Configured with `max: 20`, connection timeouts, and keep-alive probes.

---

## 4. Current Phase 3 Migrations Baseline

| Version | File | Scope | Tables Created | Checksum (SHA-256) |
|---|---|---|---|---|
| `001` | `001_core_schema.sql` | Identity, KYC, Profiles, Products, Applications, Loans, Allocations, Approvals | 8 | Verified |
| `002` | `002_financial_ledger.sql` | Escrow Accounts, Escrow Instructions, Chart of Accounts, Journal Entries, Journal Lines, Reconciliations | 6 | Verified |
| `003` | `003_p2p_subledger_and_outbox.sql` | Repayment Schedules, Repayments, Repayment Allocations, Delinquency Cases, Idempotency Keys, Outbox, Audit Log | 7 | Verified |

---

## 5. Production Zero-Downtime Migration Guidelines (Phase 4+)

When expanding the schema in subsequent phases:
1. **Adding Columns:** Always add as `NULL` or provide a default value so existing running application instances are not broken (`ALTER TABLE foo ADD COLUMN bar VARCHAR(50) DEFAULT 'X'`).
2. **Adding Indexes:** Use `CREATE INDEX CONCURRENTLY` in production PostgreSQL to avoid locking read/write tables.
3. **Renaming Columns:** Use the Expand-and-Contract pattern:
   - Add the new column.
   - Dual-write to both old and new columns.
   - Backfill existing rows in bounded batches.
   - Migrate reads to the new column.
   - Deprecate and drop the old column in a subsequent release.
