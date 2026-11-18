# PHASE 13.1 — INITIAL DEPLOYMENT & INTEGRATION AUDIT

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Parent Phase:** Phase 13 — Production-Grade Staging Infrastructure (`d1eb12a1e3597fae6939576982d237a71a1d77d1`)  
**Current Branch:** `phase-13.1/real-deployment-live-infrastructure`  
**Starting Working Tree:** Clean (`git status --short` empty)  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Audit Date:** 18 November 2026

---

## 1. Host & External Infrastructure Reality Check

| Capability / Tool | Host Status | Impact on Phase 13.1 |
| :--- | :--- | :--- |
| **OS / CPU / Runtime** | macOS (`darwin`, `arm64`), Node `v22.23.4`, npm `10.9.9`, `clang`, `make`, `openssl`, `curl`, `python3`, `java` | Supports native multi-process daemons and real TLS 1.3 ingress verification. |
| **Docker / Container Engine** | `docker`, `docker-compose`, `podman`, `colima`, `orbstack`, `lima` = **NOT INSTALLED** | Hardened `docker-compose.staging.yml` & `nginx` TLS ingress manifests can be authored/updated, but actual container startup (`docker compose up`) is a **host deployment blocker** and must be reported **`NOT_TESTED`** until run on a Docker-enabled host. |
| **PostgreSQL 16.15** | Genuine native compiled `postgres`, `initdb`, `pg_ctl` (`16.15`) present via `embedded-postgres` | **Executable & Verifiable** as real standalone multi-process TCP server with least-privilege roles. |
| **Redis Server** | System `redis-server` not installed; `clang`/`make` present (`redis-memory-server` available via npm) | Installing `redis-memory-server` enables a **genuine standalone TCP `redis-server` daemon** for real multi-instance testing. |
| **HTTPS / TLS Reverse Proxy** | `nginx`/`caddy` not installed; `/usr/bin/openssl` + Node `https` TLS 1.3 server available | Enables a **genuine TLS 1.3 HTTPS reverse proxy** (`https://127.0.0.1:8443`) with X.509 certificates, `Secure` cookies (`SESSION_COOKIE_SECURE=true`), HSTS, request-size limits, and multi-instance load balancing, plus production `nginx` config for containerized hosts. |
| **External Credentials** | Shell env contains **0** external provider credentials (`OIDC_*`, `FINERACT_*`, `SMTP_*`, `TWILIO_*`, `ICICI_*`, `PAN_*`, `AADHAAR_*` all unset) | External IdP, Fineract server, Trustee Bank Escrow, Email/SMS/OTP, and KYC/Bureau APIs must be classified **`NOT_CONFIGURED`** or **`SIMULATED`** with exact prerequisites documented. |

---

## 2. Complete Integration & Mock/Simulator Inventory

| # | Subsystem / Integration | Files Inspected | Current Classification | Findings & Remaining Mocks / Process-Local Risks |
| :---: | :--- | :--- | :---: | :--- |
| 1 | **Standalone PostgreSQL 16 Database** | `src/db/client.ts`, `src/db/migrate.ts`, `src/db/migrations/001`–`015` | **REAL AND VERIFIED** | Verified standalone PG 16.15 with `lendenclub_migrator` & `lendenclub_app` (`NOSUPERUSER`). Phase 13.1 must exercise real application service layer (`LedgerService`, `MarketplaceService`, `UnderwritingEngine`, `LoanServicingService`, `StagingAuthService`) + live multi-instance HTTP APIs against PG16. |
| 2 | **Legacy SQLite Demo Store** | `src/lib/db.ts`, `src/app/api/{borrower/apply,escrow/*,kyc/verify,marketplace/fund,pin,simulate/monthly-cycle,state}` | **SIMULATED** | Legacy Phase 1–2 `better-sqlite3` prototype store still backs `/api/state` and legacy demo widgets. Must never be represented as authoritative staging financial data; UI must clearly distinguish sandbox/demo balances from real bank accounts. |
| 3 | **Redis Distributed Coordination** | `src/lib/infra/redis.ts`, `src/lib/auth/session.ts`, `src/lib/security/rate-limiter.ts` | **SIMULATED (In-Process Mock)** | **BLOCKER FOR MULTI-INSTANCE:** `RedisService` falls back silently to `ioredis-mock`; `SessionManager` uses an in-process `Map` for revoked sessions; `SecurityRateLimiter` uses an in-process `Map`. Must be replaced with real Redis-backed shared revocation, distributed rate limiting, distributed locks, and safe PostgreSQL fallback on Redis outage. |
| 4 | **Staging Credential + TOTP MFA Auth** | `src/lib/auth/staging-auth-service.ts`, `totp.ts`, `csrf.ts`, `/api/v1/auth/*` | **REAL AND VERIFIED** | Real PostgreSQL scrypt + TOTP MFA + CSRF + session rotation. Needs distributed Redis/PostgreSQL revocation enforcement across **multiple independent Next.js instances**. |
| 5 | **External OIDC Identity Provider** | `src/lib/auth/oidc-adapter.ts` | **REAL BUT NOT CONFIGURED** | Currently only builds PKCE authorization URL. Needs full Discovery + JWKS cryptographic signature verification (`RS256`/`ES256`), `iss`/`aud`/`nonce`/`state`/`exp` checks, refresh-token rotation, and RP-initiated logout URL — while staying explicitly `NOT_CONFIGURED` until real IdP credentials are supplied. |
| 6 | **HTTPS / Reverse Proxy Ingress** | `src/middleware.ts`, `docker-compose.staging.yml` | **NOT VERIFIED (No TLS Ingress Yet)** | Phase 13 verified over loopback HTTP with `SESSION_COOKIE_SECURE=false`. Phase 13.1 must deploy a real TLS 1.3 HTTPS reverse proxy with `SESSION_COOKIE_SECURE=true`, HSTS, request-size limits, trusted proxy IP forwarding, and verify end-to-end over `https://`. |
| 7 | **Apache Fineract GL Sync** | `src/lib/fineract/client.ts`, `src/lib/fineract/sync.ts` | **SIMULATED** | `FineractClient` has real HTTP methods, but `FineractSyncService.syncOutboxEvent` fabricates `simulatedResourceId = 10000 + outboxId` and `compareTrialBalance` hardcodes `fineractBal = internalBal`! Must add real client/loan/repayment endpoints, live vs simulated mode distinction, and real `reconciliation_exceptions` persistence on any GL mismatch while marking live Fineract `NOT_CONFIGURED`. |
| 8 | **Trustee Bank Dual Escrow (ICICI)** | `src/lib/escrow/sandbox-provider.ts`, `reconciliation.ts` | **SIMULATED** | Preserves RBI Paragraph 37 dual-escrow architecture & fail-closed `FinancialExecutionGate`. Missing prerequisites for live integration: RBI CoR (§12), ₹2 Cr NOF (§13), executed Trustee Agreement, bank corporate API credentials/IP whitelisting. |
| 9 | **Repayment Mandates & Webhooks (eNACH/UPI)** | `src/lib/repayment/sandbox-provider.ts`, `webhook.ts` | **SIMULATED** | HMAC webhook verification & idempotency implemented; live NPCI/sponsor bank rails `NOT_CONFIGURED` and blocked by execution gate. |
| 10 | **Digital Agreements & eSign (NeSL/Aadhaar)** | `src/lib/esign/sandbox-provider.ts`, `agreement.ts` | **SIMULATED** | Missing ASP/ESP eSign production license & signing certificates; blocked by execution gate. |
| 11 | **KYC, Bank Penny-Drop, CKYCR, CICRA Bureaus** | `src/lib/kyc/adapters/*`, `src/lib/compliance/screening.ts` | **SIMULATED** | Format validation & audit logging real; live UIDAI/NSDL/NPCI/CKYCR/4-CICRA APIs `NOT_CONFIGURED` (require NBFC-P2P membership & licenses). |
| 12 | **External Email / SMS / OTP Notifications** | `in_app_notifications` only (`/api/v1/notifications`) | **NOT CONFIGURED** | Currently only creates internal DB rows. Needs real production-ready Email (SMTP/HTTP) & SMS/OTP delivery adapter with retry tracking, delivery audit table, PII/OTP redaction, and explicit `NOT_CONFIGURED` reporting (never pretending DB row = delivered email/SMS). |
| 13 | **Encrypted Backup & Disaster Recovery** | `scripts/staging-backup-restore.sh`, `verify-pg16-backup-restore.ts` | **REAL (Unencrypted Local Logical Dump)** | Needs AES-256-GCM encryption at rest, `0600` file permissions, backup corruption tamper test, interrupted-backup recovery test, restore failure handling, and **measured RTO & RPO** on standalone PG16. |
| 14 | **UI Deployment Awareness** | `src/components/admin/IntegrationsMonitor.tsx`, `src/app/api/ready/route.ts` | **PARTIAL** | Must truthfully expose provider connection states (`REAL_VERIFIED` / `NOT_CONFIGURED` / `SIMULATED` / `DEGRADED`) without misleading mock-success banners. |

---

## 3. Identified Deployment Blockers

1. **No Docker Engine on Host:** Blocks live `docker compose up` verification on this machine (manifests will be production-hardened; container startup marked `NOT_TESTED`).
2. **No External IdP / Fineract / Bank / SMTP / SMS Credentials:** Blocks live third-party provider verification (adapters completed & unit-tested; live third-party calls marked `NOT_CONFIGURED`).
3. **Legal & Regulatory Prerequisites (Permanent Release Gates):** RBI Certificate of Registration (Para 12), ₹2 Crore Minimum Net Owned Fund audited by Statutory Auditor (Para 13), Bank-Promoted Trustee Escrow Agreements (Para 37), CICRA Bureau Memberships (Para 39), and Independent CERT-In VAPT remain mandatory prerequisites before any live customer funds movement.
4. **In-Process Auth/Rate-Limit State (Resolvable in Phase 13.1):** Resolving via real Redis 7 TCP daemon + shared PostgreSQL revocation + two real Next.js processes behind a real TLS 1.3 HTTPS reverse proxy.
