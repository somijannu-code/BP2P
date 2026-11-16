# Phase 6 Implementation Plan: Loan Servicing, Repayment Allocation, Delinquency, Collections & Portfolio Management

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Git Branch:** `phase-6/loan-servicing-and-delinquency`  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Execution Mode:** Sandbox-only servicing with production-ready architecture and fail-closed financial execution gates  

---

## 1. Executive Summary & Purpose

Phase 6 implements the comprehensive operational and financial loan servicing lifecycle for the LenDenClub peer-to-peer lending platform. Where Phase 4 established loan origination and underwriting, and Phase 5 delivered the institutional integration adapters (escrow, eSign, eNACH, Fineract), Phase 6 activates post-disbursement servicing:
- Activating loan servicing accounts upon verified synthetic disbursement.
- Tracking installment due dates and orchestrating sandbox collection requests.
- Deterministically allocating verified repayments across principal, interest, and contractually permitted charges.
- Tracking borrower Days Past Due (DPD) and categorizing operational delinquency buckets.
- Orchestrating fair and responsible collections case management with promise-to-pay (PTP) tracking.
- Providing rich servicing portals for borrowers, lenders, and operations personnel.
- Enforcing multi-way financial reconciliation, early settlement payoffs, and immutable loan closures.
- Correcting regulatory limit displays (distinguishing ₹10L aggregate borrower cap vs ₹50k single-lender per-borrower cap vs ₹50L aggregate lender cap).

---

## 2. Master Implementation Stages (Stages 1 through 13)

### Stage 1: Repository Audit & Implementation Plan
- Inspect existing ledger (`src/lib/financial/ledger.ts`), subledger (`subledger.ts`), repayment schedules (`src/lib/repayment/schedule.ts`), mandates (`mandate.ts`), escrow provider (`src/lib/escrow/sandbox-provider.ts`), and Fineract sync (`src/lib/fineract/sync.ts`).
- Author `docs/implementation/phase-6/PHASE_6_IMPLEMENTATION_PLAN.md`.

### Stage 2: Regulatory Mapping & Financial Safety Review
- Conduct formal review of RBI NBFC-P2P Master Directions 2017/2019/2024 and Digital Lending Guidelines 2022.
- Correct the borrower borrowing limit conflation:
  - Aggregate borrower borrowing limit across all P2P platforms: **₹10,00,000 (₹10 Lakh = 100,000,000 paise)**.
  - Single lender exposure to the same borrower across all P2P platforms: **₹50,000 (5,000,000 paise)**.
  - Aggregate lender exposure across all P2P platforms: **₹50,00,000 (₹50 Lakh = 500,000,000 paise)**.
- Author `docs/implementation/phase-6/REGULATORY_MAPPING.md`.

### Stage 3: Loan Servicing Domain & Lifecycle
- Design `LoanServicingService` (`src/lib/servicing/service.ts`).
- Implement legal state machine: `PENDING_ACTIVATION`, `ACTIVE`, `REPAYMENT_IN_PROGRESS`, `OVERDUE`, `DELINQUENT`, `RECOVERY_IN_PROGRESS`, `SETTLED`, `CLOSED`, `CANCELLED`, `ON_HOLD`.
- Every transition audits: `previous_status`, `new_status`, `actor_id`, `actor_role`, `timestamp`, `reason`, `event_type`, `loan_id`.
- Loan activation requires verified agreement (`loan_agreements.status === 'FULLY_SIGNED'`), approved disbursement, and synthetic activation record.

### Stage 4: Repayment Allocation Engine
- Design `RepaymentAllocationService` (`src/lib/servicing/allocation.ts`).
- Deterministic waterfall:
  1. Contractually permitted overdue administrative charges / penal fees (if applicable).
  2. Interest outstanding for the installment.
  3. Principal outstanding for the installment.
  4. Advance payment / unallocated remainder.
- Strict 64-bit integer paise precision (`BIGINT`).
- Immutable allocation records in `repayment_allocations` and `repayment_allocation_components`.
- Reversal and replacement mechanisms for corrections (zero historical mutation).

### Stage 5: Delinquency Engine
- Design `DelinquencyService` (`src/lib/servicing/delinquency.ts`).
- Exact Days Past Due (DPD) calculation: $\text{DPD} = \max(0, \text{currentDate} - \text{contractualDueDate})$ for unpaid installments.
- Operational buckets:
  - `CURRENT`: 0 DPD
  - `SMA_0` (1–30 DPD)
  - `SMA_1` (31–60 DPD)
  - `SMA_2` (61–90 DPD)
  - `NPA_PROXY` (> 90 DPD)
- Idempotent daily recalculation without duplicating records.

### Stage 6: Collections Case Management
- Design `CollectionsService` (`src/lib/servicing/collections.ts`).
- Case lifecycle: `OPEN`, `ASSIGNED`, `CONTACT_ATTEMPTED`, `PROMISE_TO_PAY`, `DISPUTED`, `ESCALATED`, `RESOLVED`, `CLOSED`.
- Promise-to-pay (PTP) recording and compliance verification.
- Responsible collections workflow: zero harassment, zero third-party disclosures, sandbox communication logs. Staff cannot modify financial balances via collections cases.

### Stage 7: Borrower Repayment Portal
- Enhance borrower experience with dedicated servicing views:
  - Active loan overview with outstanding principal/interest.
  - Repayment schedule with installment status and remaining amounts.
  - Payment history with allocation receipts.
  - Overdue alerts and promise-to-pay submission.
  - Prominent "Sandbox Simulator" badges.

### Stage 8: Lender Portfolio Servicing
- Enhance lender servicing experience:
  - Transparent separation: Actual verified receipts vs pending collections vs simulated receipts vs projected future cash flows.
  - Loan-by-loan allocation performance without revealing PII.
  - Zero guaranteed returns, zero fixed IRR claims. Model A manual discovery preserved.

### Stage 9: Operations Servicing Console
- Comprehensive 12-section servicing dashboard in `OperationsServicingConsole.tsx`:
  - Active servicing overview, upcoming installments, pending verification, failed collections, delinquency queues, collections cases, PTP tracking, reconciliation exceptions, settlement quotes, and audit logs.
  - All metrics backed by live database queries.

### Stage 10: Multi-Way Financial Reconciliation & Loan Settlement/Closure
- Build on Phase 5 reconciliation with 5-way verification:
  1. Collection provider transactions.
  2. Repayment allocation records.
  3. Double-entry financial ledger.
  4. P2P participant subledger.
  5. Fineract GL accounts.
- Loan payoff calculator: accurate calculation of early settlement quotes.
- Loan closure workflow: verifies all obligations settled before setting status to `CLOSED`, issues sandbox-designated No Objection Certificate (NOC).

### Stage 11: Frontend Corrections from Phase 5 Review
- Correct statutory limits across `LoanApplicationWizard.tsx`, `BorrowerDashboard.tsx`, `application.ts`, and `engine.ts` (₹10L borrower borrowing cap, ₹50k single-lender per-borrower cap, ₹50L aggregate lender cap).
- Mask bank accounts (`XXXX-XXXX-1111`) and PII.
- Truthful badging and status disclosures.

### Stage 12: Security, Automated Testing & Independent Review
- Author exhaustive test suites in `tests/servicing/`:
  - `servicing-lifecycle.test.ts`
  - `allocation.test.ts`
  - `delinquency.test.ts`
  - `collections.test.ts`
  - `settlement.test.ts`
  - `e2e-servicing-workflow.test.ts` (full 18-step synthetic workflow).
- Master test runner update and verification.

### Stage 13: Documentation & Final Completion Report
- Author 19 comprehensive documentation markdown files in `docs/implementation/phase-6/`.
- Compile `PHASE_6_COMPLETION_REPORT.md` with complete evidence.
- Respect phase boundary: STOP and await explicit user authorization.
