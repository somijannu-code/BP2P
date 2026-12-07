# Phase 65G — General-Ledger Postings for Escrow Money, Ledger Integrity, Trial Balance

**Date:** 2026-12-07 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F65-3 (no double-entry posting for the new loan flow).

## 1. Postings (same database transaction as the event; idempotent per source record)
| Event | Debit | Credit |
|---|---|---|
| Lender pay-in received | 1001 Escrow 1 (lender) | 2001 Lender payable (lender) |
| Disbursement settled | 2001 Lender payable — each lender's share (= principal) | 1001 Escrow 1 — net to borrower; 2003 Borrower fee withheld — fee |
| Pay-in refunded (T+1) | 2001 Lender payable (lender) | 1001 Escrow 1 |

Each entry carries: environment (`SANDBOX`/`PRODUCTION`), the Indian business date, a "[SANDBOX — simulated]" description in sandbox, and the participant on each line.
**Not posted, by design:** EMI events recorded by operations stay outside the ledger, keeping the Phase 26 "simulated servicing creates no journals" decision. Repayment postings come with the borrower-repayment flow into Escrow 2.

## 2. Database-enforced integrity (migration 047)
- **Balance:** a deferred constraint trigger refuses, at COMMIT, any journal entry whose debits ≠ credits ≠ total.
- **Immutability:** journal lines can never be updated or deleted. Entries cannot be deleted or edited; only the reversal flag or link may move from not-reversed to reversed (and the Fineract sync id may be filled). Corrections use reversing entries.
- New column `journal_entries.environment`; new account **2003 Borrower Fee Withheld in Escrow 1**.

## 3. Two pre-existing atomicity defects found by the new safeguard (fixed)
| Where | Defect | Fix |
|---|---|---|
| `RepaymentAllocationService.confirmLenderPayout` | Ran without a transaction while telling the ledger it was inside one. The payout could be marked PAID_TO_LENDER with no journal, or a half-written journal could persist; `FOR UPDATE` locked nothing | Runs in its own transaction unless the caller passes its transactional client |
| `P2PSubledgerService.distributeRepayment` | Its ledger call opened and **committed** the method's own transaction midway, so later steps ran un-transactionally | Ledger call joins the existing transaction |

## 4. Trial balance and controls — `GET /api/v1/operations/ledger/trial-balance`
Access: checker, admin, compliance, auditor. Returns the trial balance, escrow positions (1001, 2001, 2003) and four controls:
- `GL_BALANCED`
- `LENDER_PAYABLE_MATCHES_FUNDS_HELD`: 2001 = pay-ins currently held
- `ESCROW_1_MATCHES_OBLIGATIONS`: 1001 = 2001 + 2003
- `NO_MISSING_POSTINGS`: every received or refunded pay-in and settled disbursement has its entry

## 5. Evidence
| Check | Result |
|---|---|
| 65G suite: pay-in postings (lines, participant, environment, IST date); disbursement posting once despite replay, with exact principal/net/fee split; journal immutability (4 attempts refused); unbalanced entry refused at commit and nothing persists; trial-balance access (borrower 403, maker 403, checker 200); balanced, and all controls pass | PASS (41) |
| 65D.5b refund posting (Dr 2001 / Cr 1001, sandbox) | PASS |
| Phase 15.2.3 SEC-2.1 (lender payout confirmation) — failed against the new safeguard, passes after the fix | PASS |
| Full regression (113 suites) | **2,957 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings) / 86 of 86 |
| Neon sandbox | **NOT_TESTED** — apply 041–047 |

## 6. Findings
| # | Finding | Severity |
|---|---|---|
| F65-12 | **Legal question:** the origination fee is deducted from the payout and stays in the Lenders' Escrow (now visible as GL 2003). RBI allows Lenders' Escrow funds to go only to the borrower, and requires escrow to clear within T+1. Compliance must confirm how the fee may be collected (separately from the borrower, or swept to the platform account within T+1). No fee sweep is built until then | **High (legal input)** |
| F65-13 | Legacy `P2PSubledgerService.distributeRepayment` splits every repayment 70% principal / 30% interest by a fixed ratio, not from the schedule. The path is unused by any API route; retire it with the legacy wallet code (F65-6) | Medium |
| F65-14 | No trial-balance screen yet (API only) | Low |
