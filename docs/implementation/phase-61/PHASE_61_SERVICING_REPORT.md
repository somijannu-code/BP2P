# Phase 61 — Post-Agreement Servicing (Sandbox)

**Date:** 2026-12-05 · **Branch:** `phase-57/integrity-closure` · **Environment:** `FINANCIAL_ENVIRONMENT=sandbox`, all 11 `LIVE_*_ENABLED=false`
**Scope:** repayment schedule, EMI recording, lender repayment attribution, reversal, delinquency (DPD), dashboards — exercised end to end through the real route handlers, continuing from a Phase 60 `PRE_DISBURSEMENT_READY` agreement. All payments are **simulated events** (`SIMULATED_PAYMENT — NO REAL MONEY RECEIVED`); no collection, escrow or payout rail is touched.

## 1. Outcome

| Item | Status | Evidence |
|---|---|---|
| Schedule generated from the accepted agreement (12 EMIs, ₹20,000 @ 14%) | PASS | principal 2,000,000 + interest 154,890 = 2,154,890 paise; every EMI = principal + interest; final closing balance 0 |
| Schedule generation idempotent | PASS | replay → 200, one schedule |
| Schedule visibility | PASS | borrower + participating lender 200; unrelated customer 403 `FORBIDDEN_IDOR`; anonymous 401 |
| EMI 1 recorded → installment `PAID` | PASS | — |
| EMI 1 split to lenders pro-rata, exact in paise | PASS | 2 lenders × 5,000 bps; Σ attributions = EMI (179,574 paise) |
| Payment replay idempotent; payment on a paid EMI refused | PASS | 200 / 400 `INSTALLMENT_ALREADY_PAID` |
| Partial EMI 2 → `PARTIALLY_PAID`; checker reversal restores it, attributions `REVERSED`; double reversal refused | PASS | — |
| Delinquency run 35 days after EMI 2 due → `OVERDUE`, DPD 35, bucket `OVERDUE_31_60_DAYS`; paid EMI stays DPD 0 | PASS | — |
| Borrower and lender dashboards; lender refused on borrower dashboard | PASS | 200 / 403 |
| Revoked session refused by servicing routes | PASS | 401 |
| Same flow on Neon sandbox | **NOT_TESTED** — owner-run script provided | `scripts/ops/sandbox-uat-phase61.ts` |
| Full regression | PASS — 103 suites, **2,659 assertions, 0 failed** | local, 2026-12-05 |
| `tsc --noEmit`, ESLint (changed files) | PASS | local |

## 2. Defects found and fixed (24 servicing routes)

Baseline run before fixes (recorded): borrower/lender schedule generation → **400**, borrower self-recording a payment → **400**, maker payment reversal → **400** (`UNAUTHORIZED_ACTOR_ROLE`, refused only inside the service), borrower delinquency run → **400**.

| # | Defect | Fix |
|---|---|---|
| D61-1 | `RBACGuard.requireRole` admits **any** operations role (`|| auth.isOperations`), so checker-only routes (payment reversal, reconciliation review, evidence verification, chronology resolve) admitted makers at the route. Services re-checked the role, so not exploitable — but a single layer of defence. | New `requireExactRole` (route list is authoritative) used by all servicing routes. `RBACGuard.requireRole` unchanged for other modules (Phase 63 review). |
| D61-2 | 9 routes defaulted the acting user to **id 1** when the session lacked an id (`… : 1`), and role to a default — audit misattribution risk. | `resolveActorUserId` — session identity or 401; role taken from the session only. |
| D61-3 | Authorization refusals returned **400** (and some 500) instead of 401/403. | `authErrorResponse` at the top of every catch: 401 / 403; business errors unchanged. |
| D61-4 | Servicing routes used signature-only `extractAuth` (revoked sessions accepted until expiry). | All 24 now use `extractAuthVerified`. |

New file: `src/lib/auth/route-auth.ts` (+ unit tests in `tests/phase-61/servicing-uat.test.ts`).

## 3. Findings carried forward

| # | Finding | Severity | Phase |
|---|---|---|---|
| F61-1 | Repayment schedule can be generated at `ALL_PARTIES_ACCEPTED`/`PRE_DISBURSEMENT_READY` — before any disbursement exists; first due date is computed from generation, not from disbursement value date | High (pre-live) | 65 (disbursement integration must anchor the schedule to the actual value date) |
| F61-2 | `/servicing/schedules/[id]` is keyed by **agreement** id, not schedule id (misleading contract) | Low | 62 (document / alias) |
| F61-3 | Lender "payout" is an attribution record only; crediting the lender's escrow sub-ledger/bank is behind `LIVE_ESCROW_ENABLED=false` and not yet modelled end to end | Dependency | 65 |
| F61-4 | `RBACGuard.requireRole` operations shortcut still used outside servicing (loan formation, agreements, admin) | Medium | 63 |
| F61-5 | Delinquency DPD was verified with an explicit `asOfDate`; scheduled daily run (job) not yet wired | Medium | 64 |

## 4. Files
- `src/lib/auth/route-auth.ts` (new); 24 route files under `src/app/api/v1/servicing/**` and `src/app/api/v1/admin/servicing/route.ts`
- `scripts/uat/phase61-servicing-flow.ts` (new); `scripts/uat/phase60-agreement-flow.ts` (`onReady` hook); `scripts/uat/uat-kit.ts` (schedule cleanup, exported participant helper)
- `scripts/ops/sandbox-uat-phase61.ts` (new, owner-run)
- `tests/phase-61/servicing-uat.test.ts` (new); `tests/run-all-tests.ts`

## 5. Owner actions
1. `npx tsx scripts/ops/sandbox-uat-phase60.ts` and `npx tsx scripts/ops/sandbox-uat-phase61.ts` (Neon sandbox).
2. `git push -u origin phase-57/integrity-closure` (GitHub Actions has not yet executed on this branch).

## 6. Unchanged boundaries
No production deployment, no live collections/eNACH/escrow/disbursement, no Terraform, no CRM changes; all 21 regulatory categories remain `PENDING_INSPECTION`. Synthetic data only, disabled after each run.
