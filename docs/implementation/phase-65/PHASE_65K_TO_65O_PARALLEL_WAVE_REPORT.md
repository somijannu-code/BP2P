# Phases 65K–65O — Parallel Delivery Wave

**Date:** 2026-12-07 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`

## 1. How this wave was built
- Five workstreams were built in parallel. Each ran in an isolated private copy of the repository, built on commit `35f176e`, with assigned non-overlapping files.
- No workstream committed. Each delivered a patch plus notes (`_patches/`).
- Integration was done centrally:
  - A–D: file sets checked to be disjoint; patches scanned for environment or live-flag changes (none besides test-only production-lock checks); security-sensitive queries spot-reviewed.
  - All patches applied, then a new type-check, the full regression and the production build.
  - E's 27 deletions were re-verified for references in the combined tree.

## 2. What each workstream delivered
| Phase | Workstream | Delivered |
|---|---|---|
| 65K | Repayments in the app | Borrower **Pay EMI** panel (own instalments, confirmed payment, repayment history) and lender **Repayments received** panel. Read APIs `GET /api/v1/borrower/repayments/installments` and `GET /api/v1/lender/repayment-payouts` (own records only). Removed old Pay buttons that always failed and a pop-up showing **made-up escrow bank details** (UPI ID, IFSC, virtual account) |
| 65L | Operations screens | `/admin/reconciliation`: account and date, sandbox statement, JSON import, run, runs list, exceptions grouped, maker propose / checker approve or return, typed notes. `/admin/ledger`: trial balance, escrow positions, control badges. `GET …/reconciliation/accounts` (masked) and `GET …/reconciliation/runs`. Desk shows "Operations maker #N / checker #M (you)" — staff records have no name field |
| 65M | Part-payments and early payoff | `amountPaise` optional on the borrower pay API (1 paisa up to the outstanding amount; overpayment, zero, decimals and key reuse with a different amount refused). Early-payoff **quote** (own loan, valid to 23:59 IST, hash-bound). Payoff **payment deliberately refused** (`PREPAYMENT_POLICY_NOT_APPROVED`) — see F65-22 |
| 65N | Notification settings | Migration **050**. `GET`/`PUT /api/v1/me/notification-preferences` (borrower and lender, own only). Marketing off by default. Mandatory notices (security, KYC, agreement, disbursement, repayment, grievance, regulatory) cannot be disabled (409) and show as locked in the UI. Append-only consent log. `shouldSend()` helper. Borrower settings save enabled for this section; lender settings gained it |
| 65O | Clean-up | Legacy `EscrowReconciliationEngine` retired; the admin integrations reconciliation action now uses the new service for each active escrow account. Legacy `distributeRepayment` (fixed 70/30 split) removed. Lender limits field `unallocatedEscrowFloatPaise` replaced by pending pay-ins (amount still to pay, amount held in escrow). **25 unused components (about 12,300 lines) deleted**. The old invest path is **kept** (still used by the borrower-identity route and seven suites' setup) — see F65-23 |

## 3. Evidence
| Check | Result |
|---|---|
| Workstream suites: 65K 42, 65L 41, 65M 45, 65N 8 (plus re-runs of 65F, 65H, 65J, Phase 19.1 and Phase 62 by the workstreams) | PASS |
| Full regression after integration (120 suites; exact = 3,086 − 7 retired + 136 new) | **3,215 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / **0 errors, 68 warnings (was 96)** / 88 of 88 |
| Screens in a browser | **NOT_TESTED** |
| Neon sandbox | **NOT_TESTED** — apply 041–050 |

## 4. Findings
| # | Finding | Severity |
|---|---|---|
| F65-22 | **Policy needed (Board/compliance):** early payoff needs (a) how interest for the part of the current period already used is charged, and (b) an approved waiver of future scheduled interest. The waiver function is deliberately disabled until a Board-approved policy exists. The quote is informational until then | High (pre-live) |
| F65-23 | **RBI disclosure gap:** the borrower-identity disclosure route reads a legacy marketplace table that the real Model A commitment flow never fills, so lenders on the real flow cannot see the borrower details RBI requires. Rebuild it on the real flow, then retire the old invest path and its seven test set-ups | **High** |
| F65-24 | No active borrower screen shows the Para 27/30 declarations (only a deleted unused form did); the rules are still enforced on the server | Medium |
| F65-25 | Staff have no display-name field; the desk shows role and number | Low |
| F65-26 | `shouldSend()` is not connected to any sender (none sends categorised messages yet); compliance should review the category list and the locked wording | Low |
