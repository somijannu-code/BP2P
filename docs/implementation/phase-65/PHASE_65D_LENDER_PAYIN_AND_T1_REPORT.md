# Phase 65D — Lender Pay-in to the Lenders' Escrow Account, T+1 Refunds, Escrow Account Masking

**Date:** 2026-12-06 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F65-1 (lender pay-in not modelled) and F65-2 (plaintext beneficiary account in `escrow_transfer_requests`).

## 1. Regulatory basis (RBI Master Direction NBFC-P2P, amended 16 Aug 2024, DoR.FIN.REC.35/03.10.124/2024-25)
- Lender funds move only lender's bank account → Lenders' Escrow Account → the specific borrower's bank account.
- Funds must not stay in either escrow account beyond **T+1** (T = date received).
- Lenders' Escrow funds are never used for repayments.

The rule forbids a standing lender "wallet", so the platform uses **per-loan funding calls**.

## 2. Flow
`PRE_DISBURSEMENT_READY` → operations maker **opens a funding call** (one pay-in per lender participation, pay by T+1) → **each lender pays their own commitment** (an explicit, per-loan action; Model A, nothing automatic) from **their own verified bank account** → call `FUNDED` → disbursement request/approve/execute (65C) re-check funding; execution marks pay-ins `ALLOCATED`, call `CONSUMED`, lender debits `FUNDED`.
**T+1 sweep** (17:30 IST daily): calls past their pay-by date `EXPIRED`; calls holding money due to clear today `CANCELLED`; unpaid pay-ins `EXPIRED`; every received pay-in of a closed call is **refunded** to the lender's own (masked) account from the Lenders' Escrow. A loan is never disbursed partly funded. Late refunds are still made and reported as `PAYIN_REFUNDED_T1_BREACH`.

## 3. Delivered
| Component | Detail |
|---|---|
| Migration **045** | `p2p_funding_calls` (one live call per agreement); `p2p_lender_payins` (receipt requires masked source account, IFSC, UTR, and `must_clear_by = received_on + 1`; terminal rows immutable); `p2p_lender_payin_events` (append-only). `escrow_transfer_requests`: existing full numbers masked, then a CHECK forbids unmasked values |
| `LenderPayinService` | `openFundingCall`, `pay`, `listForLender`, `getFundingCall`, `sweep`; `assertAgreementFunded` used by disbursement |
| Escrow provider | Masks any beneficiary account before storing (`maskAccountNumber`) |
| API | `POST /api/v1/operations/funding-calls`, `GET …/[id]`; `GET /api/v1/lender/payins` (own only), `POST /api/v1/lender/payins/[id]/pay`. Lender identity comes strictly from the session's linked participant; another lender's pay-in → 404 |
| Job | `scripts/jobs/lender-payin-sweep.ts`, `infrastructure/systemd/bankscart-lender-payin-sweep.{service,timer}` (17:30 IST), claimed once per date in `scheduled_job_runs`; any failed refund marks the run FAILED |
| Live lock | Pay-in in production → `FinancialExecutionGate` + `LIVE_PAYIN_COLLECTION_NOT_CONFIGURED` → 423; live refunds blocked likewise |

## 4. Evidence (in-process, sandbox)
| Check | Result |
|---|---|
| Phase 61 flow: disbursement refused before lenders pay (409 `FUNDING_NOT_RECEIVED`); customers cannot open funding calls; each lender sees only their own pay-in; cross-lender pay 404, borrower 403; both pay-ins received with masked source; call `FUNDED`; after execution pay-ins `ALLOCATED`, call `CONSUMED`, debits `FUNDED` | PASS |
| 65D suite (9 checks + flow steps): production pay-in 423; partly funded → no disbursement; T+1 sweep expires call and unpaid pay-in and refunds the paid one on time with exact amount via `LENDER_CAPITAL_REFUND` to a masked account; idempotent (one run per day, no double refund); expired pay-in cannot be paid; refunded row immutable; DB refuses unmasked account; future dates refused | PASS (40) |
| Full regression (110 suites) | **2,838 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (96 warnings, unchanged) / 85 of 85 |
| Neon sandbox | **NOT_TESTED** — apply 041–045, then run `sandbox-uat-phase61.ts` |

## 5. Findings carried forward
| # | Finding | Severity | When |
|---|---|---|---|
| F65-6 | Legacy `lender_profiles.unallocated_escrow_float_paise` wallet model (used by the old marketplace preview and dashboards) conflicts with the T+1 rule; it should be retired or reduced to a read-only display of pending pay-ins | Medium | Before pilot |
| F65-7 | If the sweep refunds funds while a disbursement is REQUESTED or APPROVED, that disbursement cannot execute (correct), but there is no cancel/reject action for disbursements yet | Medium | Next ops phase |
| F65-8 | Inbound receipts are not yet posted as escrow statement lines, so they are outside the reconciliation batch | Medium | Live integration |
| F65-9 | "T+1" is implemented as calendar days; whether bank holidays extend it is a legal question for compliance | Low (legal input) | Before pilot |
| F65-10 | Live pay-in needs a bank virtual-account or collection adapter that checks the payer account matches the lender's verified account; refunds need the live escrow adapter | High (pre-live) | Live integration |
| F65-3/4/5 | Carried from 65C (no double-entry journal, UNKNOWN-transfer resolution flow, no disbursement UI) | — | — |
