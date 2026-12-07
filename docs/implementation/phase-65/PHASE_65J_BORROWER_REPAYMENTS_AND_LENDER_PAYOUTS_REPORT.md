# Phase 65J — Borrower Repayments into the Borrowers' Escrow and Payout to Lenders

**Date:** 2026-12-07 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Completes the sandbox money cycle: lenders pay in → loan disbursed → borrower repays → lenders paid.

## 1. Regulatory basis
RBI NBFC-P2P (amended Aug 2024):
- The borrower repays from their bank account into the **Borrowers' Escrow Account**.
- From there, funds go **only to the respective lenders' bank accounts**.
- Funds may not stay in escrow beyond **T+1**.

## 2. Flow
1. **Pay** — `POST /api/v1/borrower/repayments/pay` `{ installmentId, idempotencyKey }`: the borrower's own explicit action, for the full outstanding instalment, from their own **verified** bank account.
   - **One atomic transaction:** a collection is recorded in the Borrowers' Escrow (masked source account, UTR, T+1 date) → the existing servicing engine applies it to the instalment and splits it pro rata across lenders (largest-remainder, exact to the paisa) → GL **Dr 1002 / Cr 2010** per lender → one pending payout per lender share.
   - **Refused cases:**
     - another borrower's instalment → 404;
     - lender → 403;
     - loan not disbursed → 409;
     - nothing due → 409;
     - bank account not verified → 409;
     - production → 423.
2. **Pay out to lenders** — `POST /api/v1/operations/collections/[id]/distribute` (checker), and automatically in the 17:30 IST job.
   - One escrow transfer per lender share (new type `LENDER_REPAYMENT_PAYOUT`), from the Borrowers' Escrow to the lender's verified account (masked), idempotent per share. GL **Dr 2010 / Cr 1002** on success; the collection becomes `DISTRIBUTED`.
   - **Failure handling:** FAILED, UNKNOWN or missing-bank payouts stay open (UNKNOWN ones are settled through reconciliation, then retried with the same key). The job run is marked FAILED, which alerts, if any payout is not completed or any collection is past T+1.
3. **Safeguards:**
   - A bank-received repayment cannot be erased with the "reverse simulated payment" action (`COLLECTION_PAYMENT_NOT_REVERSIBLE`).
   - PAID payouts are immutable.
4. **Ledger controls** (trial balance) gain `COLLECTIONS_PAYABLE_MATCHES_UNPAID_SHARES` (GL 2010 = unpaid lender shares) and `ESCROW_2_MATCHES_OBLIGATIONS` (GL 1002 = GL 2010). `NO_MISSING_POSTINGS` now also covers repayments and payouts.
5. **Reconciliation:** the Borrowers' Escrow (COLLECTION account) now expects repayment credits; payouts are matched as debits.
6. Migration **049**.
7. `GET /api/v1/borrower/repayments/collections` (the borrower's own) and `GET /api/v1/operations/collections/[id]`.

## 3. Evidence
| Check | Result |
|---|---|
| 65J suite: lender 403, other borrower 404; production 423 with nothing recorded; EMI 1 received from a masked account, instalment PAID, replay idempotent, second payment 409; split to the paisa across 2 lenders, GL Dr 1002 / Cr 2010 ×2; reversal refused; maker distribute 403, checker pays both lenders (transfer type, source Escrow 2, masked, SUCCESS), 2 GL entries, DISTRIBUTED; re-distribute creates no new transfer; borrower sees it; all ledger controls pass; Borrowers' Escrow reconciles (credit + payouts matched) | PASS (44) |
| Full regression (116 suites) | **3,086 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings) / 86 of 86 |
| Neon sandbox | **NOT_TESTED** — apply 041–049 |

## 4. Findings
| # | Finding | Severity |
|---|---|---|
| F65-18 | **Legal/commercial input needed:** no platform servicing fee or TDS is deducted from lender interest, so lenders receive 100% of each share. Industry platforms charge a fee and may need to deduct TDS on interest; the rates and the legal basis must come from compliance and tax advisers | High (pre-live) |
| F65-19 | Only the full instalment can be paid; partial payments, prepayment and foreclosure through this path are not built | Medium |
| F65-20 | No borrower "Pay EMI" button or lender payout view in the UI yet (API only) | Medium |
| F65-21 | Live collection needs an eNACH/UPI AutoPay mandate or virtual-account adapter; live payouts need the escrow adapter | High (pre-live) |
