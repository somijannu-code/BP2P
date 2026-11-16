# Phase 6: Target Loan Servicing & Financial Architecture

## 1. Executive Summary

Phase 6 implements the complete post-disbursement loan servicing, repayment allocation, delinquency management, fair practices collections, settlement, and immutable loan closure architecture for the LenDenClub Institutional Indian P2P Lending Platform.

Under **Model A (Manual Marketplace & Explicit Lender Selection)**, all repayments represent actual borrower transfers deposited into the ICICI Trustee Escrow Collection Account, deterministically distributed across participating peer lenders with zero algorithmic pooling and zero platform wallets.

---

## 2. High-Level Architecture Diagram

```
+----------------------------------------------------------------------------------------------------+
|                                    BORROWER REPAYMENT CHANNELS                                     |
|                      (Simulated eNACH Autopay Mandates / Immediate UPI / Netbanking)               |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                  TRUSTEE ESCROW COLLECTION ACCOUNT                                 |
|                         (ICICI Trustee Services Limited - ESC_COLL_01)                             |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                DETERMINISTIC WATERFALL ALLOCATION ENGINE                           |
|      1. Charges Due  ───►  2. Accrued Interest  ───►  3. Principal Due  ───►  4. Remainder         |
|                     (Strict BigInt 64-bit Integer Paise Arithmetic)                                |
+----------------------------------------------------------------------------------------------------+
                 │                                        │                                  │
                 ▼                                        ▼                                  ▼
+---------------------------------+      +---------------------------------+      +------------------+
|      DOUBLE-ENTRY GENERAL       |      |     P2P PARTICIPANT SUBLEDGER   |      |  CORE BANKING    |
|             LEDGER              |      |   (Pro-Rata Co-Lender Shares)   |      |  (Apache Fineract|
|  (Asset / Liability Balancing)  |      |   (Direct Payout to Escrow 1)   |      |   Outbox Mirror) |
+---------------------------------+      +---------------------------------+      +------------------+
                 │                                        │                                  │
                 └────────────────────────────────────────┼──────────────────────────────────┘
                                                          ▼
                                   +-----------------------------------------------+
                                   |       5-WAY FINANCIAL RECONCILIATION          |
                                   |   Provider ⇄ Waterfall ⇄ Ledger ⇄ Subledger ⇄ Fineract |
                                   +-----------------------------------------------+
```

---

## 3. Core Architectural Modules

### 3.1 Loan Servicing Service (`src/lib/servicing/service.ts`)
- Manages the lifecycle and state transitions of loan servicing accounts.
- Enforces statutory activation prerequisites: verified loan sanction, fully signed bilateral agreement (`loan_agreements.status === 'FULLY_SIGNED'`), and finalized amortisation schedule.
- Emits immutable servicing audit events (`loan_servicing_events`) with previous/new status, actor ID, role, timestamp, reason, and context payload.

### 3.2 Repayment Allocation Engine (`src/lib/servicing/allocation.ts`)
- Implements the strict 4-leg waterfall:
  $$\text{Payment Amount} = \text{Charges} + \text{Interest} + \text{Principal} + \text{Remainder}$$
- Splits collected principal and interest pro-rata across co-lenders based on their approved investment slices.
- Updates repayment schedule installment status (`PAID` or `PARTIALLY_PAID`).
- Provides atomic, non-mutating allocation reversal (`reverseAllocation`) that restores balances and emits audit logs.

### 3.3 Delinquency & DPD Engine (`src/lib/servicing/delinquency.ts`)
- Computes exact Days Past Due (DPD) based on the oldest unpaid installment due date:
  $$\text{DPD} = \max\left(0, \left\lfloor \frac{\text{Today} - \text{Oldest Due Date}}{86,400,000 \text{ ms}} \right\rfloor\right)$$
- Categorizes accounts into regulatory buckets: `CURRENT` (0 DPD), `SMA_0` (1–30 DPD), `SMA_1` (31–60 DPD), `SMA_2` (61–90 DPD), `NPA_PROXY` (> 90 DPD).
- Idempotently records daily snapshots in `delinquency_history`.
- Automatically transitions servicing account status and cures delinquent accounts back to `CURRENT` upon repayment.

### 3.4 Collections Case Management (`src/lib/servicing/collections.ts`)
- Automated creation of collection cases upon delinquency with priority based on DPD (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
- Responsible collections workflow conforming to the RBI Fair Practices Code: permitted calling hours (08:00–19:00 IST), harassment prevention, privacy protection.
- Promise-to-Pay (PTP) recording and lifecycle tracking (`PENDING`, `HONORED`, `BROKEN`).
- **Financial Invariant:** Staff cannot alter financial balances via collections cases.

### 3.5 Loan Settlement & Closure Service (`src/lib/servicing/settlement.ts`)
- Generates deterministic early payoff quotes valid for 7 days:
  $$\text{Payoff Amount} = \text{Principal Balance} + \text{Accrued Interest} - \text{Prepayment Waiver}$$
- Executes final settlement payments, clears remaining installments, and transitions status to `SETTLED`.
- Enforces the **Zero Balance Invariant**: Loan closure requires outstanding principal to be exactly ₹0.
- Issues digitally certified No-Objection Certificates (NOC) with cryptographic SHA-256 tamper-proof hashes.

### 3.6 Servicing Multi-Way Reconciliation Engine (`src/lib/servicing/reconciliation.ts`)
- Executes 5-way matching across:
  1. Collection Requests (Provider Receipts)
  2. Repayment Allocation Events (Waterfall Engine)
  3. General Ledger Journals (Double-Entry Core)
  4. Participant Subledger (Pro-Rata Co-Lender Shares)
  5. Transactional Outbox (Apache Fineract Mirror)
- Detects and categorizes exceptions (`ALLOCATION_MISMATCH`, `LEDGER_SUBLEDGER_MISMATCH`, `DUPLICATE_PAYMENT`, `FINERACT_OUTBOX_LAG`).

---

## 4. Key Invariants & Guarantees

| Invariant | Implementation Mechanism | Enforcement Point |
|---|---|---|
| **64-bit Integer Paise** | Native JavaScript `BigInt` & PostgreSQL `BIGINT` | All financial arithmetic, zero floating-point math |
| **Waterfall Balance Sum** | Database CHECK constraint `chk_allocation_sum` | `repayment_allocation_events` insertion |
| **Zero Balance for Closure** | Explicit validation before closure | `LoanSettlementService.closeLoan` |
| **Non-Mutating Reversals** | Flagging `is_reversed = TRUE` + new audit entry | `RepaymentAllocationService.reverseAllocation` |
| **Collections Balance Barrier** | No balance mutation paths in collections service | `CollectionsService` API & domain methods |
| **Fail-Closed Execution** | `FINANCIAL_ENVIRONMENT=sandbox` gate | `FinancialExecutionGate` |
