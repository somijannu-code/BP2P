# Bankscart P2P Lending Platform — Master Project Overview

**Prepared:** 2026-12-05 (IST) during the onboarding discovery pass
**Repository inspected:** `/Users/apple/Downloads/lendenclub-p2p-platform`
**Branch / HEAD:** `phase-56.4/environment-enablement` @ `8b98c9a` (in sync with `origin`, 0 ahead / 0 behind)
**Remote:** `https://github.com/somijannu-code/BP2P.git`
**Evidence basis:** source code, migrations, git history, and checks executed during this pass. Reports were treated as secondary evidence.

---

## 1. Purpose

Bankscart is building an Indian NBFC-P2P lending platform under the RBI Master Directions for NBFC-P2P platforms. The platform connects individual borrowers and individual lenders and does the following:

- onboards and KYC-verifies both sides (PAN, bank, CKYC; Aadhaar is adapter-only)
- underwrites borrowers against a provisional board policy and the statutory caps
- turns approved loan requests into marketplace listings through maker-checker controls
- lets lenders discover listings and commit manually, one listing at a time (**Model A**)
- forms loans, generates agreements, and services repayments, delinquency, settlement and reconciliation

The platform must never:

- hold customer funds in a wallet
- lend from its own book
- guarantee returns
- auto-invest or pool lender funds

These rules are recorded in `AGENTS.md`, and the newer code paths enforce them.

## 2. Technology stack (verified from `package.json` and source)

| Layer | Technology |
|---|---|
| Runtime | Node.js 22.x locally; CI workflow targets Node 20 |
| Framework | Next.js 16.5.0 (App Router; built with `next build --webpack`), React 18.3 |
| Language | TypeScript 5.6 (`moduleResolution: bundler`) |
| Styling | Tailwind CSS 3.4 |
| Database (authoritative) | PostgreSQL through `pg` (`src/db/client.ts`). Local tests use PGlite or embedded-postgres; the cloud database is Neon PostgreSQL 18.7 |
| Database (legacy prototype) | SQLite through `better-sqlite3` (`src/lib/db.ts`, file `lendenclub_p2p.db`, tracked in git) |
| Cache / coordination | Redis through `ioredis` (Upstash in cloud; `ioredis-mock` / `redis-memory-server` in tests) |
| Validation | zod 4 |
| Core banking target | Apache Fineract 1.10+ (client present, simulation mode) |
| Infrastructure as code | Terraform (OCI provider) in `infrastructure/oci-prod/`. No state is committed |
| CI | GitHub Actions `.github/workflows/ci.yml`. **The file is invalid YAML (see blockers)** |

## 3. Architecture

### 3.1 Application layers

```
Browser (Next.js pages: /borrower, /lender, /admin, /agreements)
   │
   ▼
src/middleware.ts  — CORS allow-list, 1 MiB body cap, cookie double-submit CSRF,
                     correlation IDs, security headers/CSP, HSTS (staging/prod)
   │
   ▼
src/app/api/**/route.ts  (158 route handlers)
   ├─ /api/v1/*      — current, versioned API (auth, onboarding, KYC, underwriting,
   │                    loan-requests, marketplace, lender commitments, loan-formation,
   │                    agreements, servicing, admin, operations, privacy)
   └─ /api/* (non-v1) — legacy SQLite prototype routes (escrow, fund, apply, pin,
                         state, simulate) + Model A "prohibited" stubs (fmpp, pools)
   │
   ▼
src/lib/<domain>/*  — service layer (static-class services)
   │  auth · admin-rbac · onboarding · kyc (adapters + sandbox providers) · underwriting
   │  loan-request · marketplace · lender-commitment · loan-formation · agreements
   │  servicing · repayment · escrow · esign · fineract · financial (money/ledger/subledger)
   │  compliance (eligibility policy engine, maker-checker, screening, grievance,
   │  CA certification, evidence registry) · safety (execution/regulatory/RBI/NOF gates)
   │  security (crypto, vault, rate-limiter, redactor, retention, privacy) · infra
   ▼
src/db/client.ts (PostgresConnectionManager) → PostgreSQL (39 forward-only migrations)
src/lib/infra/redis.ts → Redis (sessions, rate limiting, idempotency, coordination)
```

### 3.2 Security model (verified in code)

- **Authentication:** cookie-based staging authentication in `lib/auth/staging-auth-service.ts` with TOTP MFA in `lib/auth/totp.ts`. An OIDC adapter exists and routes exist under `/api/v1/auth/oidc/*`.
- **Sessions:** `lib/auth/session.ts`, with revocation at `/api/v1/auth/revoke`.
- **Authorization:**
  - `RBACGuard` in `lib/auth/rbac.ts` covers participant roles.
  - `AdminRbacService.authorize(req, PERMISSION)` in `lib/admin/admin-rbac.ts` covers staff roles.
- **CSRF:** enforced in middleware, but only when a session cookie is present and no Bearer token is sent.
- **Money:** BIGINT paise in the PostgreSQL ledger. The legacy SQLite layer uses floating-point `REAL` amounts.
- **Financial safety gates:**
  - `FINANCIAL_ENVIRONMENT` must be `sandbox`.
  - 11 `LIVE_*_ENABLED` flags must be false.
  - `RegulatoryExecutionGate`, the RBI registration gate and the NOF gate fail closed.

### 3.3 Operating model

The platform runs **Model A, manual individual lender selection**:

- Lenders browse `/api/v1/marketplace/listings` and preview each commitment.
- Each commitment is an explicit `POST /api/v1/lender/commitments`, followed by `confirm` or `withdraw`.
- `/api/fmpp/invest`, `/api/v1/marketplace/auto-invest`, `/api/v1/marketplace/pools` and `/api/v1/lender/investments/commit` all return HTTP 403 stubs.

## 4. Core modules and main workflows

| Workflow | Main API surface | Main tables |
|---|---|---|
| Registration and MFA | `/api/v1/onboarding/register`, `/auth/login`, `/auth/session` | `auth_users`, `auth_sessions`, `auth_audit_events` |
| Consent (DPDP) | `/api/v1/onboarding/consents`, `/verification/consent` | `consent_purposes`, `customer_consent_records` |
| KYC (PAN / bank / CKYC) | `/api/v1/onboarding/verification/{pan,bank,ckyc,review,retry}` | `verification_cases`, `verification_review_events` |
| Borrower onboarding | `/api/v1/onboarding/borrower` | `customer_onboarding_applications`, `onboarding_progress` |
| Underwriting | `/api/v1/underwriting/{profile,applications,assess,review,evaluate/[id]}` | `borrower_financial_profiles`, `underwriting_*` |
| Loan request | `/api/v1/loan-requests/**` (draft → submit → maker → checker) | `borrower_loan_requests`, `loan_request_lifecycle_events` |
| Listing | `/api/v1/marketplace/listings/**`, `/admin/marketplace/listings/**` | `marketplace_listings`, `listing_state_history` |
| Lender onboarding | `/api/v1/onboarding/lender` | `customer_onboarding_applications`, `lender_profiles` |
| Manual commitment | `/api/v1/lender/commitments/**` | `lender_commitments`, `lender_commitment_lifecycle_events` |
| Loan formation | `/api/v1/operations/loan-formation/**` | `loan_formation_readiness_*` |
| Agreements | `/api/v1/agreements/**` | `p2p_loan_agreement*` |
| Servicing | `/api/v1/servicing/**` | `p2p_repayment_*`, `p2p_servicing_*`, `p2p_reconciliation_*` |
| Admin and compliance | `/api/v1/admin/**` | `admin_operational_notes`, `compliance_task_register`, `platform_system_config` |

## 5. Current implementation state (as verified on 2026-12-05)

- **Latest phase:** 56.7, committed today as `4a7522d` (fix) and `8b98c9a` (reports). It supersedes the 56.6 state described in the onboarding brief.
- **Verified in this pass:**
  - TypeScript: PASS (exit 0).
  - ESLint: PASS (0 errors, 13 warnings).
  - Production `npm audit`: 0 vulnerabilities.
  - Full `npm audit`: 9 dev-only findings (0 critical, 4 high, 5 moderate).
- **Phase 56.6 admin KYC 500 error:** fixed in code (lateral joins on `verification_review_events`; column names match migration 020). The fix has not been re-run over HTTP in this pass.
- **GitHub Actions:** the root cause is **invalid YAML in `ci.yml`**, not GitHub billing (this pass's finding contradicts the 56.7 report).
- **Manual lender commitment:** unreachable through the application. Nothing creates a `compliance_cases` row, and nothing writes `identity_records`, so lender onboarding cannot reach `KYC_VERIFIED` and the lender age rule cannot pass.
- **Legacy SQLite prototype routes:** still live and called by `P2PContext.tsx`. Several have no authentication, and they model a customer wallet with floating-point money. This conflicts with `AGENTS.md` rules 3 and 11.
- **Regulatory evidence:** all 21 categories are `PENDING_INSPECTION`. No evidence documents exist in the repository.
- **Production readiness:** **NO-GO**.
