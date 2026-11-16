# Institutional Indian Peer-to-Peer (P2P) Lending Platform
**Codebase:** `lendenclub-p2p-platform`  
**Standard:** Enterprise Fintech Architecture conforming to RBI NBFC-P2P Master Directions  
**Current Phase:** Phase 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  

---

## 1. Overview

This repository houses the core platform for an institutional Indian Peer-to-Peer (P2P) Lending Platform. It provides:
1. **Lender Application & Marketplace:** Fractionalized loan investment with individual affirmative consent.
2. **Borrower Application:** Loan requests, KYC, bureau integration, and reducing-balance repayment schedules.
3. **Double-Entry General Ledger:** Immutable balanced accounting ($\sum \text{Dr} \equiv \sum \text{Cr}$) with 64-bit integer paise precision (`BIGINT`).
4. **Dedicated P2P Participant Subledger:** 1-to-N fractional allocation and zero-residual pro-rata realization using the Largest Remainder Method (Hamilton-Hare).
5. **Apache Fineract 1.10+ Integration:** Institutional banking core backplane for macro-portfolio accounting and regulatory reporting.
6. **Dual-Engine PostgreSQL 16:** In-memory WebAssembly PostgreSQL (`@electric-sql/pglite`) for instant zero-dependency testing, and Docker Compose for production-like environments.

---

## 2. Directory Structure

```
lendenclub-p2p-platform/
├── docs/
│   ├── audit/                           # Phase 1 Codebase & Infrastructure Audit
│   ├── product-spec/phase-2/            # Phase 2 RBI Compliance, Functional & Domain Specs
│   ├── architecture/phase-2/            # Phase 2 Target Architecture & Decision Records
│   └── implementation/phase-3/          # Phase 3 Database, Ledger & System Implementation Docs
├── infrastructure/
│   └── docker/
│       ├── docker-compose.yml           # PostgreSQL 16, Redis 7.2, Apache Fineract & Next.js
│       ├── .env.example                 # Environment variable template
│       ├── postgres/                    # Database initialization scripts and postgresql.conf
│       └── redis/                       # Redis 7.2 configuration (AOF, LRU eviction)
├── src/
│   ├── db/
│   │   ├── migrations/                  # Version-controlled SQL migrations (001, 002, 003)
│   │   ├── client.ts                    # Dual-mode DB connection manager (pg.Pool / PGlite)
│   │   └── migrate.ts                   # Checksum-validated forward-only migration runner
│   ├── lib/
│   │   ├── financial/
│   │   │   ├── money.ts                 # BigInt paise math, EMI calc & Largest Remainder Method
│   │   │   ├── ledger.ts                # Double-entry General Ledger service & Trial Balance
│   │   │   └── subledger.ts             # Dedicated 1-to-N P2P allocation & pro-rata payouts
│   │   ├── fineract/
│   │   │   └── client.ts                # Typed Apache Fineract 1.10+ REST API client
│   │   ├── infra/
│   │   │   ├── redis.ts                 # Redis manager with auto-fallback mock & Redlock mutex
│   │   │   ├── idempotency.ts           # X-Idempotency-Key guard & request payload hashing
│   │   │   └── outbox.ts                # Transactional outbox event recorder & dispatcher
│   │   └── security/
│   │       └── crypto.ts                # UIDAI Sec 29 Aadhaar masking, PAN blind index, AES-GCM
├── tests/
│   ├── financial/money.test.ts          # BigInt paise precision & amortization tests
│   ├── database/schema.test.ts          # PostgreSQL migration & check constraint tests
│   ├── financial/ledger.test.ts         # Double-entry debit/credit balance tests
│   ├── financial/subledger.test.ts      # 1-to-N allocation & pro-rata realization tests
│   ├── infra/idempotency.test.ts        # Idempotency lock & outbox event tests
│   ├── database/security.test.ts        # Aadhaar masking & AES-256-GCM tests
│   ├── fineract/client.test.ts          # Core banking client contract tests
│   └── run-all-tests.ts                 # Master test suite runner
└── AGENTS.md                            # Autonomous agent collaboration rules & guidelines
```

---

## 3. Getting Started & Running Tests

### Prerequisites
- Node.js 20.x+ (see `.nvmrc` if present)
- npm 10.x+

### Quick Test Execution (Zero External Dependencies)
All Phase 3 test suites run against the embedded PostgreSQL 16 WebAssembly engine and in-process mock Redis. No Docker daemon or local database installation is required:

```bash
# Run all Phase 3 automated test suites
npm run test:phase3
```

Expected Output:
```
Total Assertions Passed: 93
Total Assertions Failed: 0
ALL PHASE 3 AUTOMATED TESTS PASSED CLEANLY (100% SUCCESS)!
```

---

## 4. Running Local Infrastructure via Docker (Optional)

To start live PostgreSQL 16, Redis 7.2, and Apache Fineract in Docker:

```bash
cd infrastructure/docker
cp .env.example .env
docker compose up -d postgres redis
```

- PostgreSQL will be available at `localhost:5432` (`p2p_platform_dev`).
- Redis will be available at `localhost:6379`.

---

## 5. Non-Negotiable Financial Invariants

1. **Integer Paise Representation:** All money amounts are stored and calculated in integer **Paise (`BIGINT`)** ($1\text{ INR} = 100\text{ Paise}$). Floating point numbers (`FLOAT`, `DOUBLE`, `NUMERIC`) are prohibited for financial calculations.
2. **Double-Entry Accounting Invariant:** For every journal entry:
   $$\sum \text{Debits} \equiv \sum \text{Credits}$$
3. **Statutory Exposure Caps (RBI P2P Directions):**
   - Single borrower exposure: Hard cap at **₹50,000 (5,000,000 paise)** enforced via database check constraints.
   - Aggregate lender exposure: Hard cap at **₹50,00,000 (500,000,000 paise)**. Lenders without a certified Chartered Accountant net worth certificate (> ₹50L) are restricted to **₹10,00,000 (100,000,000 paise)**.
4. **UIDAI Section 29 Compliance:**
   - Raw 12-digit Aadhaar numbers are never stored in any table or log. Masked strictly to `XXXX-XXXX-1234`.
   - PAN numbers are masked (`BNZPR****K`) and indexed via HMAC-SHA256 blind indexing for deterministic uniqueness checks.
