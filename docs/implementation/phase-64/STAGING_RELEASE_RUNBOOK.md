# Staging Release Runbook — Release Candidate `phase-57/integrity-closure` (Phases 57–64)

**Scope:** staging only, sandbox only (`FINANCIAL_ENVIRONMENT=sandbox`, all 11 `LIVE_*_ENABLED=false`).
**Not in scope:** production, live providers, real money, Terraform, DNS, paid resources, CRM (`crm-server`, `subnet-crm-server`).
**Who runs it:** the owner (or an operator the owner names). Every step below is owner-run; nothing is deployed by the engineering agent.

## 0. Go / No-Go gates (all must be true)

| # | Gate | How to confirm |
|---|---|---|
| G1 | GitHub Actions green on the release commit | Actions tab: lint, type-check, test, backup-restore, build, prod audit |
| G2 | Staging database backed up and at migration **055** | §2 output + evidence file |
| G3 | Preflight GO on the server's env file | §3 (`staging-release-preflight.ts`) |
| G4 | Smoke tests pass | §5 |
| G5 | Sandbox UAT 59/60/61 pass against staging data | §6 |
| G6 | Rollback path verified available | §7 (`rollback` op present; previous SHA recorded) |

Any NO → stop, do not promote.

## 1. Freeze the candidate
1. `git push -u origin phase-57/integrity-closure` (first push of Phases 57–64).
2. Wait for GitHub Actions to complete. Record the 40-char commit SHA.

## 2. Database (backup first, forward-only)
```
npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=041,042,043,044,045,046,047,048,049,050,051,052,053,054,055
```
- Takes an **encrypted** logical backup first; refuses unless the only pending migrations are exactly 041 to 055.
- **041 preflight**: if it reports that a customer record has more than one login, STOP. Do not resolve automatically — review those accounts (possible use of the Phase 62 takeover defect) and escalate.
- 051 adds a staff display-name column; 052 records the listing on each borrower-disclosure log entry — both additive.
- 050 adds notification preferences and an append-only consent-change log — additive.
- 049 adds borrower collections and lender payouts, and widens two CHECK constraints (escrow transfer type, reconciliation item reference) — additive.
- 048 adds reconciliation tables (statement imports, runs, items) — additive.
- 047 adds database-enforced journal balance (checked at commit) and journal immutability, the `environment` column and account 2003. **Before applying, confirm no code path on the target writes journal lines outside a transaction** (Phase 65G fixed the two known ones).
- 046 adds disbursement cancellation fields and makes cancelled/failed disbursements immutable (additive).
- 042–045 are additive (new `scheduled_job_runs`, `provider_call_log`, disbursement and lender pay-in tables; 044 also adds the `DISBURSED` agreement status).
- 045 also **masks any full bank account numbers already stored** in `escrow_transfer_requests` (sandbox data) and then forbids unmasked values. This rewrite is one-way; the backup taken first preserves the old rows.
- Evidence: `docs/implementation/migrations/neon-migration-041-to-052-evidence.json`.

## 3. Configuration preflight (on the staging host)
```
npx tsx scripts/ops/staging-release-preflight.ts --env-file /etc/bankscart/bankscart.env --db
```
Must print `GO`. Prints check names and reasons only — never values. Typical fixes: `SESSION_COOKIE_SECURE=true`, https base URL, `sslmode=require` on a remote database, remove any `REPLACE_WITH_…` placeholder.

## 4. Deploy (existing scoped helper)
```
sudo /usr/local/sbin/bankscart-runcommand-deploy deploy <SHA> <archive.tgz>
```
- Records the previous SHA and a pre-deploy backup under `/var/backups/bankscart-predeploy`.
- Install the delinquency timer (once):
  ```
  sudo cp infrastructure/systemd/bankscart-daily-delinquency.{service,timer} /etc/systemd/system/
  sudo systemctl daemon-reload && sudo systemctl enable --now bankscart-daily-delinquency.timer
  systemctl list-timers bankscart-daily-delinquency.timer
  ```
  Runs 00:15 IST daily; `Persistent=true` catches up after downtime. Manual run / catch-up: `npx tsx scripts/jobs/daily-delinquency.ts [--date=YYYY-MM-DD]`. Run history: table `scheduled_job_runs`.
- **Lender pay-in T+1 sweep** (Phase 65D) — same install steps with `bankscart-lender-payin-sweep.{service,timer}`. Runs 17:30 IST daily: expires unpaid funding calls and refunds (sandbox: simulated) any lender funds not disbursed within T+1; pays out borrower repayments held in the Borrowers' Escrow to lenders and reports any Borrowers' Escrow T+1 breach. Manual run: `npx tsx scripts/jobs/lender-payin-sweep.ts [--date=YYYY-MM-DD]`. A run with a failed refund is recorded FAILED and must be reconciled the same day.

## 5. Smoke tests
1. `npx tsx scripts/verify-live-staging-http.ts` against the staging URL (uses `/api/v1/onboarding/register` with explicit consent).
2. Browser (Chrome, DevTools console open):
   - `/` loads; **no Content-Security-Policy violations** in the console.
   - Sign up as a synthetic borrower → email verification notice; sign out works.
   - Sign in as borrower, lender, operations maker, operations checker, admin → each lands in its own portal; sign out from each.
   - Borrower and lender onboarding pages: camera prompt appears only there.
3. Security headers: `curl -sI https://<staging>/login` shows `content-security-policy` with `'nonce-…' 'strict-dynamic'`, HSTS, `x-frame-options: DENY`.
4. Retired endpoints: `POST /api/v1/auth/register` → 410; `POST /api/role/switch` → 403.

## 6. Sandbox UAT on staging data
```
npx tsx scripts/ops/sandbox-uat-phase59.ts
npx tsx scripts/ops/sandbox-uat-phase60.ts
npx tsx scripts/ops/sandbox-uat-phase61.ts   # now includes maker→checker disbursement before servicing
```
All three must report PASS. They create clearly tagged synthetic records (`…@uat.bankscart.test`) and disable them afterwards (audit tables are immutable; nothing is deleted).

## 7. Rollback
| Situation | Action |
|---|---|
| App regression after deploy | `sudo /usr/local/sbin/bankscart-runcommand-deploy rollback` (restores the previous SHA) |
| Migrations | Forward-only. 041 (unique index) and 042 (new table) are compatible with the previous code — **no schema rollback needed** |
| Data corruption (not expected) | Restore the encrypted pre-migration backup into an **isolated** database first, verify, then decide with the owner |
| Pay-in sweep misbehaves | `sudo systemctl disable --now bankscart-lender-payin-sweep.timer`; **then refund by hand the same day** — disabling it does not stop the T+1 clock |
| Delinquency job misbehaves | `sudo systemctl disable --now bankscart-daily-delinquency.timer`; DPD can be recomputed for any past date later (idempotent) |

## 8. Behaviour changes to expect on staging
See `RELEASE_NOTES_PHASES_57_64.md`. Notably: all sessions must be server-tracked — normal sign-ins are unaffected, but sessions created by sign-up before this release were not tracked and stop working (those users sign in again); `/api/v1/auth/register` retired; persona switch retired; borrower alert-preference saving shown as not available yet.

## 9. After the release
Record G1–G6 evidence in `docs/implementation/phase-64/`, then the owner decides whether staging is accepted. Production remains **NO-GO** (regulatory prerequisites: 21 evidence categories `PENDING_INSPECTION`).
