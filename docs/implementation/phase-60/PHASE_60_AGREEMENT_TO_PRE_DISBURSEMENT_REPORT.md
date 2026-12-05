# Phase 60 — Loan Formation → Agreement → Acceptances → Pre-Disbursement (Sandbox)

**Date:** 2026-12-05 · **Branch:** `phase-57/integrity-closure` · **Environment:** `FINANCIAL_ENVIRONMENT=sandbox`, all 11 `LIVE_*_ENABLED=false`
**Scope:** prove the lending lifecycle end to end from verified KYC up to (not including) disbursement, using the real API route handlers.

## 1. Outcome

| Item | Status | Evidence |
|---|---|---|
| Borrower + 2 lenders onboarded via real APIs (PAN identity, Aadhaar consent, live photo, bank verification) → `KYC_VERIFIED` | PASS (in-process) | `tests/phase-60/agreement-uat.test.ts` |
| Listing fully funded by two manual Model A commitments (₹10,000 + ₹10,000 of ₹20,000) | PASS (in-process) | same |
| Loan formation: evaluate → maker recommend → independent checker approve → `FORMATION_READY` | PASS (in-process) | same |
| Agreement: draft → publish → borrower + every lender accept (content-hash bound) → `ALL_PARTIES_ACCEPTED` | PASS (in-process) | same |
| Pre-disbursement readiness → `PRE_DISBURSEMENT_READY`, disbursement still locked | PASS (in-process) | same |
| Rejection path: lender declines → `REJECTED`, later acceptance refused, never pre-disbursement ready | PASS (in-process) | same |
| Same flow on Neon sandbox | **NOT_TESTED** — owner-run script provided | `scripts/ops/sandbox-uat-phase60.ts` |
| Full regression | PASS — 102 suites, **2,600 assertions, 0 failed** (8 contiguous shards, PGlite) | local run 2026-12-05 |
| `tsc --noEmit` / ESLint on changed files | PASS | local run 2026-12-05 |
| GitHub Actions | NOT_TESTED — branch not yet pushed | — |

## 2. Controls proven (negative tests)

| Control | Result |
|---|---|
| Operations maker attempts the checker decision | 403 `MAKER_CANNOT_DECIDE` |
| Checker approves with a stale snapshot hash (terms drift) | 409 `SNAPSHOT_HASH_MISMATCH` |
| Second checker decision overwriting a final one | 409 `CHECKER_DECISION_ALREADY_RECORDED` |
| Borrower accepts with a tampered agreement content hash | 409 refused |
| Lender accepts using another lender's commitment | 404 refused |
| Acceptance after a rejection | 409 refused |
| Disbursement | locked (`LIVE_DISBURSEMENT_ENABLED` unset/false); flow stops at readiness |

## 3. Code changes

1. **`src/app/api/v1/operations/loan-formation/evaluations/[id]/checker-decision/route.ts`** (defect fix)
   - An `OPERATIONS_MAKER` is refused at the route with 403 (segregation of duties). Previously the service refused it but the route returned **HTTP 500 `INTERNAL_ERROR`**.
   - The service's `Unauthorized:` role refusal → 403 `FORBIDDEN`; `CHECKER_DECISION_ALREADY_RECORDED` → 409 (was 500).
2. **`scripts/uat/uat-kit.ts`** (new): shared UAT kit — real `auth_sessions`-backed tokens, in-process route calls, API-driven onboarding for borrower and lender, officer-review driver, listing seeding, disable-only cleanup (terminal agreement states such as `REJECTED` are preserved, never overwritten).
3. **`scripts/uat/phase60-agreement-flow.ts`** (new): the Phase 60 flow, modes `ALL_ACCEPT` and `LENDER_REJECTS`.
4. **`scripts/ops/sandbox-uat-phase60.ts`** (new): owner-run Neon sandbox script with the same refusal gates as Phase 59 (sandbox, all LIVE flags false, not production, Neon `neondb`, migration ≥ 040). Writes `docs/implementation/phase-60/neon-uat-evidence.json` (secret-free).
5. **`tests/run-all-tests.ts`**
   - Registers the Phase 60 suite.
   - **Per-suite environment isolation** (snapshot/restore `process.env`). Root cause found: many suites restore variables with `process.env.X = orig`; when `orig` was unset Node stores the string `"undefined"`, which the execution gate correctly classifies as `unknown`, failing later sandbox assertions. The full run only passed because of suite order — CI had the same latent fragility.
   - Optional `TEST_SHARD=k/n` (contiguous slices, canonical order). Unset → unchanged behaviour for `npm test` and CI.
6. **`tests/phase-19/…`, `tests/phase-20/…`, `tests/esign/esign.test.ts`**: restore unset variables with `delete` instead of assigning `undefined`.

## 4. Findings carried forward

| # | Finding | Severity | Phase |
|---|---|---|---|
| F60-1 | Loan-formation, agreement and readiness routes use signature-only `RBACGuard.extractAuth` (revoked sessions still accepted until expiry) | High | 63 |
| F60-2 | Agreement acceptance records IP from the first `x-forwarded-for` value without a trusted-proxy policy; acceptance evidence quality depends on it | Medium | 63 |
| F60-3 | Acceptance is click-wrap with content hash; Aadhaar/DSC e-sign is behind `LIVE_ESIGN_ENABLED=false` and not integrated with a provider | Dependency | 65 |
| F60-4 | Other unguarded `process.env` restores remain inside individual suites (now neutralised by the runner) | Low | 63 |
| F60-5 | Seeded listing/underwriting outcome (Phase 56.6 proved the underwriting path itself) | Info | 61 |

## 5. Owner actions

1. `npx tsx scripts/ops/sandbox-uat-phase59.ts` and `npx tsx scripts/ops/sandbox-uat-phase60.ts` on the Mac (Neon is not reachable from the agent shell).
2. `git push -u origin phase-57/integrity-closure` so GitHub Actions actually runs.

## 6. Unchanged boundaries
No production deployment, no live provider calls, no real money movement, no Terraform, no CRM changes, no regulatory category marked approved (all 21 remain `PENDING_INSPECTION`). Synthetic data only (`…@uat.bankscart.test`), disabled after each run.
