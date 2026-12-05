# Current Blockers and Next Steps

**As of:** 2026-12-05. Blockers are listed in priority order. Nothing below has been implemented. Every item waits for owner authorisation.

---

## B1. GitHub Actions CI has never executed (High, internal defect)

- **Root cause:**
  - `.github/workflows/ci.yml` is invalid YAML.
  - Each step name is written as `- name: Gate 1: TypeScript Static Type Analysis`. An unquoted plain scalar can't contain `": "`.
  - GitHub can't parse the file. It records a run that fails in 0 s with `jobs: []`, and it rejects `workflow_dispatch` with HTTP 422 because it can't read the triggers.
- **Evidence:**
  - PyYAML reports `mapping values are not allowed here` at line 30, col 21.
  - Phase 56.6/56.7 runs `47495255554`, `47495359652` and `47504402899` all show 0 s and 0 jobs.
- **Conflict with reports:** Phase 56.7 attributed this to GitHub billing or account dispatch. Billing wasn't separately checked, but the YAML defect fully explains the symptoms.
- **Impact:** there is no independent CI evidence. Every "PASS" so far is a local run.
- **Resolution:**
  - Quote the six step names.
  - Optionally switch Node 20 → 22 to match local.
  - Make Gate 6 fail on production high/critical findings.
  - Add `tsx` to devDependencies so `npm test` is reproducible.
  - Gate 4 (`scripts/verify-backup-restore.ts`) should be checked for CI suitability before it's relied on.
- **External approval:** none to edit. Pushing to `origin` needs your authorisation.

## B2. Legacy SQLite prototype layer is live (High)

- **Root cause:**
  - The 2026-11-16 prototype (`src/lib/db.ts`, `lendenclub_p2p.db`, `context/P2PContext.tsx`) was never removed when the PostgreSQL v1 API replaced it.
  - Seven mutating routes have no authentication.
  - The layer models a customer wallet with floating-point money and instant "COMPLETED" deposits.
- **Evidence:** route source; the `lib/db.ts` schema; 12 UI files that consume `P2PContext`.
- **Impact:**
  - Contradicts the no-wallet, integer-money and payment-confirmation rules.
  - Exposes a direct-funding path outside the Model A controls in any deployed instance.
  - Misleads auditors and UAT.
- **Dependencies:** `app/page.tsx` and `layout.tsx` render through `P2PContext`, so removal touches the landing UI.
- **Resolution, in two steps:**
  1. Immediately make the 7 legacy mutating routes return 410 Gone, and `/api/state` return a static deprecation response.
  2. Migrate or remove the `P2PContext` consumers and the `lib/db.ts` import.
  - Leave `lendenclub_p2p.db` on disk, untouched.
- **External approval:** none, beyond your go-ahead.

## B3. Manual lender commitment can't be reached through the application (High, functional)

- **Root cause (code gaps, not only missing approvals):**
  1. `lib/onboarding/lender.ts` stops at `KYC_IN_PROGRESS` / `KYC_REVIEW_REQUIRED`. The only transition to `KYC_VERIFIED` is `MakerCheckerEngine.executeCheckerDecision`, and **no code creates a `compliance_cases` row** for it to act on.
  2. Lender eligibility (`RULE-LND-AGE`) reads `date_of_birth` only from `identity_records`, and **no code writes `identity_records`**. That table also requires Aadhaar e-KYC fields as NOT NULL. Lender onboarding accepts `dateOfBirth` but never stores it.
  3. `onboarding_progress` and `customer_onboarding_applications` diverge.
- **Evidence:**
  - Grep: zero `INSERT INTO compliance_cases` and zero `INSERT INTO identity_records` in `src/`.
  - Phase 56.7 gate result: `KYC_REVIEW_REQUIRED` + `RULE-LND-AGE`.
- **Impact:** Model A commitment, confirm, withdraw, funding threshold, loan formation, agreements and servicing can't be exercised end-to-end on real application data.
- **Decisions needed from you:**
  - **D1:** For lender date-of-birth / age, which source is authoritative? Options are a self-declared `customer_profiles.date_of_birth` checked against PAN / CKYC data, or only a verified identity record (which would mean waiting for Aadhaar / CKYC-backed identity).
  - **D2:** Should borrower KYC keep auto-promoting with no human checker?
- **Resolution (after D1):**
  - Persist the lender profile and DOB during onboarding.
  - Create a compliance case automatically on `KYC_REVIEW_REQUIRED`, idempotently with one open case per participant.
  - Point eligibility at the agreed DOB source.
  - Reconcile the two onboarding state tables.
  - Add tests.
  - Then run a synthetic sandbox UAT: commitment → confirm → withdraw.
- **External approval:**
  - D1 / D2 policy decisions.
  - Authorisation to write synthetic data to the Neon sandbox for UAT.
  - The provisional policy remains acceptable only in staging; this does not change.

## B4. Regression suite isn't reproducible as declared (Medium)

- **Root cause:**
  - `npm test` depends on `npx tsx`, which isn't declared.
  - `test:phase3/5` fail with TS5095 under `moduleResolution: bundler`.
- **Resolution:**
  - Add `tsx` as a pinned devDependency.
  - Repoint the legacy scripts or delete them.
  - Note: `package-lock.json` will change.

## B5. Dev-dependency vulnerabilities (Medium, dev-only)

- **Status:** 9 findings (4 high, 5 moderate), all in the ESLint toolchain. Fixing them requires a major upgrade: `eslint-config-next` 14.2.15 → 16.x, and ESLint 8 → 9/10 flat config.
- **Resolution:** a separate, isolated upgrade PR. Expect lint-rule churn.

## B6. Regulatory and production prerequisites (Critical for go-live, external)

- All 21 evidence categories are `PENDING_INSPECTION`, and no documents exist in the repo.
- `BANKSCART_POLICY_2025_V1` is provisional.
- All 11 LIVE flags are off.
- The OCI production infrastructure is not provisioned.
- **Resolution:** owner / legal / compliance deliverables (see the gap register, section C). Engineering can't code around these.
- **Production readiness: NO-GO.**

---

## Recommended next phase: Phase 57, "Integrity closure before feature work"

| Step | Scope | Risk | Files likely to change | Expected tests | Rollback |
|---|---|---|---|---|---|
| 57.1 | Fix CI YAML; add `tsx`; make the audit gate meaningful; Node 22 | Low | `.github/workflows/ci.yml`, `package.json`, `package-lock.json` | Local YAML parse; `npm ci && npm test` locally; first real Actions run | Revert the commit |
| 57.2 | Hard-disable the legacy SQLite mutating routes (410) | Low–Medium | `src/app/api/{escrow/deposit,escrow/withdraw,marketplace/fund,borrower/apply,kyc/verify,simulate/monthly-cycle,pin}/route.ts`, `src/app/api/state/route.ts` | New `tests/phase-57/legacy-route-decommission.test.ts`; UI smoke test of `/`, `/lender`, `/borrower` | Revert; no data touched |
| 57.3 | Remove `P2PContext` dependence from the UI | Medium | `src/context/P2PContext.tsx`, `src/app/{layout,page}.tsx`, `src/components/{Navbar,LockScreen,KycModal,StatementModal}.tsx`, `src/components/layout/Header.tsx`, `src/components/lender/{LenderDashboard,MarketplaceView,FmppView}.tsx`, `src/components/borrower/BorrowerDashboard.tsx`, `src/components/onboarding/CustomerOnboardingFlow.tsx`; later `src/lib/db.ts` | Build (89 pages); browser smoke tests | Revert |
| 57.4 | Lender KYC completion (after D1/D2) | Medium–High (regulated flow) | `src/lib/onboarding/lender.ts`, `src/lib/onboarding/lifecycle.ts`, `src/lib/compliance/maker-checker.ts`, `src/lib/compliance/eligibility/service.ts`, possibly new `src/db/migrations/040_lender_kyc_case_and_profile.sql`, `src/app/api/v1/admin/compliance/cases/route.ts` | New `tests/phase-57/lender-kyc-approval.test.ts` (case creation idempotency, maker≠checker, DOB rule, no bypass in production mode); full regression | Forward-only migration, so write it additively (new constraints and indexes only); revert code |
| 57.5 | Admin KYC regression test + maker fallback fix | Low | `src/app/api/v1/admin/kyc/route.ts`, new test | PGlite query test with an empty and a populated queue | Revert |
| 57.6 | Sandbox end-to-end UAT: commitment / confirm / withdraw | Medium (writes synthetic rows to Neon) | none (test harness only) | Live HTTP UAT with synthetic accounts and cleanup | Synthetic cleanup, as in 56.6/56.7 |
| 58 | Dev toolchain major upgrade (ESLint / eslint-config-next) | Medium | `package.json`, `.eslintrc.json` → flat config | lint + full regression | Revert |

Out of scope until authorised: any production deployment, any `terraform apply`, enabling any LIVE flag, any real provider call, and any change to CRM infrastructure.
