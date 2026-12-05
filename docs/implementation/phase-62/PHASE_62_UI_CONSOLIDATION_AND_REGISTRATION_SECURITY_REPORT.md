# Phase 62 — UI Consolidation, Prototype Retirement and Registration Security

**Date:** 2026-12-05 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`

## 1. Critical finding — account takeover through public registration (FIXED)

`POST /api/v1/auth/register` accepted `participantId` from the request body, `auth_users.participant_id` had no
uniqueness constraint, and the new account was created **email-verified**. Reproduced in-process with synthetic data:
a stranger registered against a victim borrower's participant id and signed in as that borrower (HTTP 200).

| Layer | Fix |
|---|---|
| Route | `participantId` is never read from a public request |
| Service | `registerCustomer` refuses to bind to a participant that already has a login (`PARTICIPANT_ALREADY_LINKED`, audited) |
| Database | Migration **041** `uq_auth_users_participant` (one login per customer record), with a preflight that stops and changes nothing if duplicates already exist |
| Defaults | New accounts are **email-unverified** by default (the UI sign-up path already did this) |

**Exposure note:** the UI sign-up uses `/api/v1/onboarding/register` (not affected). The vulnerable route was reachable
on any running deployment of this code. Any reachable staging/server deployment should be treated as exposed until
redeployed; on Neon, the migration-041 preflight reports whether any customer record already has two logins.

## 2. Fabricated customer data removed (FIXED)

| Where | Before | After |
|---|---|---|
| Registration (borrower) | invented credit profile: ₹65,000/month income, bureau 750, FOIR 28% | no profile; created only by verified underwriting |
| Registration (lender) | ₹1,00,000 escrow balance out of nothing | ₹0 |
| Registration (participant) | `ACTIVE` before any KYC | `PENDING_VERIFICATION` (onboarding sets `ACTIVE` after KYC — Phase 58) |
| Borrower/Lender portal auto-provisioning | `ACTIVE`, invented profile, `kycStatus = 'VERIFIED'` | `PENDING_VERIFICATION`, no profile, `PENDING` |
| KYC badge (dashboards, profile, admin lists) | `VERIFIED` whenever `participants.status = 'ACTIVE'` | from the KYC record only (`customer_onboarding_applications`): VERIFIED / IN_REVIEW / REJECTED / PENDING |

Gating was not affected: eligibility, commitments and loan formation already require the KYC record (proved Phases 58–60).

## 3. Prototype retired

- Root layout no longer wraps every page in `P2PProvider` (it called the decommissioned `/api/state` → 410 on every page load).
- Removed: `src/context/P2PContext.tsx`, `src/lib/db.ts` (SQLite prototype), `KycModal`, `LockScreen`, `Navbar`, `StatementModal`, `borrower/BorrowerDashboard`, `lender/FmppView`, `lender/LenderDashboard`, `lender/MarketplaceView` (git history keeps them).
- `better-sqlite3` native dependency removed (lockfile: 3 packages removed, nothing else changed). `lendenclub_p2p.db` left untouched.
- `/api/role/switch` (dev persona switch that could mint any role, incl. ADMIN) permanently retired: always 403 + audit.
- Home page (`/`): public experience only; prototype header controls removed ("Lock session (Default PIN 1234)", wallet balance, Statement, KYC badge); real **Sign in** added; notification bell hidden for anonymous visitors.
- Sign-up flow no longer calls the dead prototype role switch.

## 4. Portal fixes

| Fix | Detail |
|---|---|
| Borrower portal had **no sign-out** | Sign out in header and mobile menu via the real logout API (`src/lib/client/csrf-headers.ts`) |
| Borrower settings showed "preferences saved successfully" without saving anything | Controls disabled with an honest note; statutory notices are always sent |
| Eligibility self-check said "High Approval Likelihood" | Relabelled indicative; states it is not a credit decision and that each lender decides individually (Model A) |

Portal page audit: every borrower/lender page calls `/api/v1` APIs directly or through real-API components; no mock data found.

## 5. Verification

| Check | Result |
|---|---|
| Phase 62 suite (17 assertions incl. takeover, DB constraint, no fabricated data, KYC badge, persona switch, prototype absence) | PASS |
| Full regression (104 suites, contiguous shards) | **2,674 passed, 0 failed** |
| `tsc --noEmit`; ESLint on changed files | PASS (one pre-existing warning in `CustomerOnboardingFlow.tsx`) |
| `next build --webpack` | PASS — 85/85 pages (run from a scratch copy: the mounted folder hits a file-handle limit; `.env.local` excluded) |
| Phase 13 staging E2E (`tests/phase-13/staging-e2e-regression.test.ts`) | NOT_TESTED — needs standalone PostgreSQL 16; not in the runner |
| Migration 041 on Neon | **NOT_APPLIED** — owner action |
| Browser walkthrough of portals | NOT_TESTED |

Tests updated for intended changes: migration count 40→41 (schema, Phase 26 AUDIT-07, Phase 56 DR), Phase 57 legacy-importer check (0 routes import `@/lib/db`), Phase 57.3 home-page check, Phase 16/19 static checks tolerate removed prototype files.

## 6. Owner actions

1. `npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=041` — encrypted backup first; preflight stops if any customer already has two logins (if so: **do not resolve automatically**; review as a possible takeover).
2. Redeploy or stop any reachable environment running the previous code.
3. `npx tsx scripts/ops/sandbox-uat-phase60.ts` and `sandbox-uat-phase61.ts`.
4. `git push -u origin phase-57/integrity-closure`.

## 7. Carried forward

| # | Item | Phase |
|---|---|---|
| F62-1 | Notification preference storage + API (currently not available) | 64 |
| F62-2 | Orphaned real-API components previously reachable only from the old home page (e.g. `ManualMarketplaceView`, `OperationsConsole`, `LoanFormationReadinessQueue`): wire into portal pages or remove | 63 |
| F62-3 | Five duplicated client CSRF helpers → `src/lib/client/csrf-headers.ts` | 63 |
| F62-4 | `/api/v1/auth/register` duplicates `/api/v1/onboarding/register`; consolidate to one public registration path | 63 |
