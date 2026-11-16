# Phase 3 Architecture Reconciliation & System Boundary Specification

**Document Reference:** `docs/implementation/phase-3/PHASE_3_ARCHITECTURE_RECONCILIATION.md`  
**Classification:** Enterprise System Boundary & Component Ownership Specification  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Status:** **APPROVED ARCHITECTURAL BASELINE** (Phase 3 Foundation)  

---

## 1. Executive Problem Statement & Resolution

During Phase 1 and Phase 2, multiple architectural options were evaluated across the technology stack:
- Option A: Single full-stack Next.js 14 application with embedded API route handlers.
- Option B: Next.js 14 frontend + Standalone Node.js Fastify API Gateway + Apache Fineract.
- Option C: Next.js 14 frontend + Custom Spring Boot Microservice Gateway + Apache Fineract.

To adhere to the core architectural guideline—**"Prefer the simplest architecture that meets the complete financial, security, scalability, and maintainability requirements without introducing redundant backend frameworks"**—this document explicitly establishes the system boundaries and component ownership model.

---

## 2. Framework Evaluation & Strategic Decisions

### 2.1 The Role of Next.js 14 API Layer: Backend-For-Frontend (BFF) & Gateway
- **Decision:** **RETAIN NEXT.JS 14 ROUTE HANDLERS AS THE UNIFIED API GATEWAY / BFF.**
- **Rationale:**
  1. Next.js 14 App Router route handlers (`src/app/api/*`) run in a full Node.js 20+ runtime environment (not an edge worker).
  2. Route handlers have direct access to database connection pooling (`pg`), Redis (`ioredis`), cryptographic libraries (`crypto`, `jose`), and file streams.
  3. Deploying a separate, standalone Node.js daemon (e.g. Express or Fastify) in addition to Next.js creates redundant serialization overhead, dual authentication middleware, and network latency between identical server nodes without any functional benefit.
  4. Next.js route handlers serve as the **Stateless P2P Orchestration Gateway**, enforcing authentication, Zod payload validation, statutory caps, distributed locking, and outbox event emission.

### 2.2 The Role of Spring Boot: Confined Exclusively to Apache Fineract
- **Decision:** **DO NOT INTRODUCE A CUSTOM SPRING BOOT SERVICE.**
- **Rationale:**
  1. Apache Fineract 1.10+ is ALREADY an enterprise Spring Boot 3 / Java 17 platform encompassing over 30 modular banking sub-projects.
  2. Introducing a second, custom Spring Boot service alongside Fineract would force developers to maintain duplicate build systems (Gradle + npm), duplicate type definitions (Java DTOs + TypeScript types), and split business logic across two compiled runtimes.
  3. Spring Boot belongs strictly to the **Apache Fineract Core Banking Engine**. All custom P2P business orchestration, marketplace matching, and customer-facing APIs remain in **TypeScript / Node.js**.

### 2.3 The Role of Apache Fineract: Core Banking General Ledger & Amortization
- **Decision:** **FINERACT AS IMMUTABLE CORE BANKING ENGINE; NOT AS THE DIRECT P2P MARKETPLACE MATCHING STORE.**
- **Rationale:**
  1. Fineract excels at double-entry general ledger accounting (`acc_gl_journal_entry`), reducing-balance amortization schedule calculation, interest accrual, and delinquency aging (SMA/NPA).
  2. However, Fineract natively models 1-borrower-to-1-institution (or 1-to-1 group) loan structures. Fineract does **not** natively enforce Indian NBFC-P2P regulatory constraints:
     - The ₹50,000 single lender-to-borrower exposure cap.
     - The ₹50,00,000 aggregate lender investment cap with CA Net Worth verification.
     - Explicit individual lender affirmative consent records per loan tranche.
     - Bank Trustee Escrow 1 and Escrow 2 segregated virtual account state transitions.
     - T+1 bank-working-day escrow aging auto-refunds.
  3. Therefore, Fineract is leveraged strictly for what it does best: **General Ledger of Record and Standardized Reducing-Balance Loan Amortization**.

### 2.4 The Mandate for a Dedicated P2P Participant Subledger
- **Decision:** **IMPLEMENT A DEDICATED P2P FINANCIAL SUBLEDGER IN POSTGRESQL 16.**
- **Rationale:**
  1. When a ₹50,000 loan is funded by Lender A (₹20,000), Lender B (₹15,000), and Lender C (₹15,000), the platform must maintain an immutable record of each individual lender's tranche, their affirmative digital consent, and their exact contractual share of every future EMI repayment down to the exact paisa.
  2. The P2P Subledger tracks:
     - `loan_allocations` (1-to-N borrower-lender mapping).
     - `lender_approvals` (Affirmative individual approval timestamps and IP logs).
     - `repayment_allocations` (Pro-rata principal, interest, and fee splits per realized EMI).
     - `lender_portfolios` (Active principal outstanding per lender).

---

## 3. Authoritative Data Ownership Matrix

To eliminate split-brain data corruption, every domain entity is assigned a **Single Authoritative System of Record**:

| Domain Entity / Data Category | Authoritative System of Record | Storage Engine | Read-Only Mirror / Replica |
|:---|:---:|:---:|:---:|
| **Participant Identity & KYC Records** | P2P Orchestration Gateway | PostgreSQL 16 (`P2P_DB`) | Cached in Redis (TTL 15m) |
| **Aadhaar Masked Tokens & PAN Hashes** | P2P Orchestration Gateway | PostgreSQL 16 (`P2P_DB`) | Zero external replication |
| **Marketplace Loans & Listings** | P2P Orchestration Gateway | PostgreSQL 16 (`P2P_DB`) | Cached in Redis for filtering |
| **P2P Allocations & Subledger (1-to-N)**| **P2P Orchestration Gateway** | **PostgreSQL 16 (`P2P_DB`)** | None (ACID Transactional) |
| **Statutory Exposure Tallies (₹50K / ₹50L)**| **P2P Orchestration Gateway** | **PostgreSQL 16 (`P2P_DB`)** | Verified before allocation |
| **Distributed Locks & Mutexes** | P2P Orchestration Gateway | Redis 7.2 Cluster | Ephemeral (TTL 5s–60s) |
| **Transactional Outbox Events** | P2P Orchestration Gateway | PostgreSQL 16 (`P2P_DB`) | Shipped to BullMQ Queue |
| **Double-Entry General Ledger Accounts** | **Apache Fineract** | **PostgreSQL 16 (`Fin_DB`)** | Reconciled with Gateway |
| **Loan Amortization Schedules** | **Apache Fineract** | **PostgreSQL 16 (`Fin_DB`)** | Synced to P2P Gateway |
| **Delinquency Bucketing (SMA/NPA)** | **Apache Fineract** | **PostgreSQL 16 (`Fin_DB`)** | Synced daily to P2P Gateway |
| **Bank Trustee Escrow Realized State** | Bank-Promoted Trustee | Bank Core System | Synced via Ingestion Webhooks |

---

## 4. End-to-End System Boundary Topology

```mermaid
flowchart TD
    subgraph "Presentation Tier"
        Web["Next.js 14 Client<br/>(Lender & Borrower Portals)"]
        Admin["Angular 17 Client<br/>(Mifos / Fineract Back-Office)"]
    end

    subgraph "Gateway Tier (Node.js 20 / TypeScript)"
        API["Next.js Route Handlers (/api/*)<br/>- Stateless JWT Auth (JOSE)<br/>- Zod Schema Validation<br/>- Distributed Idempotency Guards<br/>- RBI Statutory Limit Interceptor"]
        Outbox["Transactional Outbox Processor<br/>(BullMQ Worker)"]
    end

    subgraph "P2P Operational Core (PostgreSQL 16)"
        Subledger["P2P Financial Subledger<br/>- 1-to-N Loan Allocations<br/>- Individual Lender Approvals<br/>- Pro-Rata Repayment Splits<br/>- BigInt Integer Paise Precision"]
        Exposure["Statutory Exposure Tallies<br/>- ₹50K Single Borrower Checks<br/>- ₹50L Lender Aggregate Checks<br/>- CA Net Worth Status"]
    end

    subgraph "Core Banking Core (Apache Fineract 1.10+)"
        GL["Double-Entry General Ledger<br/>- Chart of Accounts (1001/1002/2001/4001)<br/>- Balanced Journal Debits & Credits"]
        Amort["Reducing-Balance Amortization Engine<br/>- Precise Monthly EMI Schedules<br/>- SMA-0 to NPA Delinquency Engine"]
    end

    subgraph "Reconciliation Layer"
        Recon["Daily Three-Way Reconciliation Daemon<br/>Bank Trustee MT940 == P2P Subledger == Fineract General Ledger"]
    end

    Web -->|HTTPS REST| API
    Admin -->|HTTPS REST| GL

    API -->|ACID SQL| Subledger
    API -->|ACID SQL| Exposure
    API -->|Internal mTLS REST Client| GL
    API -->|Internal mTLS REST Client| Amort

    Outbox --> API
    Subledger -.-> Recon
    GL -.-> Recon
```

---

## 5. Architectural Reconciliation Summary

1. **Simplicity Preserved:** Next.js Route Handlers serve as the unified API Gateway and BFF, avoiding the deployment overhead of a third backend daemon.
2. **Specialization Respected:** Apache Fineract acts as the certified banking accounting engine; PostgreSQL acts as the high-throughput operational P2P subledger.
3. **Financial Invariant Guaranteed:** All balances in the P2P subledger are derived from immutable allocation records stored in 64-bit BigInt Paise.
