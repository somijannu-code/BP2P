# PHASE 13.2 — INITIAL EXTERNAL STAGING & PROVIDER CONNECTIVITY AUDIT

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Parent Phase:** Phase 13.1 — Real Deployment, Live Infrastructure & Production Integration  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Audit Timestamp:** 2026-11-18T11:37:02+05:30  
**Target Environment:** External Staging Infrastructure  

---

## 1. Repository Baseline & Git Integrity

| Item | Verified Value |
| :--- | :--- |
| **Parent Branch** | `phase-13.1/real-deployment-live-infrastructure` |
| **Parent Final Commit SHA** | `e82fcdc6e65d778b4650e2096847e3e44c1a79da` |
| **Active Phase 13.2 Branch** | `phase-13.2/external-staging-deployment-and-provider-connectivity` |
| **Initial Working Tree (`git status --short`)** | Clean (0 modified, 0 untracked files) |
| **Applied Forward-Only Migrations** | `001`–`016` (16 SQL migrations) |

---

## 2. Review of Phase 13.1 Outcomes & Outstanding Blockers

Phase 13.1 (`docs/phase-13.1/PHASE_13.1_COMPLETION_REPORT.md`) verified:
- Real native **PostgreSQL 16.15** (`embedded-postgres`), real native **Redis v8.10.2** (`redis-memory-server`), two independent Next.js production servers (`3101`/`3102`), and a local OpenSSL TLSv1.3 HTTPS reverse proxy (`12/12` live tests passing).
- Standalone PostgreSQL 16 migrations (`001`–`016`), least-privilege RBAC (`42501`), 10 independent-connection concurrency tests, and 17-step E2E (`25/25` passing).
- AES-256-GCM encrypted backup/restore with fault injection (`6/6` passing, synthetic local RTO `114 ms`).
- Master regression suite (`1,189/1,189` passing on PGlite baseline).

**Phase 13.1 Outstanding Blockers Carried into Phase 13.2:**
1. **No Docker / Cloud Hosting Execution:** Docker Engine, Docker Compose, and cloud provider CLIs are not installed on the local execution host; container startup was `NOT_TESTED`.
2. **No External Staging Domain / CA-Issued TLS Certificate:** Only a local self-signed OpenSSL certificate on `127.0.0.1:8443` was tested.
3. **Unconfigured External Providers (`NOT_CONFIGURED`):** External OIDC IdP, Apache Fineract server, External Email/SMS/OTP providers, and External Cloud Backup Storage (S3/R2/GCS) have no credentials or endpoints configured.
4. **Simulated Regulated Providers (`SIMULATED`, Fail-Closed):** ICICI Trustee Escrow, NPCI eNACH/UPI, NeSL eSign, PAN/DigiLocker/Penny-Drop/CKYCR/4 CICRA Credit Bureaus remain locked behind `FinancialExecutionGate` and `RegulatoryExecutionGate`.

---

## 3. Execution Host, Infrastructure Access & Credential Audit

Audited on `2026-11-18T11:37:02+05:30` (checked CLI availability, `~/.ssh/config`, `.env*` files, and env variable key presence without inspecting secret values):

| Resource / Tool | Availability | Classification |
| :--- | :--- | :---: |
| `docker` / `podman` / `kubectl` / `helm` / `terraform` | **MISSING** on host | `NOT_CONFIGURED` |
| Cloud CLIs (`aws`, `gcloud`, `az`, `doctl`, `flyctl`, `railway`, `vercel`, `render`) | **MISSING** on host | `NOT_CONFIGURED` |
| `nginx` / `certbot` / `psql` / `pg_dump` / `redis-cli` | **MISSING** on host | `NOT_CONFIGURED` |
| `ssh` (`/usr/bin/ssh`) & `~/.ssh/config` | `ssh` binary installed; **no `~/.ssh/config`**, no remote staging host credentials | `NOT_CONFIGURED` |
| Staging Domain & DNS Zone Access | **Unavailable** (no `STAGING_DOMAIN` / `STAGING_BASE_URL` or DNS API credentials) | `NOT_CONFIGURED` |
| `.env.staging` / `.env.local` in repo | **Absent** (only `.env.staging.example`, `.env.production.example`, `.env.test.example` templates exist) | `NOT_CONFIGURED` |
| External OIDC Credentials (`OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`) | **Unset** | `NOT_CONFIGURED` |
| Apache Fineract Credentials (`FINERACT_API_URL`, `FINERACT_USER`, `FINERACT_PASSWORD`) | **Unset** | `NOT_CONFIGURED` |
| Email / SMS / OTP Credentials (`EMAIL_PROVIDER_*`, `SMS_PROVIDER_*`) | **Unset** | `NOT_CONFIGURED` |
| Cloud Backup Storage Credentials (`BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`) | **Unset** | `NOT_CONFIGURED` |

**Honest Scope Determination:** Because no external cloud hosting account, Docker host, staging domain, or external provider credentials exist in this execution environment, Phase 13.2 **will NOT claim** live external Docker deployment, live CA-issued external HTTPS, live OIDC login, live Fineract connectivity, live external Email/SMS delivery, or live cloud object-storage backup upload. All externally blocked items will be truthfully classified `NOT_TESTED` / `NOT_CONFIGURED` with exact deployment and cutover runbooks.

---

## 4. Technical Codebase & Infrastructure Gaps Identified for Phase 13.2 Remediation

Inspection of existing Docker, Nginx, PostgreSQL, Redis, Auth/OIDC, Fineract, Notification, Middleware, and Admin Integration code revealed **7 concrete gaps** that must be closed so the platform is genuinely ready for immediate external staging cutover once host + credentials are attached:

1. **Docker Compose, Nginx & ACME/TLS Automation (`docker-compose.staging.yml`, `infrastructure/docker/nginx/staging.conf`, `infrastructure/docker/postgres/postgresql.conf`):**
   - `staging.conf` lacks `/.well-known/acme-challenge/` handling for Let's Encrypt / Certbot auto-renewal, `X-Forwarded-Host` / `X-Forwarded-Port` headers, and explicit TLS cipher hardening.
   - `docker-compose.staging.yml` lacks a `certbot` renewal profile, structured JSON container log rotation (`max-size`/`max-file`), `backup` scheduler profile, WAL archive volume mount, and env passthrough for `CORS_ALLOWED_ORIGINS`, `FINERACT_USER`, `FINERACT_PASSWORD`, `NOTIFICATION_WEBHOOK_SECRET`, and `BACKUP_S3_*`.
   - No reproducible `scripts/deploy-staging.sh` (with pre-flight secret & fail-closed gate validation) or `scripts/verify-external-staging.ts` (live external HTTPS/TLS/CORS/E2E verifier) exists.
2. **Middleware CORS & Client IP Handling (`src/middleware.ts`):**
   - Explicit strict CORS origin enforcement (`CORS_ALLOWED_ORIGINS`, preflight `OPTIONS` handling, rejecting untrusted cross-origin API requests) is missing.
   - Trusted reverse-proxy client IP normalization (`x-real-ip` / `x-forwarded-for` -> `x-client-ip`) is missing.
3. **External OIDC HTTP Route Flow (`src/app/api/v1/auth/oidc/*`, Migration 017):**
   - `OidcProviderAdapter` exists, but **no HTTP route handlers** exist for `/api/v1/auth/oidc/login`, `/api/v1/auth/oidc/callback`, or `/api/v1/auth/oidc/logout`.
   - `oidc_auth_transactions` stored only `code_verifier_hash`, preventing the callback route from retrieving the PKCE `code_verifier` for `/token` exchange; needs AES-256-GCM encrypted storage plus `oidc_identity_links` table for secure account linking (never auto-elevating privilege).
4. **Apache Fineract Live Wire Completeness (`src/lib/fineract/client.ts`, `src/lib/fineract/sync.ts`):**
   - Missing `createLoanProduct` / `getLoanProducts`, `getLoanTransactions`, `getJournalEntries`, and live HTTP trial-balance retrieval inside `compareTrialBalance()` when `FINERACT_API_URL` is configured.
   - `syncOutboxEvent()` unconditionally generated a simulated resource ID instead of dispatching to the real Fineract REST API when configured.
   - Missing `scripts/verify-fineract-live.ts` for executing all 10 Section 6 Fineract checks against a real non-production Fineract server.
5. **External Email / SMS / OTP Production Safeguards (`src/lib/notifications/provider.ts`, `/api/v1/notifications/webhook`):**
   - Missing idempotency-key duplicate prevention (`idempotency_key` unique constraint in DB).
   - Missing per-recipient rate limiting (Redis-backed distributed window with safe fallback).
   - Missing signed delivery-status callback webhook (`POST /api/v1/notifications/webhook` with HMAC-SHA256 + timestamp freshness check) updating `notification_delivery_logs`.
6. **Encrypted Cloud Backup Storage Client & DR Runner (`src/lib/infra/cloud-backup.ts`, `scripts/run-cloud-backup-dr.ts`):**
   - No S3-compatible (AWS S3 / Cloudflare R2 / MinIO / GCS S3-interop) encrypted upload/download/retention-pruning client or failure alert hook exists yet.
7. **Admin Integration Status Contract & UI Honesty (`src/app/api/v1/admin/integrations/route.ts`, `src/components/admin/IntegrationAdminConsole.tsx`):**
   - API route uses non-verified `RBACGuard.extractAuth(req)` instead of `await RBACGuard.extractAuthVerified(req)` (missing Redis/PG revocation enforcement).
   - API emits non-standard status strings (`REAL_AND_VERIFIED`, `REAL_REDIS`, `MOCK_DEV_ONLY`) instead of Phase 13.2 Section 11's exact 6-value enum:
     `CONNECTED_AND_VERIFIED`, `CONNECTED_NOT_VERIFIED`, `NOT_CONFIGURED`, `DEGRADED`, `SIMULATED`, `NOT_TESTED`.
   - Missing persistent `lastVerifiedAt`, `lastFailureAt`, and sanitized `errorSummary` telemetry (`provider_health_telemetry` table).
   - `IntegrationAdminConsole.tsx` does not render the provider connectivity matrix and displays misleading green badges (`NPCI Compliant`, `100% BALANCED`, `Transactional Outbox Consumer`) on simulated pillars.

---

## 5. Planned Phase 13.2 Execution Sequence

1. **Migration 017 (Forward-Only):** Add `oidc_identity_links`, encrypted PKCE verifier support on `oidc_auth_transactions`, `idempotency_key` + `callback_status` on `notification_delivery_logs`, and `provider_health_telemetry`. Preserve Migrations `001`–`016` untouched.
2. **Infrastructure & HTTPS Hardening:** Upgrade `docker-compose.staging.yml`, `infrastructure/docker/nginx/staging.conf`, `infrastructure/docker/postgres/postgresql.conf`, `.env.staging.example`, `src/middleware.ts`, and add `scripts/deploy-staging.sh` + `scripts/verify-external-staging.ts`.
3. **Complete Provider Flows:** Wire OIDC HTTP routes (`/api/v1/auth/oidc/{login,callback,logout}`), complete Fineract 10-step live client & `scripts/verify-fineract-live.ts`, add Notification deduplication/rate-limit/signed webhook (`/api/v1/notifications/webhook`), and build S3-compatible SigV4 encrypted cloud backup & DR runner (`src/lib/infra/cloud-backup.ts`, `scripts/run-cloud-backup-dr.ts`).
4. **Admin Integration Status & UI Honesty:** Implement strict 6-state `ProviderStatusService`, switch `/api/v1/admin/integrations` to `extractAuthVerified`, and upgrade `IntegrationAdminConsole.tsx` to render truthful statuses and eliminate misleading green badges on simulated integrations.
5. **End-to-End Verification & Honest Reporting:** Run real local multi-instance HTTPS + PG16 + Redis + loopback OIDC/Fineract/Notification/S3 wire-protocol verification tests (explicitly distinguishing real local infrastructure vs loopback `SIMULATED` external providers vs `NOT_TESTED`/`NOT_CONFIGURED` remote staging), full regression suite, lint/build/typecheck, and publish `docs/phase-13.2/PHASE_13.2_COMPLETION_REPORT.md`.
