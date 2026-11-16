# Operations Servicing Console Specification

## 1. Overview

The **Operations Servicing Console** (`src/components/admin/OperationsServicingConsole.tsx`) provides risk officers, servicing administrators, and financial controllers with centralized operational control over the platform's servicing book.

---

## 2. Operational Modules & Capabilities

```
+----------------------------------------------------------------------------------------------------+
|                                 OPERATIONS SERVICING CONSOLE TABS                                  |
+--------------------+---------------------+--------------------+-------------------+----------------+
| 1. Servicing Queue | 2. Waterfall Alloc  | 3. Collections/PTP | 4. Settlement/NOC | 5. 5-Way Recon |
+--------------------+---------------------+--------------------+-------------------+----------------+
```

### Module 1: Servicing Accounts Queue
- Complete tabular inventory of all active, overdue, delinquent, settled, and closed loan servicing accounts.
- Filter by status, DPD bucket, and borrower ID.
- Displays outstanding balance, total recovered, next due date, and quick action buttons to select accounts for operations.

### Module 2: Waterfall Repayment Allocator & Simulator
- Allows operations controllers to trigger deterministic repayment allocations.
- Simulates or processes payments against specific installments with custom charge assessments.
- Renders live execution receipts with itemized 4-leg waterfall breakdowns and pro-rata distributions across all participating co-lenders.

### Module 3: Fair Collections & PTP Management
- Real-time queue of open collection cases filtered by priority (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
- Assign recovery officers to delinquent accounts.
- Record fair practices actions (phone calls, notices, sms reminders).
- Register and monitor borrower Promises-to-Pay (PTP) with date and amount tracking.

### Module 4: Settlement & Digital Closure Certification
- Calculates early prepayment payoff quotes with approved penalty/interest waivers.
- Validates the constraint that prepayment waivers cannot exceed accrued interest.
- Executes full settlement, marking installments as paid and clearing outstanding principal.
- Issues digitally certified No-Objection Certificates (NOC) with cryptographic SHA-256 hashes upon verifying zero remaining balance.

### Module 5: 5-Way Financial Reconciliation History
- Interactive trigger for multi-way reconciliation batches across the 5 core financial sources.
- Displays historic reconciliation batches, balanced status, and itemized discrepancy exceptions.
- Provides operations controllers with instant visibility into ledger drift, subledger mismatches, or outbox sync lag.

### Module 6: Regulatory Compliance & Risk Thresholds
- Real-time monitor displaying the three statutory RBI exposure caps:
  1. **Aggregate Borrower Cap (§6(1)(ii)):** ₹10,00,000 across all P2P platforms.
  2. **Single-Lender per Borrower Cap (§6(2)):** ₹50,000 across all P2P platforms.
  3. **Aggregate Lender Exposure Cap (§6(1)(i)):** ₹50,00,000 across all P2P platforms (CA net worth required above ₹10L).
