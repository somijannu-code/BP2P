# Phase 65I — Safety for Disbursement Transfers with Unknown Bank Status

**Date:** 2026-12-07 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F65-15, plus two safety defects found while fixing it.

## 1. Defects fixed
| # | Defect (before) | Risk | Fix |
|---|---|---|---|
| 1 | **T+1 sweep could refund lenders while the disbursement transfer's status was UNKNOWN** | **Double payout:** the bank may already have paid the borrower from the same funds | The sweep holds refunds for any loan whose disbursement transfer is UNKNOWN or in progress, records `REFUND_HELD_TRANSFER_IN_FLIGHT`, and marks the job run FAILED so it alerts and can be retried after reconciliation |
| 2 | An APPROVED disbursement whose transfer was UNKNOWN could be **cancelled** | Cancelled on paper while the money had left | Cancel refused with 409 `TRANSFER_IN_FLIGHT` unless the transfer definitively FAILED |
| 3 | After reconciliation confirmed an UNKNOWN transfer, re-execution used **today** as the value date and for the T+1 check | Refused (`PAYIN_T1_EXPIRED`) though paid on time; schedule dated from the wrong day | Value date and T+1 check use the **bank statement's value date** of the confirmed transfer; the repayment schedule anchors to it |
| 4 | An unknown bank outcome returned code `DISBURSEMENT_TRANSFER_FAILED` | Operators might retry or cancel a payout that may have gone through | Code `DISBURSEMENT_TRANSFER_STATUS_UNKNOWN`, with the message "do not retry or cancel: reconcile" |

## 2. Evidence
| Check | Result |
|---|---|
| 65I suite (the full story):<br>• bank answers UNKNOWN → 502 with the new code; disbursement stays APPROVED<br>• cancel refused (409 `TRANSFER_IN_FLIGHT`)<br>• T+1 passes while the transfer is unresolved → sweep holds the refund, pay-ins stay RECEIVED, call stays FUNDED<br>• reconciliation of the previous day's statement confirms the payout (maker-checker)<br>• re-execution settles with yesterday's value date, schedule first due = yesterday + 1 month, pay-ins ALLOCATED | PASS (40) |
| Full regression (115 suites) | **3,042 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings) / 86 of 86 |
