# Phase 65C — Sandbox Disbursement and Value-Date-Anchored Schedules

**Date:** 2026-12-06 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Closes F61-1 (schedule not anchored to disbursement) and models the disbursement step that was missing between `PRE_DISBURSEMENT_READY` and servicing.

## 1. Lifecycle
`PRE_DISBURSEMENT_READY` → **request** (operations maker) → **approve** (independent checker, notes ≥ 5 chars) → **execute** (checker/admin) → escrow transfer → disbursement `SETTLED`, agreement `DISBURSED` → repayment schedule generated at settlement, instalment *n* due on value date + *n* calendar months (month-end safe).

## 2. Delivered
| Component | Detail |
|---|---|
| Migration **044** | `DISBURSED` agreement status (inline check located by content and replaced by a named constraint); `p2p_disbursements` (net = principal − fee; maker ≠ checker; SETTLED requires value date/checker; sandbox rows must carry a simulation marker; one active disbursement per agreement; **settled rows immutable**); `p2p_disbursement_lender_debits` (one per lender commitment); `p2p_disbursement_events` (append-only) |
| `DisbursementService` | Requires agreement `PRE_DISBURSEMENT_READY` + ready flag, lender commitments summing exactly to principal, and a **verified** borrower bank account; idempotency key; maker/checker role checks inside the service as well as the routes; uses the **masked** account only |
| Execution | Sandbox: sandbox escrow provider (lenders' disbursement escrow → borrower), net amount, IST value date, UTR recorded, marker `SIMULATED_DISBURSEMENT — NO REAL MONEY MOVED`. Production: `FinancialExecutionGate.assertOperationAllowed('DISBURSEMENT')` **and** a hard stop because no live escrow adapter exists → 423, nothing moves |
| Schedule | Anchored to the settled disbursement's value date (explicit or auto-detected); production refuses any pre-disbursement schedule; `/servicing/schedules/generate` returns 409 `SCHEDULE_REQUIRES_DISBURSEMENT` until disbursed, then returns the schedule idempotently |
| API | `POST /api/v1/operations/disbursements`, `GET …/[id]`, `POST …/[id]/approve`, `POST …/[id]/execute` — exact roles, revocation-checked sessions, actor from the session, 401/403/404/409/423 mapping |

## 3. Evidence (in-process, sandbox)
Phase 61 flow now disburses before servicing: request 201 + idempotent replay 200; second active request 409; borrower 403; maker approve/execute 403; approval without notes 400; execute before approval 409; checker approve 200; execute 200 → `SETTLED`, agreement `DISBURSED`, value date 2026-12-06 (IST); net ₹19,700 = ₹20,000 − ₹300 fee; two lender debits = ₹20,000; escrow request carries a masked account; events `REQUESTED,APPROVED,SETTLED`; settled row update refused; schedule 2027-01-06 … 2027-12-06. Phase 65C lock suite: production → 423, disbursement stays `APPROVED`, no escrow row, agreement unchanged; pre-disbursement schedule refused.

| Check | Result |
|---|---|
| Full regression (109 suites) | **2,782 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors / 85 of 85 |
| Neon sandbox | **NOT_TESTED** — apply 041–044, then `sandbox-uat-phase61.ts` |

## 4. Findings carried forward
| # | Finding | Severity | When |
|---|---|---|---|
| F65-1 | **Lender pay-in not modelled**: lenders' money never actually lands in the lenders' escrow; sandbox marks debits `SIMULATED_FUNDED`. Required before live (RBI escrow mechanism) | High (pre-live) | Before pilot |
| F65-2 | Pre-existing `escrow_transfer_requests.beneficiary_account` is plaintext; this phase passes only masked values, but the column must be masked/encrypted before any live adapter | Medium | Before live escrow adapter |
| F65-3 | No double-entry journal posting for disbursement (the legacy ledger is tied to the prototype loan model) | Medium | Live integration |
| F65-4 | Escrow `UNKNOWN` transfer status leaves the disbursement `APPROVED` with an event; a reconciliation-driven resolution flow is needed | Medium | Live integration |
| F65-5 | No UI for the disbursement queue (API only) | Low | UI phase |
