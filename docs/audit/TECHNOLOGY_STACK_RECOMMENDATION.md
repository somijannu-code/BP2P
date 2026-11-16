# Target Technology Stack Recommendation

**Audit Date:** November 2026  
**Scope:** `lendenclub-p2p-platform`, `apache-fineract-backend`, `apache-fineract-webapp`  
**Classification:** Enterprise Fintech Architecture Specification  
**Design Priorities:** Regulatory Compliance (RBI), Financial Invariants, Zero Precision Drift, Sub-Second Latency, High Availability

---

## 1. System Topology Overview

To deliver high transaction throughput, zero calculation drift, and strict regulatory isolation, the platform is structured into four decoupled layers:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           EDGE & CLIENT LAYER                               │
│  - Next.js 14 App Router (React, Tailwind CSS, TypeScript)                 │
│  - PWA Mobile Shell (Android / iOS WebView & Responsive Web)                │
│  - Cloudflare Enterprise WAF / DDoS Mitigation / SSL Termination            │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ HTTPS / WSS
┌──────────────────────────────────────▼──────────────────────────────────────┐
│                      P2P ORCHESTRATION GATEWAY                              │
│  - Node.js / TypeScript (Next.js Handlers or Fastify Service)               │
│  - Stateless JWT / JOSE Authentication & Role-Based Access Control          │
│  - Zod Input Sanitization & Payload Validation                              │
│  - Distributed Idempotency Interceptor                                     │
│  - RBI Regulatory Exposure Rule Engine (₹50K / ₹50L limits)                 │
│  - Real-Time P2P Micro-Slicing & Fractional Matching Engine                │
└──────────────────┬──────────────────────────────────────────┬───────────────┘
                   │                                          │
        Internal mTLS REST                         Redis Queue & Locks
                   │                                          │
┌──────────────────▼──────────────────┐   ┌──────────────────▼────────────────┐
│      CORE BANKING LEDGER            │   │      DISTRIBUTED SERVICES         │
│  - Apache Fineract 1.10+ (Java 17)  │   │  - Redis 7.2 (Redlock, Caching)   │
│  - Double-Entry General Ledger      │   │  - BullMQ (Background Workers)    │
│  - Reducing Balance Amortization    │   │  - Trustee Escrow Bank Adapters   │
│  - Delinquency & Penalty Tracking   │   │  - NSDL PAN / Digilocker KYC      │
│  - Interest Accrual Engines         │   │  - Digio / Leegality eSign API    │
└──────────────────┬──────────────────┘   └──────────────────┬────────────────┘
                   │                                          │
┌──────────────────▼──────────────────────────────────────────▼───────────────┐
│                           PERSISTENCE LAYER                                 │
│  - PostgreSQL 16 (Primary DB: ACID, Read Replicas, Partitioning)           │
│  - Encrypted Object Store (AWS S3 / Cloudflare R2 for signed loan agreements)│
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Component Technology Specifications

### 2.1 Presentation Tier (Frontend Web & Mobile)
- **Framework:** Next.js 14 (App Router, Server Components where appropriate, Client Components for interactive dashboards).
- **Language:** TypeScript 5.x (Strict mode enabled, `noImplicitAny: true`).
- **Styling & UI Kit:** Tailwind CSS + Radix UI primitives (`shadcn/ui` design system).
- **State Management:** TanStack Query (v5) for server cache synchronization; Zustand for local client state.
- **Form Management & Validation:** React Hook Form + Zod.
- **Charts & Financial Visualizations:** Recharts / Lucide React icons.

### 2.2 P2P Orchestration Gateway & Business API
- **Runtime:** Node.js 20 LTS (or 22 LTS).
- **API Framework:** Next.js Route Handlers (for unified deployment) or dedicated Fastify microservice.
- **Data Validation:** Zod (every incoming HTTP payload must parse through a typed Zod schema).
- **Security & Tokens:** `jose` library for JWT signing/verification with RS256/EdDSA asymmetric keys; PBKDF2 / Argon2id for password/PIN hashing.
- **Distributed Locking:** `ioredis` + Redlock algorithm for atomic loan allocation and race-condition prevention during auto-invest matching.

### 2.3 Core Banking & Ledger Tier (Apache Fineract)
- **Engine:** Apache Fineract 1.10+ (Spring Boot 3, Java 17).
- **Capabilities Leveraged:**
  - Standardized double-entry chart of accounts.
  - Loan product configuration (Personal, Business, Merchant P2P loans).
  - Reducing-balance monthly amortization schedule generation.
  - Delinquency bucketing (SMA-0, SMA-1, SMA-2, NPA classification under RBI prudential norms).
  - Automated accrual and capitalization of interest.

### 2.4 Persistence Tier
- **Relational Database:** PostgreSQL 16.
  - **Financial Precision:** All monetary amounts stored as `BIGINT` in **Paise** (integer minor currency units). Zero floating-point columns.
  - **Constraints:** Strict foreign keys, `CHECK (amount > 0)`, `CHECK (amount <= 5000000)` (statutory caps).
  - **Partitioning:** Monthly range partitioning on audit logs, investment journals, and repayment schedules.
- **Document & File Storage:** S3-compatible object storage with AES-256 server-side encryption and strict bucket policies. Stores eSigned loan agreements, Aadhaar XML hashes, and CA Net Worth certificates.

### 2.5 Asynchronous Processing & Messaging
- **Task Queue:** BullMQ on Redis 7.2.
- **Scheduled Tasks:**
  - Daily EMI billing presentation (T-3 notification to borrowers).
  - eNACH / UPI AutoPay mandate presentation on repayment due dates.
  - Bureau data export generation (monthly CIBIL/Experian batch files).
  - Failed transaction reconciliation jobs.

---

## 3. External Fintech Integrations

| Capability | Recommended Provider / Protocol | Regulatory Standard |
|:---|:---|:---|
| **Identity / Aadhaar KYC** | Digilocker API / UIDAI AUA/KUA partner (Signzy / Karza) | Aadhaar Act Section 29 / RBI Master Direction on KYC |
| **PAN Verification** | NSDL / UTIITSL API (Instant PAN validity & name matching) | Income Tax Dept / PMLA |
| **Bank Account Validation** | Penny-Drop Verification API + Name Match (Cashfree / Razorpay) | RBI Digital Lending Guidelines 2022 |
| **Trustee Escrow Accounts** | ICICI Bank P2P Escrow API / Axis Bank / Yes Bank Trustee | RBI NBFC-P2P Master Directions 2017/2024 |
| **Repayment Mandates** | NPCI eNACH (API / NetBanking / Debit Card) + UPI AutoPay 2.0 | NPCI Procedural Guidelines |
| **Loan Agreement eSign** | Digio / Leegality (Aadhaar OTP eSign via CDAC / NSDL ESP) | Information Technology Act, 2000 |
| **Credit Bureau Data** | TransUnion CIBIL, CRIF High Mark, Experian, Equifax APIs | CICRA 2005 |

---

## 4. Infrastructure & DevSecOps Specification

- **Containerization:** Docker multi-stage builds producing hardened, distroless images.
- **Database Migrations:** Flyway (for Fineract) and Prisma / Drizzle / Knex migrations (for P2P Gateway). Zero untracked manual schema edits.
- **CI/CD Pipeline:** GitHub Actions executing:
  1. TypeScript type checking (`tsc --noEmit`).
  2. ESLint & security linting.
  3. Unit and integration tests with ephemeral PostgreSQL containers.
  4. CodeRabbit PR review bot for automated security and performance validation.
- **Observability:**
  - OpenTelemetry auto-instrumentation.
  - Prometheus metrics exporter for business KPIs (Active Loans, Disbursed Capital, Delinquency Rate, Escrow Float).
  - Centralized structured JSON logging with correlation IDs (`X-Correlation-ID`) across frontend, gateway, and core banking.
