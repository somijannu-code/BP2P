# Repository Inventory

Updated 22 Dec 2026 (HEAD `3f3e2a1`).

## Top level
- `src/` application · `tests/` suites (`tests/run-all-tests.ts`, 165 registered suites) · `scripts/` ops, uat, security, jobs · `docs/` · `infrastructure/` (docker, monitoring) · `.github/workflows/ci.yml` · `assets/fonts/geist/` (PDF fonts, OFL) · `.env.example` (every referenced setting, placeholders only) · `.env.local` (owner's, git-ignored — never commit) · `lendenclub_p2p.db` (legacy SQLite, keep, don't delete) · historical `PHASE_*` reports and `bankscart-*.zip` archives (keep).

## Source
- Pages: `src/app/{borrower,lender,admin}/**`, `src/app/{help,portfolio-performance,login,reset-password,verify-email,onboarding}` — 69 `page.tsx`.
- API: `src/app/api/v1/{admin,agreements,auth,borrower,compliance,documents,internal,lender,loan-formation,loan-requests,marketplace,me,notifications,onboarding,operations,privacy,public,security,servicing,underwriting,webhooks}` — 218 route files.
- Services: `src/lib/*` (43 domain folders). Key: `auth/rbac.ts`, `admin/admin-rbac.ts`, `admin/page-access.ts`, `security/{document-vault,vault-keys,vault-rekey,request-throttle,crypto}.ts`, `marketplace/service.ts`, `lender-commitment/{service,exposure-service}.ts`, `loan-formation/readiness-service.ts`, `agreements/agreement-service.ts`, `borrower/{kfs,cooling-off,statement}.ts`, `disbursement/disbursement-service.ts`, `collections/*`, `servicing/*`, `notifications/{lifecycle,lifecycle-hooks}.ts`, `jobs/job-runner.ts`, `reporting/{portfolio-performance,staff-analytics}.ts`, `documents/**` (KYC blobs, scanning, PDF), `i18n/*`, `time/india-date.ts`, `ui/format.ts`.
- Database: `src/db/migrations/001…066` (66 files), `src/db/client.ts`, `src/db/migrate.ts`.
- Middleware: `src/middleware.ts`.

## Scripts (owner-run unless noted)
- `scripts/ops/neon-migrate-with-backup.ts` — encrypted backup, then apply exactly the expected pending migrations; writes evidence to `docs/implementation/migrations/`.
- `scripts/ops/vault-rekey.ts` — re-encrypt vault objects onto new keys (sandbox only, dry run by default).
- `scripts/ops/seed-sandbox-test-accounts.ts` — sandbox accounts for every role (details in the git-ignored `SANDBOX_TEST_ACCOUNTS.local.md`).
- `scripts/ops/deepvue-smoke.ts`, `deepvue-workflows-smoke.ts`, `sandbox-uat-phase59/60/61.ts`, backup/DR/SLO helpers.
- `scripts/security/route-auth-matrix.ts` — regenerates `docs/security/ROUTE_AUTH_MATRIX.md` (agent-safe).

## Documentation
- `docs/project-intelligence/` — these handover docs (+ ADR_001, DELIVERY_ROADMAP).
- `docs/security/ROUTE_AUTH_MATRIX.md` · `docs/architecture/UNUSED_ROUTES.md` · `docs/testing/MANUAL_SUITES.md` · `docs/operations/{SCHEDULED_JOBS,VAULT_KEYS}.md` · `docs/implementation/migrations/` (Neon migration evidence + README correction note).
- Historical phase reports in `docs/phase-*`, `docs/reports/`, root `PHASE_*.md`, zip archives.
