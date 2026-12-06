# Phase 65F — Disbursement Desk (operations screen) and Readiness Page Repair

**Date:** 2026-12-06 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F65-5 / F65-11 (funding calls and disbursements were API-only).

## 1. Disbursement Desk — `/admin/disbursements` (sidebar: "Disbursement Desk")
- One row per agreement that is ready to fund or disbursed. Each row shows principal, fee and net; lender funding (paid x/y, pay-by date, T+1 clear-by date, a red **clears today** flag); the disbursement (status, masked borrower account, value date, UTR, failure reason); and the **next step**.
- **Buttons by role:**
  - Maker: open funding call, request disbursement, withdraw own request.
  - Checker: approve, reject, execute, cancel.
  - The server still enforces every rule.
- **Every action opens a confirmation dialog** with the agreement, amounts and masked account:
  - Approval needs typed notes (≥ 5 characters); cancel or reject needs a typed reason (≥ 10).
  - The execute dialog explains the money movement and that sandbox transfers are simulated.
  - A request carries a fresh idempotency key, so double-clicks are safe.
- **Clicking an agreement shows** the lender pay-ins (masked source accounts) and the combined audit trail of the funding call and disbursement.
- Read model: `GET /api/v1/operations/disbursement-desk` (operations, compliance, auditor). Borrowers are shown only by participant id; no names, PAN or full account numbers.

## 2. Readiness page repair — `/admin/disbursement-readiness`
- **Before (defect):** the buttons submitted pre-written notes ("Funding completeness & participant KYC verified.", "Independent Checker approved…"), so maker and checker never wrote a review. Both buttons were also **non-functional**:
  - the maker button sent `APPROVE_FORMATION`, but the API accepts `RECOMMEND_FORMATION` or `RECOMMEND_BLOCK`;
  - the checker button sent `APPROVE_READY_FOR_AGREEMENT` and `decisionReason` without the required `expectedSnapshotHash`.
- **Now:** a dialog makes the reviewer pick the outcome (recommend formation or block; approve or reject) and type their own notes (≥ 10 characters). The checker sends the evaluation's snapshot hash, so terms cannot drift between review and decision. `/api/v1/admin/loan-operations` now returns `snapshot_hash`.

## 3. Evidence
| Check | Result |
|---|---|
| 65F suite: readiness page has no pre-filled notes and uses valid values + hash; desk access (anonymous 401, borrower/lender 403, checker 200 with role); next step correct through all six stages; funding progress, clear-by date and settlement shown; no full account numbers or PAN in the response | PASS (36) |
| Full regression (112 suites) | **2,915 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings, unchanged) / 86 of 86 |
| Screens in a browser | **NOT_TESTED** — compiled, type-checked and API-tested only. The browser available to me cannot open a locally started server |

## 4. Carried forward
- Staff names are not shown (maker/checker are user ids). A small staff-directory lookup can be added later.
- F65-3 (journal), F65-4/F65-8 (reconciliation), F65-6 (legacy wallet code), F65-9 (T+1 legal reading), F65-10 (live adapters) remain open.
