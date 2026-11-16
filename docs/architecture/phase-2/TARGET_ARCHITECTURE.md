# Target System Architecture Specification

**Document Reference:** `docs/architecture/phase-2/TARGET_ARCHITECTURE.md`  
**Classification:** Enterprise System Architecture & Topology  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** Decoupled Modular Monolith / Micro-Services; Double-Entry General Ledger; Fiduciary Dual-Escrow Isolation

---

## 1. Architectural Philosophy & Core Invariants

The target architecture is engineered to guarantee four immutable architectural invariants:
1. **Mathematical Invariant:** All financial values are modeled in **64-bit BigInt Paise** (`1 INR = 100 Paise`). Zero floating-point representation is permitted in data stores, serialization layers, or arithmetic computations.
2. **Accounting Invariant:** Balances are never standalone mutable columns. Account balances are strictly derived from immutable double-entry journal debits and credits ($\sum \text{Debits} \equiv \sum \text{Credits}$).
3. **Fiduciary Invariant:** Customer funds never touch the platform operator's operational accounts. Inflows and outflows route exclusively through independent Bank-Promoted Trustee Escrow accounts (Escrow 1 for Lenders, Escrow 2 for Borrowers).
4. **Regulatory Invariant:** Statutory boundaries (RBI ₹50,000 single borrower cap, ₹50,00,000 lender exposure cap with CA certificate check, 36-month tenure cap, and individual lender affirmative approvals) are hardcoded into validation interceptors that cannot be bypassed by configuration.

---

## 2. Multi-Tier Target Architecture Topology

```mermaid
flowchart TD
    subgraph "Tier 1: Client & Presentation Tier (Next.js 14 / React)"
        PWA["Responsive Web & Mobile PWA<br/>(Tailwind CSS + Radix UI + TypeScript)"]
        LP["Lender Portal (Dashboard / Marketplace)"]
        BP["Borrower Portal (Application / Servicing)"]
        AP["Admin & Operations Console (RBAC)"]
    end

    subgraph "Tier 2: Edge & Security Ingress"
        WAF["Cloudflare Enterprise WAF<br/>(DDoS, Bot Mitigation, TLS 1.3 Termination)"]
        ALB["AWS Application Load Balancer<br/>(Multi-AZ Health Checks, Path Routing)"]
    end

    subgraph "Tier 3: P2P Orchestration Gateway (Node.js 20 LTS / TypeScript)"
        Auth["Stateless Auth & RBAC (JWT/JOSE)"]
        Rules["RBI Statutory Rules Engine (Caps & Aging)"]
        Matcher["P2P Slicing & Matching Engine"]
        EscrowMgr["Dual-Escrow State Machine Orchestrator"]
        Idemp["Distributed Idempotency Interceptor"]
        QueueMgr["Async Job Producer (BullMQ)"]
    end

    subgraph "Tier 4: Core Banking & General Ledger (Apache Fineract 1.10+)"
        GL["Double-Entry General Ledger (Chart of Accounts)"]
        Amort["Reducing-Balance Amortization Engine"]
        Delinq["Delinquency & Penalty Engine (SMA/NPA)"]
        ClientMgmt["Borrower & Lender Regulatory Profiles"]
    end

    subgraph "Tier 5: Distributed Caching & Event Bus"
        Redis["Redis 7.2 Cluster<br/>(Redlock Distributed Mutex, Token Bucket, BullMQ)"]
    end

    subgraph "Tier 6: Authoritative Persistence Tier"
        PG_P2P["PostgreSQL 16 (Primary)<br/>P2P Operational State & Allocations"]
        PG_FIN["PostgreSQL 16 (Tenant DB)<br/>Fineract Core Banking & Ledger"]
        S3["AWS S3 Mumbai (ap-south-1)<br/>SSE-KMS Encrypted Signed Loan Packs & Audit"]
    end

    subgraph "Tier 7: External Regulated Infrastructure"
        Trustee["Bank-Promoted Trustee API (Escrow 1 & 2)"]
        CIC["Credit Information Companies (CIBIL/Experian)"]
        eSign["Digio / Leegality (Aadhaar OTP eSign)"]
        PaymentRails["NPCI eNACH / UPI AutoPay 2.0"]
        KYC_Gov["Digilocker & NSDL PAN Verification"]
    end

    PWA --> WAF
    LP --> WAF
    BP --> WAF
    AP --> WAF
    WAF --> ALB
    ALB --> Auth
    Auth --> Rules
    Rules --> Matcher
    Matcher --> EscrowMgr
    EscrowMgr --> Idemp
    Idemp --> QueueMgr

    EscrowMgr <--> Redis
    Matcher <--> Redis
    QueueMgr <--> Redis

    EscrowMgr -->|Internal mTLS REST| GL
    EscrowMgr -->|Internal mTLS REST| Amort
    EscrowMgr -->|Internal mTLS REST| Delinq

    Idemp --> PG_P2P
    GL --> PG_FIN
    Amort --> PG_FIN

    EscrowMgr -->|mTLS / VPN| Trustee
    Matcher --> CIC
    EscrowMgr --> eSign
    EscrowMgr --> PaymentRails
    Auth --> KYC_Gov
    EscrowMgr --> S3
```

---

## 3. Tier Responsibilities & Boundaries

### 3.1 Tier 1: Client & Presentation Tier
- **Stack:** Next.js 14 App Router, TypeScript, Tailwind CSS, Radix UI (`shadcn/ui`).
- **Role:** Delivers responsive, accessible (WCAG 2.1 AA) portals for Lenders, Borrowers, and Operations.
- **Boundary Invariant:** The presentation tier owns zero business logic, never calculates financial amortization, and knows nothing about internal Apache Fineract database structures. It communicates strictly via typed JSON REST APIs to the Gateway.

### 3.2 Tier 2: Edge & Ingress Security
- **Components:** Cloudflare Enterprise WAF + AWS Application Load Balancer.
- **Role:** Terminates TLS 1.3, mitigates DDoS attacks, filters OWASP Top 10 web injection vectors, and distributes traffic across availability zones in Mumbai.

### 3.3 Tier 3: P2P Orchestration Gateway
- **Stack:** Node.js 20 LTS, TypeScript, Fastify / Next.js Route Handlers, Zod, JOSE.
- **Role:** The core business workflow orchestrator:
  - Enforces stateless authentication and granular RBAC.
  - Intercepts requests with unique `X-Idempotency-Key` tracking.
  - Enforces statutory exposure limits (₹50K borrower cap, ₹50L lender cap).
  - Executes the fractional micro-slicing matching algorithm with Redis Redlock mutex.
  - Orchestrates bank webhook events into ledger transactions.

### 3.4 Tier 4: Core Banking & Ledger Tier (Apache Fineract)
- **Stack:** Apache Fineract 1.10+ (Spring Boot 3, Java 17, Hibernate).
- **Role:** The immutable financial engine of record:
  - Maintains the double-entry Chart of Accounts for Escrow 1, Escrow 2, Receivables, and Payables.
  - Generates exact reducing-balance monthly amortization schedules.
  - Manages delinquency classification (SMA-0, SMA-1, SMA-2, NPA) and accrues administrative penal charges.

### 3.5 Tier 5: Distributed Caching & Messaging
- **Stack:** Redis 7.2 (Multi-AZ replication).
- **Role:** Provides sub-millisecond distributed locks (`Redlock`) during concurrent loan allocation, sliding-window rate limiting, and reliable queue processing for background jobs via `BullMQ`.

### 3.6 Tier 6: Authoritative Persistence Tier
- **Operational Database:** PostgreSQL 16 (P2P Gateway schema) handling user profiles, marketplace listings, loan allocations, and audit logs.
- **Ledger Database:** PostgreSQL 16 (Fineract tenant schema) storing immutable double-entry journal entries.
- **Encrypted Document Storage:** AWS S3 Mumbai (`ap-south-1`) with SSE-KMS customer-managed keys storing signed loan agreements and CA Net Worth certificates.

### 3.7 Tier 7: External Regulated Infrastructure
- **Role:** Interfaces with Bank-Promoted Trustee Escrow APIs, NPCI eNACH/UPI AutoPay, Credit Bureaus (CIBIL/Experian), Digilocker, NSDL, and Aadhaar eSign ESPs over secure, authenticated tunnels.

---

## 4. Key Architectural Patterns

1. **Transactional Outbox Pattern:** Guarantees reliable publishing of financial domain events (e.g., `LoanFullyCommittedEvent`, `RepaymentRealizedEvent`) to message queues without two-phase commit distributed transaction overhead.
2. **Idempotency Guard Pattern:** Every state-altering HTTP endpoint checks incoming `X-Idempotency-Key` against a Redis / PostgreSQL cache before execution, returning cached responses on retries.
3. **Circuit Breaker Pattern:** Wraps external vendor adapters (Digilocker, NSDL, CIBIL) to isolate third-party outages and prevent thread pool exhaustion.
