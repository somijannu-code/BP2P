# Project Handover Summary

Updated 23 Dec 2026 · HEAD `628d531` on `phase-57/integrity-closure` (13 commits ahead of `origin`, unpushed) · repo `somijannu-code/BP2P`.

## What this is
Bankscart, an RBI NBFC-P2P lending platform, complete end to end **in sandbox**: onboarding with KYC, underwriting, listings, manual lender selection (Model A), loan formation, agreements with KFS, funding, disbursement, repayments, payouts, delinquency, write-off, cooling-off exit, closure and NOC, plus customer statements, PDFs, notifications, help centre, public performance page and Hindi. Not live: no RBI registration, trustee, escrow bank, CIC or live KYC contracts — **NO-GO** for production. See `CURRENT_BLOCKERS_AND_NEXT_STEPS.md`.

## Rules you must keep
- **Model A only**: no auto-invest, pools, FMPP, auto-allocation, reinvest, assured returns or liquidity wording.
- **Sandbox only**: `FINANCIAL_ENVIRONMENT=sandbox`; 11 `LIVE_*_ENABLED=false`; never deploy, never touch production, OCI paid resources, Terraform apply/destroy, DNS, or `crm-server` / `subnet-crm-server`.
- Never print or commit secrets or `.env.local`; never invent regulatory evidence, approvals, scores or contacts.
- Git: never `reset --hard`, `clean -fd`, force push, or stage blindly; keep `lendenclub_p2p.db`, `PHASE_*` reports and zip archives. Another session has 9 uncommitted files (`AGENTS.md`, `lendenclub_p2p.db`, `next-env.d.ts`, `src/app/globals.css`, `src/app/login/page.tsx`, `src/app/page.tsx`, `src/components/layout/{AppShell,Footer,Header}.tsx`, `src/components/public/PublicLandingView.tsx`) — don't touch or stage them.
- Maker ≠ checker everywhere with the reviewer's own note; draft policies stay labelled and unlevied.

## Running things
- Dev server: `npm run dev` (owner's Mac, reads `.env.local`). Build: `npx next build --webpack`.
- Tests: `npx tsx tests/run-all-tests.ts` (sets `NODE_ENV=test`). Large suite — run shards: `TEST_SHARD=k/8` for k=1..8; focus with `TEST_FILTER="Phase 78"`. Latest (Phase 95): 4,440 assertions, 0 failed. Real-Postgres suites are manual (`docs/testing/MANUAL_SUITES.md`).
- Static: `npx tsc --noEmit -p .`, `npx eslint src tests --quiet`, `npm audit` (0).
- CI: `.github/workflows/ci.yml` — tsc, ESLint, prod audit, 8 test shards, migration/backup proof, build.
- Route security doc: `npx tsx scripts/security/route-auth-matrix.ts` (Phase 77 test fails if the doc is stale).

## Database and migrations
- 74 migrations on disk (`001–074`); Neon sandbox verified at `073/073`; **`074` (`mfa_recovery_codes` + 21 FK indexes) pending owner apply** via `npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=074`.
- Apply only via `npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=NNN[,MMM]` on the owner's Mac (needs PG 18 tools): environment gates, encrypted backup with decrypt round-trip, exact pending-set check, checksum-validated transactional apply, post-verify, evidence JSON in `docs/implementation/migrations/`. Since `2fa7c7f` it re-checks the pending set after the backup (a 21 Dec run applied 062–064 because 064 appeared during the backup; see that folder's README). Don't create migration files while the owner runs it.
- Migration-count assertions live in `tests/database/schema.test.ts`, `tests/phase-26/repayment-schedule-servicing-delinquency.test.ts`, `tests/phase56/production-foundation.test.ts`.

## Operations
- Scheduled jobs (`docs/operations/SCHEDULED_JOBS.md`): DAILY = LISTING_EXPIRY, DAILY_DELINQUENCY, CUSTOMER_REMINDERS, PORTFOLIO_SNAPSHOT; plus UN_SANCTIONS_REFRESH and the lender pay-in sweep. Triggered by `POST /api/v1/internal/cron/run` with `x-cron-secret` (`CRON_SECRET` is set in `.env.local`) or staff "Run now".
- Secrets fail closed outside tests (`lib/security/vault-keys.ts`); vault keys and rekey in `docs/operations/VAULT_KEYS.md`.
- Sandbox test accounts for every role: owner-run `scripts/ops/seed-sandbox-test-accounts.ts`; credentials in the git-ignored `SANDBOX_TEST_ACCOUNTS.local.md` (never copy into docs). Staff sign-in needs TOTP.
- Money in paise (`formatInr` / `formatInrFromPaise`); dates read as the India calendar day (`lib/time/india-date.ts`, `formatIndiaDate`) — never `toISOString().slice(0,10)` on DATE columns.

## Where to look
`MASTER_PROJECT_OVERVIEW.md` (architecture), `IMPLEMENTATION_STATUS_MATRIX.md` (status with evidence), `API_AND_DATABASE_MAP.md`, `SECURITY_AND_REGULATORY_GAP_REGISTER.md`, `PHASE_HISTORY_AND_DECISIONS.md`, `docs/security/ROUTE_AUTH_MATRIX.md`, `docs/architecture/UNUSED_ROUTES.md`.

## Not verified in this refresh
GitHub Actions for `771d497`, `eb26745`, `3f3e2a1` (not pushed); live Neon behaviour of scheduled jobs, cooling-off exit, write-off recovery, KYC file storage and staff menu changes.
