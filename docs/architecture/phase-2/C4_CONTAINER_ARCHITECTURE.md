# C4 Container Architecture Specification

**Document Reference:** `docs/architecture/phase-2/C4_CONTAINER_ARCHITECTURE.md`  
**Classification:** Enterprise System Architecture (C4 Model – Level 2: Containers)  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** High Cohesion, Loose Coupling, Polyglot Technology Sizing, Zero Commingling  

---

## 1. Container Architecture Overview

The Level 2 C4 Container diagram decomposes the Indian P2P Lending Platform into nine distinct software containers (applications, services, databases, and message stores). Each container executes in isolation, maintains clear boundaries of data ownership, and communicates over well-defined network protocols.

---

## 2. C4 Container Architecture Diagram

```mermaid
flowchart TD
    subgraph "Client Layer"
        WebClient["Web & Mobile App<br/>[Next.js 14 / React / TS]<br/>Delivers Lender & Borrower UI,<br/>Marketplace cards, forms, dashboards"]
        AdminClient["Back-Office Admin Console<br/>[Angular 17 / TS]<br/>Apache Fineract Webapp for finance,<br/>accounting, and product configuration"]
    end

    subgraph "Edge Ingress"
        WAF_ALB["Cloudflare WAF + AWS ALB<br/>[Reverse Proxy & WAF]<br/>DDoS protection, SSL termination,<br/>path-based routing to containers"]
    end

    subgraph "Core Application Services"
        Gateway["P2P Orchestration Gateway<br/>[Node.js 20 LTS / TypeScript]<br/>Owns Auth, Statutory Caps, Micro-Slicing,<br/>Escrow State Machine, and Public APIs"]
        Fineract["Core Banking Engine<br/>[Apache Fineract 1.10+ / Java 17]<br/>Owns Double-Entry Ledger, Chart of Accounts,<br/>Amortization Schedules, Delinquency Engine"]
        Worker["Async Task Worker<br/>[Node.js 20 LTS / BullMQ]<br/>Processes NACH batches, Bureau pulls,<br/>PDF eSign generation, SMS/Email alerts"]
    end

    subgraph "Persistence & Message Stores"
        RedisStore["In-Memory Cache & Lock Store<br/>[Redis 7.2 Cluster]<br/>Redlock mutexes, token bucket rate limits,<br/>and BullMQ background job queues"]
        P2P_DB["P2P Operational Database<br/>[PostgreSQL 16 Primary]<br/>Stores user profiles, marketplace loans,<br/>allocations, statutory exposure tallies"]
        Fin_DB["Core Banking Tenant Database<br/>[PostgreSQL 16 Fineract DB]<br/>Stores double-entry journals, GL accounts,<br/>repayment schedules, loan balances"]
        S3Store["Encrypted Object Storage<br/>[AWS S3 Mumbai ap-south-1]<br/>Stores eSigned PDFs, KYC artifacts,<br/>CA Net Worth certificates (SSE-KMS)"]
    end

    subgraph "External Providers"
        ExtBank["Bank Trustee Escrow API"]
        ExtCIC["Credit Information Bureaus"]
        ExtGov["Digilocker & NSDL"]
        ExtNPCI["NPCI eNACH Rails"]
    end

    WebClient -->|HTTPS / JSON| WAF_ALB
    AdminClient -->|HTTPS / JSON| WAF_ALB

    WAF_ALB -->|Route /api/*| Gateway
    WAF_ALB -->|Route /fineract-provider/*| Fineract

    Gateway -->|Internal mTLS REST| Fineract
    Gateway -->|Acquires Redlock / Dispatches jobs| RedisStore
    Gateway -->|Read/Write ACID SQL (Integer Paise)| P2P_DB
    Gateway -->|Streams files via KMS presigned URLs| S3Store

    Fineract -->|Read/Write Double-Entry SQL| Fin_DB
    AdminClient -.->|Direct Admin REST| Fineract

    Worker -->|Consumes Jobs| RedisStore
    Worker -->|Updates Status / Reads Tradelines| P2P_DB
    Worker -->|Asynchronous Ledger Sync| Fineract
    Worker -->|Uploads Signed Documents| S3Store

    Gateway -->|mTLS VPN API| ExtBank
    Worker -->|mTLS REST / SFTP| ExtCIC
    Gateway -->|OAuth 2.0 / REST| ExtGov
    Worker -->|Signed Batch API| ExtNPCI
```

---

## 3. Container Specifications & Responsibilities

### 3.1 Container 1: Web & Mobile Application (`lendenclub-p2p-platform`)
- **Technology Stack:** Next.js 14 (App Router), React 18/19, TypeScript, Tailwind CSS, Radix UI.
- **Responsibilities:** Renders the responsive public website, lender dashboard, borrower wizard, and borrower servicing screens.
- **Protocols:** Communicates with Gateway via HTTPS REST using standard JSON payloads; receives real-time updates via WebSockets where supported.
- **Data Boundary:** Owns zero persistent server data; purely a stateless presentation shell.

### 3.2 Container 2: P2P Orchestration Gateway
- **Technology Stack:** Node.js 20 LTS, TypeScript, Fastify / Next.js Handlers, Zod, JOSE.
- **Responsibilities:**
  - Authenticates users via stateless asymmetric JWT tokens.
  - Enforces RBI statutory limits (₹50K borrower cap, ₹50L lender cap).
  - Coordinates the fractional micro-slicing matching algorithm.
  - Manages the state machine for Trustee Escrow 1 and Escrow 2.
  - Exposes secured webhooks for bank and payment gateway settlement callbacks.
- **Data Boundary:** Sole authoritative writer to `P2P_DB`.

### 3.3 Container 3: Core Banking Engine (`apache-fineract-backend`)
- **Technology Stack:** Apache Fineract 1.10+ (Spring Boot 3, Java 17, Hibernate, Liquibase).
- **Responsibilities:**
  - Maintains the double-entry Chart of Accounts for all escrow and loan assets.
  - Computes exact reducing-balance monthly amortization schedules.
  - Tracks delinquency aging (SMA-0, SMA-1, SMA-2, NPA) and accrues administrative late charges.
- **Data Boundary:** Sole authoritative writer to `Fin_DB`. Never touches `P2P_DB`.

### 3.4 Container 4: Back-Office Admin Console (`apache-fineract-webapp`)
- **Technology Stack:** Angular 17, TypeScript, Angular Material.
- **Responsibilities:** Dedicated internal portal for finance officers, accounting managers, and system auditors to inspect general ledger journal entries and configure loan products.
- **Protocols:** Communicates directly with Apache Fineract REST endpoints via internal VPN / ALB.

### 3.5 Container 5: Async Task Worker
- **Technology Stack:** Node.js 20 LTS, TypeScript, BullMQ.
- **Responsibilities:** Executes asynchronous background tasks:
  - Daily eNACH presentation batch compilation at 04:00 IST.
  - Asynchronous credit bureau score pulls.
  - PDF loan agreement assembly and digital signature stamp application.
  - Trai DLT SMS and transactional email dispatch.
- **Data Boundary:** Accesses `P2P_DB` and `S3Store`.

### 3.6 Container 6: In-Memory Cache & Mutex Store (`RedisStore`)
- **Technology Stack:** Redis 7.2 Cluster (Multi-AZ).
- **Responsibilities:**
  - Houses distributed locks (`Redlock`) to prevent concurrent over-allocation of marketplace loans.
  - Tracks API token bucket rate limits per IP/user.
  - Provides reliable message queues for `BullMQ` workers.

### 3.7 Container 7: P2P Operational Database (`P2P_DB`)
- **Technology Stack:** PostgreSQL 16 Enterprise (AWS Aurora PostgreSQL).
- **Schema Responsibility:** Stores `participants`, `borrower_profiles`, `lender_profiles`, `loans`, `loan_allocations`, `lender_approvals`, `idempotency_keys`, and `audit_events`.
- **Data Invariant:** All monetary amounts stored as `BIGINT` in **Paise**.

### 3.8 Container 8: Core Banking Database (`Fin_DB`)
- **Technology Stack:** PostgreSQL 16 Enterprise (Dedicated Database Instance).
- **Schema Responsibility:** Houses Fineract core banking tables: `m_appuser`, `m_client`, `m_loan`, `m_loan_repayment_schedule`, `acc_gl_account`, and `acc_gl_journal_entry`.

### 3.9 Container 9: Encrypted Object Storage (`S3Store`)
- **Technology Stack:** AWS S3 (Mumbai `ap-south-1`) with Server-Side Encryption (SSE-KMS).
- **Responsibilities:** Stores signed loan agreements, Digilocker XML hashes, CA Net Worth certificates, and monthly credit bureau TUDF archival files.
