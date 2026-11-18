# PHASE 13.2 — EXTERNAL STAGING DEPLOYMENT & REAL PROVIDER CONNECTIVITY COMPLETION REPORT

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Parent Phase:** Phase 13.1 — Real Deployment, Live Infrastructure & Production Integration  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Regulatory Baseline:** RBI Master Direction – NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Report Timestamp:** `2026-11-18T11:55:00+05:30`  
**Pre-Implementation Audit:** `docs/phase-13.2/INITIAL_EXTERNAL_STAGING_AUDIT.md`

> **Strict Truthfulness Statement:** Every test, deployment step, and integration below is classified strictly as `PASS`, `FAIL`, `NOT_TESTED`, `NOT_CONFIGURED`, or `SIMULATED`. No external cloud deployment, Docker Compose run, CA-issued domain TLS check, or live external provider call was fabricated; where external host access or provider credentials were absent on the execution host, the exact blocker is documented and the corresponding integration remains safely disabled or `NOT_CONFIGURED`.

---

## 1. Git Branch
`phase-13.2/external-staging-deployment-and-provider-connectivity`

## 2. Parent Commit SHA
`e82fcdc6e65d778b4650e2096847e3e44c1a79da` (`phase-13.1/real-deployment-live-infrastructure`)

## 3. Final Commit SHA
Recorded in Git upon committing this phase (`git rev-parse HEAD` on `phase-13.2/external-staging-deployment-and-provider-connectivity`, reported in the final delivery summary immediately after commit).

## 4. Exact Git Status Output (Pre-Commit Audit Snapshot)
```text
 M .env.staging.example
 M docker-compose.staging.yml
 M infrastructure/docker/nginx/staging.conf
 M infrastructure/docker/postgres/postgresql.conf
 M scripts/run-phase-13.1-live-multi-instance-https.ts
 M scripts/verify-pg16-backup-restore.ts
 M src/app/api/ready/route.ts
 M src/app/api/v1/admin/integrations/route.ts
 M src/components/admin/IntegrationAdminConsole.tsx
 M src/lib/auth/oidc-adapter.ts
 M src/lib/auth/staging-auth-service.ts
 M src/lib/fineract/client.ts
 M src/lib/fineract/sync.ts
 M src/lib/notifications/provider.ts
 M src/middleware.ts
 M tests/database/schema.test.ts
 M tests/phase-13.1/encrypted-dr-and-adapters.test.ts
 M tests/phase-13/postgres16-migrations-and-concurrency.test.ts
?? docs/phase-13.2/INITIAL_EXTERNAL_STAGING_AUDIT.md
?? docs/phase-13.2/PHASE_13.2_COMPLETION_REPORT.md
?? scripts/deploy-staging.sh
?? scripts/verify-external-staging.ts
?? scripts/verify-fineract-live.ts
?? src/app/api/v1/auth/oidc/callback/route.ts
?? src/app/api/v1/auth/oidc/login/route.ts
?? src/app/api/v1/auth/oidc/logout/route.ts
?? src/app/api/v1/notifications/webhook/route.ts
?? src/db/migrations/017_external_providers_and_telemetry.sql
?? src/lib/infra/cloud-backup.ts
?? src/lib/infra/provider-status.ts
?? tests/phase-13.2/external-provider-flows.test.ts
```
*(Zero `.env.staging`, zero TLS private keys, zero backup dumps, zero `.staging-pg16-data*` directories tracked or staged.)*

---

## 5. Hosting Provider and Staging Environment
- **Status:** **`NOT_CONFIGURED`** / **`NOT_TESTED`**
- **Verified Host Audit (`2026-11-18T11:37:02+05:30`):** Execution host is local macOS arm64 without Docker Engine, Podman, Terraform, kubectl, cloud CLIs (`aws`, `gcloud`, `az`, `doctl`, `flyctl`, `railway`, `vercel`, `render`), or `~/.ssh/config` remote staging access.
- **Prepared Reproducible Deployment Configuration (Ready for Immediate External Staging Cutover):**
  - `docker-compose.staging.yml` — Internal-only PG16 (`postgres:16.15-alpine`, WAL archive volume) + Redis 7 (`redis:7.2-alpine`, AOF + password), 2 non-root Next.js replicas (`p2p-app-1`, `p2p-app-2`), Nginx TLS 1.2/1.3 ingress (`https-ingress`), Certbot ACME renewal profile (`--profile certbot`), optional Fineract profile (`--profile fineract`), JSON log rotation (`10m` x 5), resource limits, healthchecks, restart policies, fail-closed financial gates.
  - `infrastructure/docker/nginx/staging.conf` — ACME HTTP-01 webroot (`/.well-known/acme-challenge/`), TLS 1.2/1.3 cipher hardening, HSTS, `1m` body limit, `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto` / `X-Forwarded-Host` / `X-Forwarded-Port` headers, `proxy_next_upstream` failover.
  - `infrastructure/docker/postgres/postgresql.conf` — `wal_level = replica`, `archive_mode = on`, WAL archive command to `/var/lib/postgresql/wal_archive`.
  - `.env.staging.example` — Complete Phase 13.2 variable specification (zero real secrets).
  - `scripts/deploy-staging.sh` — Pre-flight validation (blocks placeholders, enforces `ENABLE_DEV_PERSONA_SWITCH=false`, `SESSION_COOKIE_SECURE=true`, and locked financial gates), Docker Compose startup, and migration runner.

## 6. External Staging Domain
- **Status:** **`NOT_CONFIGURED`** / **`NOT_TESTED`**
- **Evidence (`2026-11-18T11:52:45+05:30`):**
  - Command: `npx tsx scripts/verify-external-staging.ts`
  - Output: `[NOT_CONFIGURED] STAGING_BASE_URL is not set. External staging HTTPS verification skipped.`
- **Cutover Command (Once External Host & CA Certificate Are Provisioned):**
  `STAGING_BASE_URL=https://<your-staging-domain> npx tsx scripts/verify-external-staging.ts`

## 7. Actual Docker Deployment Output
- **Status:** **`NOT_TESTED`** (Docker Engine unavailable on execution host)
- **Observed Command Execution (`2026-11-18T11:52:46+05:30`):**
  - Command: `./scripts/deploy-staging.sh`
  - Output:
    ```text
    === LenDenClub External Staging Deployment Pre-Flight ===
    [BLOCKED: NOT_CONFIGURED] Docker Engine is not installed on this host.
    deploy-staging.sh exited cleanly with code 2
    ```

## 8. Container Health Evidence
- **Docker Container Healthchecks:** **`NOT_TESTED`** (Docker unavailable on host).
- **Local Multi-Instance Process Healthchecks (Real Next.js + Real PG16 + Real Redis):** **`PASS`** (`2026-11-18T11:53:57+05:30`)
  - Command: `npx tsx scripts/run-phase-13.1-live-multi-instance-https.ts`
  - Evidence: Both independent Next.js production servers (`staging-app-1` on `3101` and `staging-app-2` on `3102`) passed `/api/health`, `/api/ready`, instance termination failover (`LIVE-10`), and full cluster recovery (`12/12 PASS`).

## 9. External HTTPS and TLS Evidence
- **External Domain + CA-Issued Certificate + Auto-Renewal:** **`NOT_TESTED`** / **`NOT_CONFIGURED`** (no external staging hostname or CA certificate available on host).
- **Local Reverse-Proxy TLSv1.3 + Middleware Security Posture:** **`PASS`** (Local self-signed OpenSSL cert — explicitly NOT counted as external CA-issued HTTPS)
  - Executed: `npx tsx scripts/run-phase-13.1-live-multi-instance-https.ts` (`2026-11-18T11:53:57+05:30`)
  - Verified: `TLSv1.3` negotiation, HSTS, CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-Request-Id`, `HttpOnly + Secure + SameSite=Lax` cookies, strict CORS origin rejection (`403`), CSRF double-submit (`403`), 1 MiB body limit (`413`), trusted client IP propagation (`x-client-ip`), and persona-switch lockdown (`403`).

## 10. PostgreSQL Connection and Migration Evidence
- **External Staging Host PostgreSQL:** **`NOT_TESTED`** (no external host).
- **Local Standalone PostgreSQL 16.15 (Native TCP Daemon):** **`PASS`** (`2026-11-18T11:54:07+05:30` – `11:54:43+05:30`)
  - Forward-only **Migration 017** (`src/db/migrations/017_external_providers_and_telemetry.sql`) added encrypted PKCE verifier storage on `oidc_auth_transactions`, idempotency + callback telemetry on `notification_delivery_logs`, and `provider_health_telemetry`. Migrations `001`–`016` checksums preserved untouched.
  - Commands & Results:
    - `npx tsx scripts/run-phase-13-standalone-pg16-verification.ts` -> **25 passed, 0 failed** (fresh `001`–`017`, idempotent re-run, least-privilege `lendenclub_app` `42501` DDL block, upgrade path `001`–`013` -> `014`–`017` preserving existing rows & checksum tamper detection, 10 independent-connection concurrency scenarios, backup/restore, 17-step E2E).
    - `LIVE-12` (`run-phase-13.1-live-multi-instance-https.ts`) -> Stopping PG16 triggers fail-closed `503 NOT_READY` (zero silent PGlite fallback, zero secret leakage); restarting PG16 recovers cleanly.

## 11. Redis Multi-Instance Tests
- **External Staging Host Redis:** **`NOT_TESTED`** (no external host).
- **Local Standalone Redis TCP Server (`Redis v8.10.2` across 2 Next.js Instances):** **`PASS`** (`2026-11-18T11:53:57+05:30`)
  - Command: `npx tsx scripts/run-phase-13.1-live-multi-instance-https.ts`
  - Verified:
    - `LIVE-4`: Session issued by `staging-app-1` authorizes requests on `staging-app-2`.
    - `LIVE-7`: Logout/revocation on `staging-app-1` immediately invalidates session on `staging-app-2` via shared Redis.
    - `LIVE-8`: Distributed login failure rate-limiting triggers `429` across instances (3 fails on App-1 + 2 fails on App-2 -> `429` on App-2).
    - `LIVE-11`: Stopping Redis reports `DEGRADED` honestly on `/api/ready`, keeps cross-instance revocation enforced via PostgreSQL 16 fallback, and recovers to `UP` upon Redis restart.

## 12. OIDC Live Login Evidence
- **External OIDC Identity Provider (Live IdP):** **`NOT_CONFIGURED`** (no `OIDC_ISSUER_URL` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` credentials available).
- **Implemented HTTP Route Flow (`GET /api/v1/auth/oidc/login`, `GET /api/v1/auth/oidc/callback`, `POST /api/v1/auth/oidc/logout`):**
  - Unconfigured fail-closed check: **`PASS`** (`503 NOT_CONFIGURED` returned cleanly when env vars unset).
  - Full PKCE S256 + Discovery + RS256 JWKS signature + `iss`/`aud`/`nonce`/`exp` + single-use state replay rejection (`400`) + secure account linking + privileged MFA `amr` enforcement (`403` without MFA) verified against a local loopback HTTP OIDC server in `tests/phase-13.2/external-provider-flows.test.ts` (`P13.2-OIDC-1`, `2026-11-18T11:54:43+05:30`): classified **`SIMULATED`** (loopback IdP fixture; NOT live external IdP evidence).

## 13. Fineract Live Integration Evidence
- **External Non-Production Apache Fineract Server:** **`NOT_CONFIGURED`** (`FINERACT_API_URL` unset).
  - Command: `npx tsx scripts/verify-fineract-live.ts` (`2026-11-18T11:52:45+05:30`)
  - Output: `[NOT_CONFIGURED] FINERACT_API_URL is not configured. Live Apache Fineract verification skipped.`
- **10-Step REST Wire Protocol & Live Reconciliation Verification (`P13.2-FIN-1`):** **`SIMULATED`** (loopback Fineract HTTP fixture + real PostgreSQL 16 ledger, `2026-11-18T11:54:43+05:30`).
  - Verified all 10 operations (`verifyAuthentication`, `Fineract-Platform-TenantId`, `createClient`, `createLoanProduct`, `getLoanProducts`, `createLoanAccount`, `postLoanRepayment`, `getLoanTransactions`, `postJournalEntry`, `getJournalEntries`, `getTrialBalance`, and live `compareTrialBalance`).
  - **Real Defect Caught & Fixed:** Live PG16 testing caught a schema mismatch in `FineractSyncService.compareTrialBalance()` (`escrow_reconciliation_batches` column names) that was previously swallowed; fixed in `src/lib/fineract/sync.ts` and verified `DISCREPANCY_FLAGGED` row persists cleanly in PG16 on a ₹1,000 variance.

## 14. Email and SMS Delivery Evidence
- **External Email / SMS / OTP Providers (Live Delivery):** **`NOT_CONFIGURED`** (`EMAIL_PROVIDER_*` and `SMS_PROVIDER_*` unset).
- **Wire Safeguards & Signed Callback Webhook (`POST /api/v1/notifications/webhook`, `P13.2-NTF-1`):** **`SIMULATED`** (loopback gateway + real PG16 `notification_delivery_logs`, `2026-11-18T11:54:43+05:30`).
  - Verified: Exponential backoff retry (503 -> success on attempt 2), idempotency-key deduplication (2nd call returns `deduplicated: true` without invoking gateway), per-recipient OTP rate limiting (6th OTP returns `RATE_LIMITED`), masked recipients (`st***@example.in`, `******1234`), zero raw OTPs in PostgreSQL logs, and HMAC-SHA256 delivery callback webhook rejecting forged signatures (`401`) and stale timestamps (`401`) while persisting valid callbacks (`callback_status='DELIVERED'`).
  - **Real Defect Caught & Fixed:** Caught signature mismatch when calling `RedisService.checkDistributedRateLimit` vs `RedisService.checkRateLimit`; fixed in `src/lib/notifications/provider.ts`.

## 15. Backup and Restore Evidence
- **External Cloud Object Storage (S3/R2/GCS) Live Upload/Restore:** **`NOT_CONFIGURED`** (`BACKUP_S3_*` unset).
- **Local Encrypted Cloud-Client Protocol Verification (`P13.2-S3-1`, Loopback S3 SigV4):** **`SIMULATED`** (loopback S3 server, `2026-11-18T11:54:43+05:30`).
  - Verified AES-256-GCM encryption with `0600` permissions, AWS Signature V4 (`AWS4-HMAC-SHA256`) `PUT`/`GET`, `x-amz-server-side-encryption: AES256`, SHA-256 verification on download, decryption parity, and failure alert webhook dispatch.
- **Local Standalone PG16 Encrypted Backup/Restore & Fault Injection (`P13.1-DR-1`):** **`PASS`** (Local synthetic dataset — NOT production RTO/RPO guarantee; `2026-11-18T11:53:51+05:30`, `npx tsx tests/phase-13.1/encrypted-dr-and-adapters.test.ts` -> **6/6 PASS**, 13/13 tables matched, GL balanced, 1-bit tamper rejected, interrupted `.tmp` isolated).

## 16. End-to-End Test Results

| Verification Suite | Command | Classification | Passed | Failed | Timestamp |
| :--- | :--- | :---: | :---: | :---: | :--- |
| External Staging HTTPS & Domain Check | `npx tsx scripts/verify-external-staging.ts` | **`NOT_CONFIGURED`** | — | — | `2026-11-18T11:52:45+05:30` |
| Live Apache Fineract Verification | `npx tsx scripts/verify-fineract-live.ts` | **`NOT_CONFIGURED`** | — | — | `2026-11-18T11:52:45+05:30` |
| Docker Staging Pre-Flight Deployment | `./scripts/deploy-staging.sh` | **`NOT_TESTED`** | — | — | `2026-11-18T11:52:46+05:30` |
| Phase 13.2 Provider Status, OIDC, Fineract, Notifications & S3 DR | `npx tsx tests/phase-13.2/external-provider-flows.test.ts` | **`PASS`** (PG16/Status) + **`SIMULATED`** (Loopback HTTP Providers) | **5** | **0** | `2026-11-18T11:54:43+05:30` |
| Phase 13.1 Live Multi-Instance HTTPS + PG16 + Real Redis | `npx tsx scripts/run-phase-13.1-live-multi-instance-https.ts` | **`PASS`** (Local Real Infra) | **12** | **0** | `2026-11-18T11:53:57+05:30` |
| Phase 13.1 Encrypted DR & PG16 Services | `npx tsx tests/phase-13.1/encrypted-dr-and-adapters.test.ts` | **`PASS`** (Local PG16/DR) | **6** | **0** | `2026-11-18T11:53:51+05:30` |
| Standalone PG16 Migrations (`001`–`017`), 10 Concurrency & 17-Step E2E | `npx tsx scripts/run-phase-13-standalone-pg16-verification.ts` | **`PASS`** (Local Real PG16) | **25** | **0** | `2026-11-18T11:54:10+05:30` |
| Master Regression Suite (37 Suites) | `npx tsx tests/run-all-tests.ts` | **`PASS`** (`SIMULATED` PGlite) | **1,189** | **0** | `2026-11-18T11:54:20+05:30` |
| ESLint & Next.js Production Build | `npm run lint && npm run build` | **`PASS`** | 0 errors | 0 | `2026-11-18T11:53:33+05:30` |
| TypeScript Check (`src/`, `scripts/`, `infrastructure/`, `tests/phase-13*`) | `npx tsc --noEmit` | **`PASS`** (0 errors in touched/Phase-13 scopes; 16 pre-existing in 3 untouched Phase 10/11 test files) | 0 new errors | 0 | `2026-11-18T11:54:44+05:30` |

## 17. Security Test Results

| Security Control | Classification | Evidence |
| :--- | :---: | :--- |
| Strict 6-State Provider Telemetry & Credential Sanitization | **`PASS`** | `P13.2-STATUS-1` (`ProviderStatusService`, `sanitizeProviderError`) |
| Admin Integrations Route Verified Revocation (`extractAuthVerified`) | **`PASS`** | `src/app/api/v1/admin/integrations/route.ts` |
| Strict CORS Rejection (`403`) on Disallowed Cross-Origin API Requests | **`PASS`** | `src/middleware.ts`, `LIVE-6` |
| OIDC PKCE S256 + Single-Use State Replay Rejection (`400`) + Admin MFA `amr` Gate (`403`) | **`PASS`** *(Loopback `SIMULATED` IdP)* | `P13.2-OIDC-1` |
| Notification Callback Webhook HMAC-SHA256 & ±5m Replay Defense (`401`) | **`PASS`** | `P13.2-NTF-1` |
| Per-Recipient OTP Rate Limiting & Zero Raw OTP / PII Persistence | **`PASS`** | `P13.2-NTF-1` |
| Cross-Instance Session Revocation & Distributed `429` Rate Limiting | **`PASS`** | `LIVE-7`, `LIVE-8`, `LIVE-11` |
| Cross-Tenant Isolation (`403`), CSRF (`403`), 1 MiB Limit (`413`), Persona-Switch Lockdown (`403`) | **`PASS`** | `LIVE-5`, `LIVE-6`, `Auth 8`–`11` |
| Fail-Closed Financial & Regulatory Release Gates Preserved | **`PASS`** | `LIVE-2`, `P13.2-STATUS-1` |
| External Penetration Testing / CERT-In VAPT | **`NOT_TESTED`** | Independent assessor required |

## 18. Provider Configuration Matrix (Section 11 Exact Status Enum)

Implemented via `src/lib/infra/provider-status.ts`, `/api/v1/admin/integrations`, and `src/components/admin/IntegrationAdminConsole.tsx` (all misleading green success badges removed from simulated pillars):

| Provider | Environment | Observed Status | Live Gate Locked? | Notes |
| :--- | :---: | :---: | :---: | :--- |
| PostgreSQL 16 (Standalone) | `staging` | `CONNECTED_AND_VERIFIED` *(local PG16)* / `NOT_TESTED` *(remote host)* | No | `provider_health_telemetry` records `lastVerifiedAt` |
| Redis (Session Revocation & Rate Limit) | `staging` | `CONNECTED_AND_VERIFIED` *(local Redis)* / `NOT_CONFIGURED` *(when unset)* | No | Honest `DEGRADED` on disconnect |
| External OIDC Identity Provider | `staging` | `NOT_CONFIGURED` | No | Routes wired (`/api/v1/auth/oidc/{login,callback,logout}`); `503` when unset |
| Apache Fineract Core Banking GL | `sandbox` | `NOT_CONFIGURED` | Yes | 10-step REST client + live GL discrepancy persistence ready |
| External Email Gateway | `staging` | `NOT_CONFIGURED` | No | Dedupe, retry, masking, & HMAC callback ready |
| External SMS / OTP Gateway | `staging` | `NOT_CONFIGURED` | No | Per-recipient OTP rate limit & masking ready |
| Encrypted Cloud Backup Storage (S3/R2/GCS) | `staging` | `NOT_CONFIGURED` | No | AES-256-GCM + AWS SigV4 + failure alert ready |
| ICICI Trusteeship Services (Dual Escrow) | `sandbox` | `SIMULATED` | **Yes (Locked)** | Amber badge; requires RBI CoR + trustee agreement |
| NPCI eNACH / UPI Autopay | `sandbox` | `SIMULATED` | **Yes (Locked)** | Amber badge; live debit blocked |
| NeSL / Aadhaar OTP eSign | `sandbox` | `SIMULATED` | **Yes (Locked)** | Amber badge; live signing blocked |
| PAN / DigiLocker / CKYCR / 4 CICRA Bureaus | `sandbox` | `SIMULATED` | **Yes (Locked)** | Amber badge; statutory memberships pending |

## 19. Remaining Blockers Before External Staging Cutover & Live Launch
1. **External Cloud Hosting & Docker Host Access:** Provision a Linux staging VM/cluster with Docker Engine + Docker Compose v2, populate `.env.staging` from Secrets Manager, provision a real staging domain DNS record + Let's Encrypt CA certificate (`--profile certbot`), run `./scripts/deploy-staging.sh`, and run `STAGING_BASE_URL=https://<domain> npx tsx scripts/verify-external-staging.ts`.
2. **External Non-Production Provider Credentials:** Attach real staging credentials for OIDC IdP (`OIDC_*`), Apache Fineract (`FINERACT_*` -> run `npx tsx scripts/verify-fineract-live.ts`), Email/SMS/OTP gateways + webhook secret (`EMAIL_PROVIDER_*`, `SMS_PROVIDER_*`, `NOTIFICATION_WEBHOOK_SECRET`), and S3/R2/GCS cloud backup bucket (`BACKUP_S3_*`, `BACKUP_ENCRYPTION_KEY`) and execute a full backup/restore drill against the deployed staging database.
3. **Statutory & Banking Prerequisites (Fail-Closed Live Financial Gates):** RBI Certificate of Registration (Para 12), ₹2 Crore Minimum NOF Auditor Verification (Para 13), Bank-Promoted Trustee Escrow 1 & 2 Agreements (Para 37), CICRA Bureau Memberships (Para 39), and Independent CERT-In VAPT / IS Audit.

## 20. Exact List of Simulated and Unconfigured Integrations
- **External Cloud Hosting & Docker Compose Execution:** `NOT_TESTED` / `NOT_CONFIGURED`
- **External Staging Domain, DNS, CA-Issued TLS & Auto-Renewal:** `NOT_TESTED` / `NOT_CONFIGURED`
- **External OIDC Identity Provider (Live IdP):** `NOT_CONFIGURED` *(HTTP PKCE/JWKS flow tested against `SIMULATED` loopback IdP)*
- **External Apache Fineract Server:** `NOT_CONFIGURED` *(10-step REST flow & live variance persistence tested against `SIMULATED` loopback Fineract)*
- **External Email / SMS / OTP Gateways:** `NOT_CONFIGURED` *(retry/dedupe/rate-limit/HMAC callback tested against `SIMULATED` loopback gateway)*
- **External Cloud Backup Object Storage (S3/R2/GCS):** `NOT_CONFIGURED` *(AES-256-GCM + AWS SigV4 tested against `SIMULATED` loopback S3)*
- **ICICI Bank Trustee Dual Escrow (Escrow 1 & Escrow 2):** `SIMULATED` *(fail-closed)*
- **NPCI eNACH / UPI Payment Rails & Collections:** `SIMULATED` *(fail-closed)*
- **NeSL / Aadhaar OTP Digital eSign:** `SIMULATED` *(fail-closed)*
- **PAN / DigiLocker / Penny-Drop / CKYCR / 4 CICRA Credit Bureaus:** `SIMULATED` *(fail-closed)*
- **External Penetration Testing / CERT-In VAPT:** `NOT_TESTED`
