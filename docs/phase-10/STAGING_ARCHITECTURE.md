# Phase 10 Staging Architecture & Environment Topology
## Isolated Non-Production Staging Blueprint for Institutional P2P Lending

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Parent Phase:** Phase 9.1 — Regulatory Accuracy & Final Evidence Corrections  
**Current Phase:** Phase 10 — Controlled Staging Deployment, End-to-End UAT & Operational Acceptance  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Date:** 2026-11-17T13:48:00+05:30  
**Environment:** Staging (`NODE_ENV=staging`, `PORT=3000` / `3001`)  

---

## 1. Architectural Philosophy & Staging Isolation

The staging environment serves as the authoritative, non-production integration verification layer for the LenDenClub P2P lending platform. 

### Staging Isolation Invariants:
1. **Zero External Financial Connectivity:** Staging operates in strict logical isolation from Indian payment gateways, NPCI banking networks, and bank trustee accounts.
2. **Zero Third-Party Bureau / UIDAI Exfiltration:** No live calls to CIBIL, Experian, CRIF High Mark, UIDAI CIDR, CERSAI CKYCR, or FIU-IND FINnet 2.0 are permitted.
3. **Execution Gate Fail-Closed Enforcement:** `FinancialExecutionGate` and `RegulatoryExecutionGate` enforce `isLiveBankingAllowed === false` and `isRbiRegistrationGranted === false`.
4. **Synthetic Data Exclusivity:** All customer records, identifiers, bank account numbers, PANs, and phone numbers are deterministically generated synthetic mock fixtures.

---

## 2. Environment Hierarchy

```
+----------------------------------------------------------------------------------------------------+
|                                    ENVIRONMENT CLASSIFICATION                                      |
+-------------------+--------------------+------------------------+----------------------------------+
| Environment Name  | Runtime Mode       | Database Engine        | External Provider Status         |
+-------------------+--------------------+------------------------+----------------------------------+
| `development`     | Next.js Dev Server | PGlite (In-Process)    | Mock / Stubbed Adapters          |
| `test`            | Node.js / tsx      | PGlite Memory Instance | Mock / Contract Simulator Test   |
| **`staging`**     | **Node.js Release**| **Postgres 16 / PGlite**| **Deterministic Simulators**     |
| `production`      | BLOCKED            | BLOCKED                | BLOCKED (Awaiting 20 Blockers)   |
+-------------------+--------------------+------------------------+----------------------------------+
```

---

## 3. Staging Topology & Service Architecture

```mermaid
flowchart TD
    subgraph ClientTier ["Client Presentation Layer (Browser & Mobile)"]
        Browser["Chrome / Mobile Safari Client"]
        UATRunner["Automated CDP Headless Runner"]
    end

    subgraph StagingEdge ["Staging Edge & HTTP Ingress"]
        NextServer["Next.js 14 Web & API Gateway (Port 3000/3001)"]
        RateLimiter["Sliding-Window Rate Limiter (Memory/Redis)"]
        RBAC["RBAC & Maker-Checker Authorization Guard"]
        Logger["Structured JSON Logger (Correlation ID: x-request-id)"]
    end

    subgraph DomainCore ["Platform Domain Core (Model A Engine)"]
        Underwriting["Underwriting & Exposure Limiter (Paras 26-29)"]
        Marketplace["Manual Marketplace & Explicit Approval (Para 34)"]
        ConsentMgr["DPDP Consent Manager (Para 40(1)(i) & DPDP §6)"]
        Ledger["Double-Entry Ledger & Hamilton-Hare Allocator"]
        Vault["Document Vault (AES-256-GCM Envelope Simulation)"]
    end

    subgraph DataTier ["Authoritative Data & State Tier"]
        DB[(PostgreSQL 16 Relational Engine / PGlite)]
        RedisCache[(Redis Distributed Mutex / ioredis-mock)]
        OutboxTable[(Transactional Outbox Queue)]
    end

    subgraph Simulators ["Deterministic Provider Simulators (Staging Only)"]
        EscrowSim["Dual Escrow Bank Simulator (ICICI Trustee Stub)"]
        FineractSim["Apache Fineract 1.10 GL Bridge Stub"]
        KycSim["Synthetic KYC / PAN / Aadhaar Simulator"]
        BureauSim["Credit Score & Underwriting Simulator"]
    end

    subgraph SafetyGates ["Institutional Safety Execution Barriers"]
        FinGate{"Financial Execution Gate (FAIL-CLOSED)"}
        RegGate{"Regulatory Execution Gate (FAIL-CLOSED)"}
    end

    Browser --> NextServer
    UATRunner --> NextServer
    NextServer --> RateLimiter --> RBAC --> DomainCore
    NextServer --> Logger

    DomainCore --> DB
    DomainCore --> RedisCache
    DomainCore --> OutboxTable

    DomainCore --> FinGate --> EscrowSim
    DomainCore --> RegGate --> KycSim
    DomainCore --> RegGate --> BureauSim
    OutboxTable --> FineractSim

    classDef safe fill:#e0f2fe,stroke:#0369a1,stroke-width:2px;
    classDef gate fill:#fee2e2,stroke:#b91c1c,stroke-width:2px;
    classDef sim fill:#fef3c7,stroke:#b45309,stroke-width:2px;
    class FinGate,RegGate gate;
    class EscrowSim,FineractSim,KycSim,BureauSim sim;
    class DomainCore,DB,RedisCache safe;
```

---

## 4. Component Analysis & Runtime Realities

### 4.1 Next.js 14 Frontend & API Gateway
- **Frontend Engine:** Server-Side Rendered (SSR) React components with client hydration for interactive dashboards.
- **API Routing:** Route handlers (`src/app/api/...`) enforce JSON input validation, session validation, and tenant isolation.
- **Authentication & RBAC:** Default-deny architecture resolving missing credentials to `ANONYMOUS` (HTTP 401).

### 4.2 Relational Database: PostgreSQL 16 / PGlite
- **Authoritative Ledger:** Postgres is the sole persistent financial authority.
- **Migration Pipeline:** 12 sequential migrations (`001_core_schema.sql` through `012_rbi_cicra_incometax_legal_reference_corrections.sql`) applied idempotently by `MigrationRunner`.
- **Integrity Constraints:** Schema-level check constraints enforce:
  - Loan tenures between 1 and 36 months.
  - Non-negative balances and allocation limits.
  - Balance invariant: Debits === Credits for every posted transaction.

### 4.3 Redis Distributed Mutex & Cache
- **Locking Algorithm:** Redis `SET NX PX` (Redlock) ensures atomic exclusivity when allocating bids against loan requests.
- **Staging Fallback:** When a dedicated Redis server is not specified via `REDIS_URL`, `RedisService` automatically activates `ioredis-mock` in-process, guaranteeing identical lock semantics without requiring external container dependencies.

### 4.4 Financial Subledger & Ledger Accounting
- **Arithmetic Precision:** Strict integer minor units (paise). Zero JavaScript floating-point numbers (`Math.round` / IEEE-754) used for money.
- **Lossless Pro-Rata Allocations:** Hamilton-Hare Largest Remainder Method guarantees 0 paise leakage in fractional distributions.
- **Idempotency:** Unique `idempotency_key` required on all payment and loan mutation endpoints; duplicates return original receipts with 0 new ledger lines.

### 4.5 Apache Fineract 1.10 GL Integration
- **Staging Adapter:** `FineractBridgeService` provides high-fidelity double-entry synchronization simulation.
- **Outbox Ingestion:** Background synchronization reads `transactional_outbox` events (`status = 'PENDING'`) and simulates Fineract journal creation, tracking `fineract_resource_id` in `fineract_sync_events`.

### 4.6 Document Vault & Encryption
- **Encryption Algorithm:** AES-256-GCM with 128-bit authentication tags.
- **Key Derivation in Staging:** Development-only software key derivation. `DocumentVaultService.getKeyManagementStatus()` reports `NOT_INTEGRATED` with `isProductionReady === false`, reflecting Release Blocker `RB-19`.
- **Access Control:** HMAC-SHA256 signed, short-lived tokens (15-minute expiration) cryptographically binding document, requester, and role.

---

## 5. Network Boundaries & Port Allocation

| Service / Port | Interface | Security Rule | Purpose |
| :--- | :--- | :--- | :--- |
| **Next.js Web / API (Port 3000 / 3001)** | `127.0.0.1` / Localhost | Protected by RBAC & Rate Limiting | Staging user interface and REST API |
| **PostgreSQL 16 (Port 5432 / In-Process)** | `127.0.0.1` | Password protected / Local Unix socket | Authoritative relational financial ledger |
| **Redis (Port 6379 / In-Process Mock)** | `127.0.0.1` | Mutex & rate limit storage | Distributed locking and idempotency cache |
| **CDP Remote Debugging (Port 9222)** | `127.0.0.1` | Local headless Chrome process | Automated browser UAT and screenshot capture |

---

## 6. Secrets Management & Configuration Validation

1. **Staging Environment Variables (`.env.staging`):**
   - Must specify `NODE_ENV=staging` and `SANDBOX_MODE=true`.
   - Never contain production API keys, production database credentials, or real bank certificates.
2. **Startup Configuration Validation:**
   - `EnvironmentSecurityValidator.validateStartupConfig()` runs on application boot.
   - Throws fatal error if `isLiveBankingAllowed === true` while in non-production mode.
3. **Automated Log Sanitization:**
   - All logging automatically scrubs PAN, Aadhaar, JWT authorization headers, and private keys before writing to console or file.

---

## 7. Staging Backup & Recovery Strategy

1. **Logical Snapshot Extraction:** Periodic dumps of schema migrations and transactional state via `scripts/verify-backup-restore.ts`.
2. **Integrity Checksumming:** Every snapshot is hashed with SHA-256 prior to archiving in `backups/`.
3. **Restore Verification:** Validated by importing into an isolated temporary database instance and executing `LedgerService.generateTrialBalance()` to confirm exact debit/credit equality.
