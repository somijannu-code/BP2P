# Architecture Decision Records (ADR-001 through ADR-012)

**Document Reference:** `docs/architecture/phase-2/ARCHITECTURE_DECISIONS.md`  
**Classification:** Authoritative Technical Decision Log  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Status Baseline:** Phase 2 Architecture Specification (Decisions Recorded; Zero Code Written)  

---

## 1. Index of Architecture Decision Records

| ADR ID | Topic | Status | Recommendation Summary |
|:---:|:---|:---:|:---|
| **ADR-001** | Operating & Regulatory Deployment Model | **DECISION PENDING** | Decoupled architecture supporting Model A (Own NBFC) or Model B (LSP to partner) via config profiles. |
| **ADR-002** | Frontend & Client Application Architecture | **ACCEPTED** | Next.js 14 App Router, TypeScript, Tailwind CSS, Radix UI (`shadcn/ui`), React Server Components. |
| **ADR-003** | Backend Gateway Framework | **ACCEPTED** | Node.js 20 LTS with TypeScript, Fastify / Next.js Handlers, Zod, and JOSE asymmetric tokens. |
| **ADR-004** | Authoritative Operational Database | **ACCEPTED** | PostgreSQL 16 Enterprise with integer paise (`BIGINT`), multi-AZ replication. Full deprecation of SQLite. |
| **ADR-005** | Financial Ledger & Accounting Standard | **ACCEPTED** | Strict double-entry general ledger; all balances derived from immutable journal lines; zero floating-point math. |
| **ADR-006** | Apache Fineract Core Banking Role | **ACCEPTED** | Fineract 1.10+ adopted as immutable Core Banking Engine for reducing-balance amortization and General Ledger. |
| **ADR-007** | Workflow & Asynchronous Event Processing | **ACCEPTED** | Transactional Outbox pattern backed by Redis 7.2 and BullMQ workers for asynchronous job dispatch. |
| **ADR-008** | Identity, Authentication & Access Control | **ACCEPTED** | Stateless asymmetric JWT/JOSE, Redis revocation blacklist, WebAuthn/TOTP MFA for administrative roles. |
| **ADR-009** | Document Storage & Legal eSign Protocol | **ACCEPTED** | AWS S3 Mumbai with SSE-KMS customer-managed keys; Digio/Leegality for Aadhaar OTP eSign. |
| **ADR-010** | External Systems Integration Pattern | **ACCEPTED** | Provider-agnostic TypeScript contracts; circuit breakers (Opossum); distributed idempotency keys. |
| **ADR-011** | Infrastructure Hosting & Data Residency | **ACCEPTED** | 100% India data residency (AWS Mumbai primary + AWS Hyderabad DR); zero cross-border replication. |
| **ADR-012** | Observability, SIEM & Security Auditing | **ACCEPTED** | OpenTelemetry auto-instrumentation, Prometheus metrics, structured JSON logging to WORM storage. |

---

## 2. Detailed Architecture Decision Records

### ADR-001: Operating & Regulatory Deployment Model
- **Context:** The platform can operate as a direct RBI-licensed NBFC-P2P (Model A) or as a Lending Service Provider (LSP) to an existing licensed partner (Model B).
- **Alternatives Considered:**
  1. *Model A:* Direct NBFC-P2P License via PRAVAAH.
  2. *Model B:* Technology & LSP Partner to Licensed NBFC.
  3. *Model C:* DSA Referral Agent to Commercial Banks.
- **Decision:** **DECISION PENDING.** The system architecture is designed as a **Configurable Regulated Entity Model**. All UI branding, legal disclosures, and Trustee Escrow API endpoints are driven by dynamic configuration, enabling immediate deployment under either Model A or Model B without codebase refactoring.
- **Consequences:** Ensures zero engineering throwaway while executive sponsors finalize corporate licensing.

---

### ADR-002: Frontend & Client Application Architecture
- **Context:** Delivering responsive, high-performance, accessible borrower and lender interfaces.
- **Alternatives Considered:** (1) Next.js 14 App Router, (2) Single-Page Angular, (3) Pure Vite + React SPA.
- **Decision:** **ACCEPTED.** Adopt Next.js 14 App Router with TypeScript, Tailwind CSS, and Radix UI primitives.
- **Justification:** Reuses the high-quality UI assets in `lendenclub-p2p-platform`; enables server-side rendering (SSR) for public regulatory disclosures and SEO; provides sub-second client navigation.

---

### ADR-003: Backend Gateway Framework
- **Context:** Need for a high-throughput, type-safe API gateway to manage statutory limits, micro-slicing matching, and webhooks.
- **Alternatives Considered:** (1) Java Spring Boot Gateway, (2) Node.js + TypeScript Gateway, (3) Go Gateway.
- **Decision:** **ACCEPTED.** Node.js 20 LTS with TypeScript, Fastify / Next.js Handlers, and Zod.
- **Justification:** Superior developer velocity, native JSON handling for high-volume webhooks, shared TypeScript contracts between frontend and backend, and sub-millisecond asynchronous I/O.

---

### ADR-004: Authoritative Operational Database & Precision
- **Context:** Phase 1 audit revealed that SQLite prototype uses `REAL` (IEEE 754 floating-point) which causes fractional rounding drift (e.g. `161447.91666666666`).
- **Alternatives Considered:** (1) SQLite with string math, (2) MongoDB, (3) PostgreSQL 16 Enterprise.
- **Decision:** **ACCEPTED.** Completely deprecate SQLite. Adopt PostgreSQL 16 Enterprise as the primary operational database. Store all monetary amounts as **64-bit BigInt Paise** (`BIGINT`).
- **Justification:** Guarantees absolute ACID consistency, eliminates floating-point drift, supports row-level security and JSONB indexing, and handles multi-AZ synchronous replication.

---

### ADR-005: Financial Ledger & Accounting Standard
- **Context:** Current prototype directly mutates user balances (`UPDATE balance = balance + ?`).
- **Alternatives Considered:** (1) Mutable balance column with audit log, (2) Immutable double-entry general ledger.
- **Decision:** **ACCEPTED.** Implement strict **Double-Entry General Ledger Accounting**. Every fund movement must have equal debits and credits. Account balances are strictly derived from journal lines.

---

### ADR-006: Apache Fineract Core Banking Role
- **Context:** Evaluating the existing `apache-fineract-backend` repository.
- **Alternatives Considered:** (1) Write custom loan amortization and ledger engine from scratch, (2) Use Apache Fineract as the core banking engine.
- **Decision:** **ACCEPTED.** Adopt Apache Fineract 1.10+ (Java 17, Spring Boot 3) as the immutable **Core Banking Engine** for general ledger accounting, loan schedules, and delinquency tracking.
- **Justification:** Prevents reinventing 10+ years of battle-tested microfinance and banking accounting logic; certified reducing-balance interest algorithms; compliant with regulatory audit inspections.

---

### ADR-007: Workflow & Asynchronous Event Processing
- **Context:** Decoupling long-running tasks (credit bureau queries, eNACH presentation, PDF generation) from synchronous HTTP threads.
- **Alternatives Considered:** (1) Kafka cluster, (2) RabbitMQ, (3) Redis 7.2 + BullMQ.
- **Decision:** **ACCEPTED.** Redis 7.2 Cluster with BullMQ task workers and Transactional Outbox pattern.
- **Justification:** Low operational complexity, sub-millisecond latency, built-in retry mechanisms, dead-letter queues (DLQ), and shared use of Redis for Redlock mutexes.

---

### ADR-008: Identity, Authentication & Access Control
- **Context:** Enforcing zero-trust security and RBAC across 14 employee roles and public users.
- **Alternatives Considered:** (1) Stateful database sessions, (2) Asymmetric stateless JWT/JOSE tokens.
- **Decision:** **ACCEPTED.** Asymmetric JWT (RS256/EdDSA) verified via public keys. Redis token revocation blacklist. Mandatory WebAuthn / TOTP MFA for all admin portal roles.

---

### ADR-009: Document Storage & Legal eSign Protocol
- **Context:** Generating and archiving legally binding loan contracts and KFS documents.
- **Alternatives Considered:** (1) On-premise disk storage, (2) AWS S3 Mumbai with SSE-KMS.
- **Decision:** **ACCEPTED.** AWS S3 Mumbai with SSE-KMS customer-managed keys. Integration with Digio / Leegality for Aadhaar OTP eSign under the Information Technology Act, 2000.

---

### ADR-010: External Systems Integration Pattern
- **Context:** Preventing vendor lock-in and handling third-party outages gracefully.
- **Alternatives Considered:** (1) Direct coupled vendor API calls, (2) Provider-agnostic TypeScript contracts with circuit breakers.
- **Decision:** **ACCEPTED.** Abstract TypeScript interfaces, circuit-breaker isolation (Opossum), distributed idempotency keys (`X-Idempotency-Key`), and constant-time HMAC webhook verification.

---

### ADR-011: Infrastructure Hosting & Data Residency
- **Context:** Fulfilling RBI IT Governance Directions and DPDP Act 2023 data localization mandates.
- **Alternatives Considered:** (1) Multi-region global cloud, (2) 100% India-hosted cloud infrastructure.
- **Decision:** **ACCEPTED.** 100% India-Hosted Infrastructure (AWS Mumbai `ap-south-1` Primary + AWS Hyderabad `ap-south-2` DR). Cross-border replication of PII and financial records is strictly blocked.

---

### ADR-012: Observability, SIEM & Security Auditing
- **Context:** Fulfilling 7-year regulatory audit retention and real-time threat detection.
- **Alternatives Considered:** (1) Ephemeral log files, (2) OpenTelemetry + Prometheus + WORM immutable log storage.
- **Decision:** **ACCEPTED.** OpenTelemetry distributed tracing, Prometheus metrics exporter, structured JSON logging shipped to write-once-read-many (WORM) storage with 7-year retention.
