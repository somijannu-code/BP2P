# Final Technology Stack Recommendation & Specification

**Document Reference:** `docs/architecture/phase-2/TECHNOLOGY_STACK_FINAL_RECOMMENDATION.md`  
**Classification:** Enterprise Technology Blueprint & Engineering Standards  
**Governing Standard:** RBI Master Direction on IT Governance (2023) & RBI NBFC-P2P Directions, 2025  
**Version:** 2.0 (Phase 2 Master Architecture)  

---

## 1. Definitive Architecture Stack Summary

The platform stack balances high transaction throughput, zero calculation precision drift, sub-second latency, and strict Indian regulatory sovereignty:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       DEFINITIVE TECHNOLOGY STACK                           │
├─────────────────────┬───────────────────────────┬───────────────────────────┤
│ Layer               │ Primary Technology        │ Key Engineering Rationale │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Presentation Tier   │ Next.js 14 App Router     │ High-performance SSR,     │
│                     │ TypeScript, Tailwind CSS, │ accessible components,    │
│                     │ Radix UI (`shadcn/ui`)    │ mobile-first responsiveness│
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ API & Orchestration │ Node.js 20 LTS            │ High-concurrency I/O,     │
│ Gateway             │ TypeScript, Fastify /     │ shared TypeScript schemas,│
│                     │ Next.js Handlers, Zod     │ sub-millisecond execution │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Core Banking Engine │ Apache Fineract 1.10+     │ Immutable double-entry    │
│                     │ Spring Boot 3, Java 17,   │ ledger, certified reducing│
│                     │ Hibernate                 │ balance amortization      │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Primary Database    │ PostgreSQL 16 Enterprise  │ 64-bit integer paise math,│
│                     │ (AWS Aurora PostgreSQL)   │ strict ACID, row-level sec│
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Cache & Lock Store  │ Redis 7.2 Cluster         │ Redlock distributed mutex,│
│                     │                           │ token bucket rate limits  │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Asynchronous Queue  │ BullMQ (Node.js)          │ Reliable retries, DLQ,    │
│                     │                           │ non-blocking backgrounding│
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Encrypted Storage   │ AWS S3 Mumbai (ap-south-1)│ SSE-KMS customer keys,    │
│                     │                           │ 100% India data residency │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ Observability       │ OpenTelemetry, Prometheus,│ Distributed tracing,      │
│                     │ Grafana, Structured JSON  │ 7-year WORM audit log retention│
└─────────────────────┴───────────────────────────┴───────────────────────────┘
```

---

## 2. Layer-by-Layer Architectural Deep-Dive

### 2.1 Presentation Tier: Next.js 14 App Router
- **Choice:** Next.js 14 with TypeScript, Tailwind CSS, and Radix UI primitives.
- **Why it Wins:**
  - Enables Server-Side Rendering (SSR) for public regulatory disclosures and marketing pages, ensuring instant initial load time and SEO compliance.
  - Client components provide dynamic, interactive dashboards for lenders and borrowers without page reloads.
  - Reuses the existing clean design assets in `lendenclub-p2p-platform` without discarding past work.

### 2.2 Orchestration Gateway: Node.js 20 LTS & TypeScript
- **Choice:** Node.js 20 LTS with TypeScript, Fastify / Next.js Handlers, Zod, and JOSE.
- **Why it Wins:**
  - High-velocity async I/O handles hundreds of simultaneous webhook deliveries from payment gateways, bank trustees, and bureau providers.
  - Zod delivers runtime input validation guaranteeing that malformed, oversized, or malicious payloads are rejected before reaching business logic.
  - Shared TypeScript domain types between frontend and gateway eliminate API contract mismatches.

### 2.3 Core Banking & Accounting: Apache Fineract 1.10+
- **Choice:** Apache Fineract 1.10+ (Java 17, Spring Boot 3).
- **Why it Wins:**
  - Fineract is the world-renowned open-source core banking platform for financial inclusion, used by hundreds of financial institutions globally.
  - Provides complete out-of-the-box double-entry accounting, loan product configuration, automated interest accrual, and delinquency bucketing.
  - Eliminates the immense risk of custom-building core banking math.

### 2.4 Authoritative Persistence: PostgreSQL 16 Enterprise
- **Choice:** PostgreSQL 16 Enterprise (AWS Aurora Multi-AZ).
- **Why it Wins:**
  - Standardized **`BIGINT`** storage for all monetary amounts in paise guarantees zero floating-point calculation drift.
  - ACID transaction isolation guarantees that loan allocation and fund mapping execute with absolute transactional atomicity.
  - Multi-AZ synchronous replication fulfills the statutory **RPO = 0** requirement for financial transactions under RBI IT Governance directions.

### 2.5 Caching & Distributed Locks: Redis 7.2 Cluster
- **Choice:** Redis 7.2 (Multi-AZ Cluster).
- **Why it Wins:**
  - Implements the **Redlock** distributed locking algorithm to prevent race conditions when multiple lenders concurrently fund the same loan.
  - Houses the sliding-window token bucket rate limiter to protect public endpoints from brute-force OTP and credential attacks.

---

## 3. DevSecOps & Toolchain Standards

1. **Language & Toolchains:**
   - Node.js: `v20.18.0` LTS (pinned via `.nvmrc`).
   - Java: OpenJDK `17.0.12` LTS (Zulu aarch64 / x86_64).
   - Package Manager: `npm` with locked `package-lock.json`.
2. **Containerization:** Multi-stage Docker builds creating unprivileged, hardened distroless runtime containers.
3. **Automated Quality Gates:**
   - Pre-push type checking: `tsc --noEmit`.
   - Security scanning: Automated SAST and secret scanning blocking plain text credentials and 12-digit Aadhaar patterns.
   - CodeRabbit automated pull request reviews with assertive quality profiles.
