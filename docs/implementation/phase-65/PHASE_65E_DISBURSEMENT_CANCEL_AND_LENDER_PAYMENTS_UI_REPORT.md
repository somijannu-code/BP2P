# Phase 65E — Disbursement Withdraw / Reject / Cancel; Lender "Payments due" Panel

**Date:** 2026-12-06 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F65-7 (no cancellation for disbursements) and adds the lender-facing pay-in screen. Addresses F65-6 for the UI: the old wallet field is not shown anywhere; see §4.

## 1. Disbursement cancellation
| State | Who | Event |
|---|---|---|
| REQUESTED | the requester (own request) | `WITHDRAWN` |
| REQUESTED | a checker | `REJECTED` |
| APPROVED | a checker only (a maker cannot undo a checker's decision → 403) | `CANCELLED` |
| SETTLED / FAILED | nobody → 409 | — |

Rules:
- A reason of at least 10 characters is required (also a database CHECK).
- Who cancelled, the role, when and why are stored. Cancelling twice is idempotent.
- Cancelling moves no money, and the funding call and lender pay-ins are untouched, so a new disbursement can be requested within T+1; otherwise the T+1 sweep refunds.
- Migration **046** makes CANCELLED and FAILED rows immutable, like SETTLED.
- Route: `POST /api/v1/operations/disbursements/[id]/cancel` `{ reason }`.

## 2. Lender "Payments due" panel (`/lender`)
- Lists the lender's own pay-ins: payment due (with pay-by date), received (source account masked, T+1 deadline), paid out to the borrower, returned to you, expired.
- Shows "due now" and "in escrow" totals.
- **Pay** button with a confirmation naming the amount, the agreement and that sandbox payments are simulated; sends CSRF and an idempotency key.
- States plainly that there is no wallet balance (RBI T+1).
- Hidden when the lender has no pay-ins.

## 3. Evidence
| Check | Result |
|---|---|
| 65E suite: customers refused; short reason 400; requester withdraw + idempotent repeat (`WITHDRAWN`); new request allowed after cancel; checker reject (`REJECTED`); approved: maker 403, checker cancels with who/when/why; cancelled cannot be executed, re-approved or edited; no escrow transfer from cancelled ones; funding still FUNDED; loan then disburses; settled cannot be cancelled | PASS (41) |
| Full regression (111 suites) | **2,879 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings, unchanged) / 85 of 85 |
| Panel in a browser | **NOT_TESTED** (compiled and type-checked only) |
| Neon sandbox | **NOT_TESTED** — apply 041–046 |

## 4. Findings carried forward
| # | Finding | Severity |
|---|---|---|
| F65-6 (narrowed) | `lender_profiles.unallocated_escrow_float_paise` is still read by the legacy `MarketplaceService.previewInvestment` / `commitInvestmentWithConsent` → `P2PSubledgerService` path. No API route calls it, but it should be retired with its tests in a clean-up phase. `/api/v1/lender/limits` still returns the (always zero) field | Low |
| F65-11 | There is no operations screen for funding calls or disbursements yet (API only) | Low |
| F65-3/4/8/9/10 | Carried from 65C/65D | — |
