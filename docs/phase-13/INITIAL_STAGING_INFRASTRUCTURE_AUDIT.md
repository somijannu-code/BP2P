# PHASE 13 — INITIAL STAGING INFRASTRUCTURE AUDIT

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Parent Phase:** Phase 12.1.1 — Authentication Integrity, Defect Traceability & Regulatory Wording Corrections  
**Base Branch & Commit:** `phase-12.1.1/authentication-traceability-regulatory-corrections` @ `4deaeede3b4dfec4cedcffbc2b2714622f14128b`  
**Phase 13 Branch:** `phase-13/production-grade-staging-infrastructure`  
**Starting Working Tree:** Clean (`git status --short` empty)  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Target Environment:** Isolated, non-production staging  
**Audit Date:** 18 November 2026

---

## 1. Host & Existing Infrastructure Inventory

### 1.1 Host Environment
- **OS / Architecture:** macOS (`darwin`, `arm64`)
- **Node.js / npm:** `v22.23.4` / `10.9.9`
- **Container / Local DB Binaries Pre-Installed:**
  - `docker` / `docker-compose` / `podman` / `colima`: Not installed on host (`DOCKER_RUNNING=no`)
  - System `psql` / `postgres` / `pg_dump` / `pg_restore` / `brew`: Not pre-installed on host
- **Standalone PostgreSQL 16 Execution Path Selected:**
  - Provide reproducible container orchestration (`docker-compose.staging.yml`, `.env.staging.example`, `infrastructure/docker/postgres/init-staging.sql`) for Docker-enabled staging hosts.
  - Install `embedded-postgres@16.15.0-beta.19` (`@embedded-postgres/darwin-arm64`) as a dev/staging helper package, which ships **genuine native compiled PostgreSQL 16.15 multi-process server and CLI binaries** (`postgres`, `initdb`, `pg_ctl`, `psql`, `pg_dump`, `pg_restore`) so this host runs a real standalone TCP PostgreSQL 16.15 server (NOT PGlite WASM) with persistent volume, separate least-privilege roles (`lendenclub_migrator` vs `lendenclub_app`), real `pg.Pool` independent TCP connections, and authentic `pg_dump` / `pg_restore` verification.

### 1.2 Existing Infrastructure & Security Files Audited
| Component | File(s) | Current State & Gaps Identified |
| :--- | :--- | :--- |
| **Session Manager** | `src/lib/auth/session.ts` | Signs HS256 JWTs with `crypto.timingSafeEqual`, but contains a hardcoded fallback `SESSION_SECRET`, lacks server-side revocation store, lacks session rotation, lacks CSRF token binding, and lacks `Secure` cookie flag enforcement for staging/HTTPS. |
| **RBAC Guard** | `src/lib/auth/rbac.ts` | Derives principal solely from verified token (client headers ignored). Needs integration with session revocation checking so logged-out/revoked tokens fail closed immediately even before JWT `exp`. |
| **Persona Switching** | `src/app/api/role/switch/route.ts`, `src/app/api/state/route.ts` | **CRITICAL GAP:** `/api/role/switch` allows unauthenticated self-escalation to `ADMIN`, `COMPLIANCE`, `GRO`, `OPERATIONS` with no environment gate; `/api/state` auto-issues session cookies to unauthenticated requests. Both must be disabled in staging/production unless explicitly enabled via a dev-only flag (`ENABLE_DEV_PERSONA_SWITCH=true` strictly when `NODE_ENV=development` and `STAGING_AUTH_MODE !== 'staging'`). |
| **Protected API Routes** | `src/app/api/v1/**` (34 v1 routes) | 27 routes enforce `RBACGuard`; **7 protected v1 routes** had `0` auth references (`admin/integrations`, `admin/marketplace`, `admin/marketplace/[id]`, `admin/tasks`, `admin/tasks/[id]`, `underwriting/evaluate/[id]`, `servicing/loans`). All 7 must be hardened with server-derived session auth and RBAC. |
| **Database Client** | `src/db/client.ts` | Uses `pg.Pool` when `DATABASE_URL` is set, but silently falls back to PGlite WASM if PostgreSQL fails. In staging (`DATABASE_REQUIRE_STANDALONE=true` or `APP_ENV=staging`), fallback must be disabled (fail closed). Also needs dedicated connection pool limits and transaction client checkout (`withTransaction`) for standalone PG16. |
| **Migrations** | `src/db/migrate.ts`, `src/db/migrations/001`–`014` | 14 immutable SQL migrations with SHA-256 checksum verification inside transactions. Preserved untouched. Forward-only `015_staging_auth_and_sessions.sql` will add staging auth user, session revocation, recovery token, and auth audit tables. |
| **Health / Readiness** | `src/app/api/health/route.ts`, `src/app/api/ready/route.ts` | `/api/ready` currently passes `forceEmbedded=true` to `getClient(true)` (checking PGlite instead of configured PostgreSQL!) and does not verify `schema_migrations` completeness, auth provider availability, or separate `liveness` / `readiness` / `financialReadiness`. |
| **Security Headers & CSRF** | `next.config.js`, no `src/middleware.ts` | No Next.js middleware enforcing `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Content-Security-Policy`, correlation IDs (`X-Request-Id`), or CSRF protection on cookie-authenticated state-changing requests. |
| **Env Validation & Logging** | `src/lib/security/env-validator.ts`, `src/lib/infra/structured-logger.ts`, `src/lib/security/rate-limiter.ts` | Strong baseline exists (PII/secret log sanitizer, sliding-window rate limiter, env validator). Needs staging profile (`APP_ENV=staging`), `SESSION_SECRET` / `CSRF_SECRET` strength checks, and login abuse rate limiting. |
| **Financial & Regulatory Gates** | `src/lib/safety/execution-gate.ts`, `regulatory-gate.ts`, `rbi-governance.ts`, `nof-governance.ts` | Fail-closed dual gates for RBI CoR (Para 12) and ₹2 Cr NOF (Para 13) blocking live escrow, disbursement, collections, eSign, and Fineract posting. Must remain strictly intact and locked in staging. |
| **Backup & Restore** | `scripts/verify-backup-restore.ts` | Previously simulated table export/reseed in PGlite. Must be replaced/complemented by authentic `pg_dump` / `pg_restore` against standalone PostgreSQL 16 with post-restore row-count and double-entry ledger balance verification. |

---

## 2. Smallest Reliable Implementation Plan (Phase 13)

1. **Workstream A (Real Staging Authentication):**
   - Implement a **Staging Credential + TOTP MFA + OIDC Provider Adapter** (`src/lib/auth/staging-auth-service.ts`, `src/lib/auth/oidc-adapter.ts`, `src/lib/auth/csrf.ts`), backed by forward-only migration `015_staging_auth_and_sessions.sql`:
     - Password hashing via Node native `crypto.scrypt` with unique per-user 16-byte random salts and `crypto.timingSafeEqual`.
     - Built-in RFC 6238 TOTP MFA support (SHA-1 6-digit 30-second window) for privileged/enrolled accounts.
     - Single-use hashed account recovery tokens.
     - Server-side session table (`auth_sessions`) supporting session rotation, immediate logout invalidation, and administrative revocation (checked synchronously via an in-memory revocation cache synchronized with PostgreSQL).
     - Double-submit + Origin/Fetch-Site CSRF protection on cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
     - Clean OIDC provider adapter interface (`OidcAuthProvider`) ready for external IdP wiring (marked `NOT_TESTED` for live external IdP in isolated staging).
   - Expose `/api/v1/auth/{register,login,logout,session,revoke,rotate,mfa/verify,recovery,admin/assign-role}` routes with `SecurityRateLimiter` brute-force lockout protection.
   - Lock down `/api/role/switch` and `/api/state` so persona switching is **disabled (`403 Forbidden`)** in staging and production builds unless `NODE_ENV === 'development' && ENABLE_DEV_PERSONA_SWITCH === 'true' && APP_ENV !== 'staging' && APP_ENV !== 'production'`.
   - Harden all 7 previously unprotected `v1` routes with `RBACGuard`.
2. **Workstream B (Standalone PostgreSQL 16):**
   - Add `docker-compose.staging.yml`, `.env.staging.example`, `infrastructure/docker/postgres/init-staging.sql`, and `scripts/staging-postgres-manager.ts` (manages native standalone PostgreSQL 16.15 daemon with persistent volume, `lendenclub_migrator` role, and least-privilege `lendenclub_app` role).
   - Upgrade `src/db/client.ts` with `withTransaction`, configurable pool sizing, and fail-closed standalone mode (`DATABASE_REQUIRE_STANDALONE=true`).
   - Run fresh `001`–`015` migration verification AND upgrade test (`001`–`013` → seed rows → `014` → `015`) against standalone PostgreSQL 16.15.
3. **Workstream C (Independent-Connection Concurrency & Financial Integrity):**
   - Execute all 10 required concurrency and failure scenarios using independent `pg.Client` / `pg.Pool` TCP connections against standalone PostgreSQL 16.15 (`tests/phase-13/postgres16-concurrency.test.ts`).
4. **Workstream D (Staging Deployment Security):**
   - Add `src/middleware.ts` (security headers, correlation ID `X-Request-Id`, CSRF protection for cookie-authenticated mutations, HTTPS header check).
   - Enhance `EnvironmentSecurityValidator` for `development` / `test` / `staging` / `production` profiles.
   - Author `docs/phase-13/ENVIRONMENT_CONFIGURATION.md`.
5. **Workstream E (Backups & Operational Recovery):**
   - Create `scripts/staging-backup-restore.sh` / `scripts/verify-pg16-backup-restore.ts` using real `pg_dump` and `pg_restore` against standalone PostgreSQL 16.15, verifying table counts and double-entry ledger balance (`SUM(debit) == SUM(credit)`).
   - Author `docs/phase-13/STAGING_BACKUP_AND_RESTORE_RUNBOOK.md`.
6. **Workstream F (Health Checks & Observability):**
   - Upgrade `/api/health` (liveness) and `/api/ready` (readiness: real DB connectivity, migration completeness, auth provider status, and separate `financialReadiness` confirming live money stays blocked; zero secret/PII leakage).
7. **Workstream G (Complete Staging End-to-End Regression):**
   - Run all 17 end-to-end staging workflows (`tests/phase-13/staging-e2e-regression.test.ts`) against standalone PostgreSQL 16.15 + real staging authentication while verifying all live financial gates stay locked.
   - Re-run full existing master test suite (PGlite baseline reported separately), `npm run lint`, `npm run build`, and `npx tsc --noEmit`.
