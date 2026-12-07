# Phase 65H — Escrow Reconciliation and Resolution of "Status Unknown" Transfers

**Date:** 2026-12-07 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F65-4 (no way to resolve UNKNOWN transfers) and F65-8 (incoming lender payments outside reconciliation).

## 1. Why a new engine
The existing `EscrowReconciliationEngine` (left in place for its legacy tests) has six problems:
- it mixes both escrow accounts;
- it ignores incoming lender payments;
- it groups transactions by the UTC date, not the Indian date;
- it skips transfers with UNKNOWN status;
- it writes duplicate batches when re-run;
- it has no resolution workflow.

## 2. Flow
1. **Statement import** — `POST /api/v1/operations/reconciliation/statements` (maker): one escrow account and day.
   - Validation: references, whole-paise amounts, exactly one of debit or credit, and a continuous running balance (`STATEMENT_BALANCE_BREAK` otherwise).
   - Lines already imported are skipped. Each import is recorded with a content hash and the importer.
   - Sandbox only: `POST …/sandbox-statement` builds the "bank" statement from sandbox movements (optionally leaving some out, to simulate bank-side gaps). Returns 423 in production.
2. **Reconciliation run** — `POST …/runs` (maker or checker). Each run is numbered and kept; `GET …/runs/[id]` returns every item.
   - Expected movements for the account on the Indian date: lender pay-ins (credits to the Lenders' Escrow) and escrow transfers (debits).
   - Each expected movement is matched to a statement line by direction and bank reference (UTR); amounts must be equal.
   - Results:
     - `MATCHED`
     - `AMOUNT_MISMATCH`
     - `MISSING_IN_BANK`
     - `MISSING_IN_APP` (a bank line the platform cannot explain)
     - `UNKNOWN_STATUS_IN_BANK` (an UNKNOWN transfer the bank did process)
3. **Resolution (maker-checker)** — `POST …/items/[id]/propose` (maker, notes ≥ 10), then `…/approve` (an independent checker, notes ≥ 5) or `…/reject` (returns the proposal to the maker).
   | Action | Allowed only when |
   |---|---|
   | `MARK_TRANSFER_SUCCESS` | transfer is UNKNOWN **and** a matching debit is on the bank statement |
   | `MARK_TRANSFER_FAILED` | transfer is UNKNOWN **and** its reference appears on no statement for that account |
   | `ACCEPT_WITH_EXPLANATION` | any other exception (never for an UNKNOWN transfer seen by the bank) |

   Approval updates the transfer and links it to the reconciliation item. Resolved items are final (database trigger).

## 3. Evidence
| Check | Result |
|---|---|
| 65H suite: two UNKNOWN transfers set up; customers refused; sandbox statement imported, re-import 0 inserted; both pay-ins and the disbursement matched; unknown-seen → `UNKNOWN_STATUS_IN_BANK`, unknown-unseen → `MISSING_IN_BANK`; accept-without-evidence 409, lender 403, maker cannot approve, short notes 400; checker settles SUCCESS (linked) and the item is final; FAILED path with checker return and re-proposal; unknown bank credit → `MISSING_IN_APP`; balance break and two-sided line refused; runs numbered; simulator 423 in production | PASS (45) |
| Full regression (114 suites) | **3,002 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings) / 86 of 86 |
| Neon sandbox | **NOT_TESTED** — apply 041–048 |

## 4. Findings
| # | Finding | Severity |
|---|---|---|
| F65-15 | After a disbursement's UNKNOWN transfer is resolved as SUCCESS, an operator must press **Execute** again to complete the settlement (the idempotent transfer key returns the resolved status). If that happens after the pay-ins' T+1 date, execution is refused with `PAYIN_T1_EXPIRED` although the money left on time. The value date should come from the bank line, and the T+1 check should use it | Medium |
| F65-16 | No daily schedule or screen for reconciliation yet: it depends on the bank's statement delivery (format, SFTP or API), which is part of the escrow-bank agreement | Low (external) |
| F65-17 | Escrow 2 (borrower collections) has no expected movements yet; it arrives with the borrower repayment flow | — |
