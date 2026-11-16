# Local PostgreSQL 16 & Infrastructure Setup Specification

**Document Reference:** `docs/implementation/phase-3/POSTGRESQL_SETUP.md`  
**Classification:** Development Environment, Database Provisioning & Orchestration  
**Governing Standard:** RBI Master Direction on IT Governance (2023)  
**Database Engine:** PostgreSQL 16 Enterprise (Local Container & PGlite WebAssembly Driver)  

---

## 1. Local Development Topology

To guarantee total isolation between business logic, general ledger accounting, and external services, the local infrastructure environment separates services into distinct network boundaries and database catalogs:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                   LOCAL DEVELOPMENT INFRASTRUCTURE TOPOLOGY                 │
├─────────────────────┬───────────────────┬───────────────────────────────────┤
│ Service             │ Port Binding      │ Database / Role                   │
├─────────────────────┼───────────────────┼───────────────────────────────────┤
│ PostgreSQL 16       │ `127.0.0.1:5432`  │ - `p2p_platform_dev` (P2P Core)   │
│ (Container/PGlite)  │                   │ - `fineract_tenants` (Tenants DB) │
│                     │                   │ - `fineract_default` (Fineract GL)│
├─────────────────────┼───────────────────┼───────────────────────────────────┤
│ Redis 7.2           │ `127.0.0.1:6379`  │ Distributed locks & BullMQ queues │
├─────────────────────┼───────────────────┼───────────────────────────────────┤
│ Apache Fineract     │ `127.0.0.1:8080`  │ Core Banking & Amortization Engine│
├─────────────────────┼───────────────────┼───────────────────────────────────┤
│ Next.js 14 Web / API│ `127.0.0.1:3000`  │ P2P Gateway & Presentation Tier   │
└─────────────────────┴───────────────────┴───────────────────────────────────┘
```

---

## 2. Docker Compose Deployment Procedure

### 2.1 Starting Local Infrastructure
From the repository root:
```bash
# 1. Copy development environment template
cp infrastructure/docker/.env.example infrastructure/docker/.env

# 2. Launch isolated development containers
docker compose -f infrastructure/docker/docker-compose.yml up -d

# 3. Verify health checks across all services
docker compose -f infrastructure/docker/docker-compose.yml ps
```

### 2.2 Stopping & Preserving Volumes
```bash
# Graceful stop preserving database volumes and persistent logs
docker compose -f infrastructure/docker/docker-compose.yml stop

# To restart services without rebuilding
docker compose -f infrastructure/docker/docker-compose.yml start
```

---

## 3. High-Fidelity In-Process PostgreSQL 16 Engine (`PGlite`)

For hosts without Docker Desktop or container runtimes, the platform incorporates an in-process **PostgreSQL 16 Engine via `@electric-sql/pglite`**.

- **Engine Fidelity:** PGlite compiles genuine PostgreSQL 16 C source code to WebAssembly (`wasm32`).
- **Capabilities:**
  - Standard PostgreSQL 16 SQL dialect.
  - Full ACID transaction support (`BEGIN`, `COMMIT`, `ROLLBACK`).
  - Strict foreign keys, `CHECK` constraints, unique indexes, and sequences.
  - Native 64-bit integer (`BIGINT`) arithmetic for paise precision.
  - Support for `JSONB` document storage.
- **Data Persistence:** Can run in-memory for instant, ephemeral test suites or persist to a local directory (e.g., `.local-pgdata/`).

---

## 4. Multi-Database Segregation

Under no circumstances should Apache Fineract's Liquibase migrations execute against the P2P platform's operational tables.
- **`p2p_platform_dev`**: Houses the P2P Operational Database, participant subledgers, marketplace allocations, and outbox tables. Managed via our Flyway/version-controlled migrations (`src/db/migrations/`).
- **`fineract_tenants`**: Managed exclusively by Apache Fineract for multi-tenant metadata.
- **`fineract_default`**: Managed exclusively by Apache Fineract Liquibase scripts for the default core banking tenant.
