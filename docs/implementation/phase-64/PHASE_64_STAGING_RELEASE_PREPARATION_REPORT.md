# Phase 64 — Staging Release Preparation

**Date:** 2026-12-05 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
**Boundary:** nothing was deployed and no server, database or cloud resource was changed. The release is ready for the owner to run (`STAGING_RELEASE_RUNBOOK.md`).

## 1. Delivered

| Item | Detail | Evidence |
|---|---|---|
| Daily delinquency job | `src/lib/jobs/daily-delinquency-job.ts`, `scripts/jobs/daily-delinquency.ts`; one claimed run per Indian business date across replicas (migration **042** `scheduled_job_runs`, pooler-safe — no session advisory locks); FAILED or stale (>2 h) runs retried; future dates refused; counts-only output | 64J.1–64J.10 |
| systemd timer (config only) | `infrastructure/systemd/bankscart-daily-delinquency.{service,timer}` — 00:15 Asia/Kolkata, `Persistent=true`, hardened unit, env from `/etc/bankscart/bankscart.env` | runbook §4 |
| **Defect fixed:** DPD date | `DelinquencyService` defaulted to the **UTC** date — between 00:00 and 05:30 IST overdue days were one too few. Now defaults to the IST business date (`istBusinessDate`) | 64J.1–64J.2 |
| One public registration path | `/api/v1/auth/register` retired (**410**) — it created accounts without DPDP consent capture; `/api/v1/onboarding/register` is canonical and refuses staff roles with **403** + audit before any other validation | Phase 13/17/17.1/62 suites |
| Strict sessions everywhere | Test-mode leniency removed: in every environment, tests included, a token must map to a live `auth_sessions` row. 17 legacy suites moved to `tests/helpers/tracked-session.ts` (token claims unchanged; session recorded like a real login) | 63.3, 63.3b; full regression |
| Staging release preflight | `src/lib/ops/staging-release-preflight.ts` + `scripts/ops/staging-release-preflight.ts` (owner-run, `--db` optional): APP_ENV, sandbox, 11 LIVE flags, session secret strength, https + secure cookies, CORS, DB TLS and isolation from production, placeholders, migration inventory. Prints reasons only — never values. The unfilled template is correctly NO_GO | 64P.1–64P.11 |
| Migration script | `neon-migrate-with-backup.ts` generalised (`--expect=041,042`; evidence per migration set) | runbook §2 |
| Runbook + release notes | `STAGING_RELEASE_RUNBOOK.md` (gates G1–G6, steps, smoke tests, rollback), `RELEASE_NOTES_PHASES_57_64.md` | — |

## 2. Verification

| Check | Result |
|---|---|
| Full regression (107 suites, contiguous shards, strict sessions) | **2,714 passed, 0 failed** |
| `tsc --noEmit` | PASS |
| `npm run lint` | 0 errors, 96 warnings |
| `next build --webpack` | PASS, 85/85 |
| `npm audit` (prod + dev) | 0 vulnerabilities (Phase 63; unchanged) |
| Browser (owner's dev server, built-in browser): `/login`, `/` | Pages hydrate and render; **no CSP violations** in the console; nonce policy active (21/23 scripts carry the nonce, the rest are added by trusted scripts under `'strict-dynamic'`); only 401s are the expected signed-out session checks |
| Signed-in portal walkthrough in a browser | **NOT_TESTED** — needs sandbox accounts; runbook §5 |
| GitHub Actions | **NOT_TESTED** — branch not pushed |
| Migrations 041/042 on Neon | **NOT_APPLIED** — owner, runbook §2 |
| Phase 60/61 UAT on Neon | **NOT_TESTED** — owner, runbook §6 |

## 3. Still open (carried)

| # | Item | Phase |
|---|---|---|
| F63-2 | 78 `set-state-in-effect` warnings (loading-flag effects) | 65 (UI) |
| F62-1 | Notification preference storage + API | 65 |
| F62-2 | Orphaned real-API components from the old home page | 65 |
| F63-4 | ESLint 10 when `eslint-config-next` supports it | later |
| F61-1 / F61-3 | Schedule anchored to disbursement value date; escrow payout crediting | 65 (live integration, flags off) |
| — | 21 regulatory evidence categories `PENDING_INSPECTION`; production NO-GO | Track 2 / 66 |

## 4. Owner decision required
Staging release per `STAGING_RELEASE_RUNBOOK.md` (push → CI → backup + migrate 041/042 → preflight → deploy → timer → smoke → UAT → accept or roll back). The engineering agent does not deploy.
