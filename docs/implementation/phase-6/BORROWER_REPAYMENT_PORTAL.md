# Borrower Repayment & Servicing Portal

## 1. Overview

The **Borrower Repayment Portal** (`src/components/borrower/BorrowerRepaymentPortal.tsx`) provides borrowers with a transparent, self-service interface to track active loan amortisation, view upcoming dues, make repayments, request early payoff quotes, submit Promises-to-Pay, and download certified No-Objection Certificates (NOC).

---

## 2. UI/UX Architecture & Layout

The portal conforms to the institutional design system (slate-900 / navy-900 / brand-500) and consists of the following sections:

### 2.1 Servicing Account Header & Sandbox Badge
- Displays the unique loan servicing account number (`LDC-SRV-XXXX`).
- Transparently labels the environment as `SANDBOX SERVICING` with an explanation of escrow-routed payments.

### 2.2 Primary KPI Row
1. **Outstanding Principal:** Displays the remaining principal balance in ₹ format (excluding future unaccrued interest).
2. **Delinquency Status:** Dynamic badge displaying the active DPD bucket (`CURRENT`, `SMA_0`, `SMA_1`, `SMA_2`, `NPA_PROXY`) with elapsed overdue days.
3. **Next Installment:** Amount due and scheduled calendar due date.
4. **Total Repaid So Far:** Cumulative breakdown of principal amortised and interest paid to date.

### 2.3 Itemized Repayment Schedule
- Chronological table rendering all installments across the loan tenure.
- Displays:
  - Installment sequence number
  - Calendar due date
  - Principal due vs paid
  - Interest due vs paid
  - Total monthly installment
  - Status badge (`PAID`, `OVERDUE`, `PENDING`)

### 2.4 Waterfall Repayment Modal
- Allows borrowers to simulate repayments against their scheduled installment.
- Displays an instant, itemized **Waterfall Allocation Receipt** breaking down the payment into:
  1. Overdue charges cleared
  2. Interest paid
  3. Principal amortised
  4. Balance remaining

### 2.5 Early Payoff & Prepayment Quote Modal
- Fetches a formal settlement quote from `/api/v1/servicing/loans/[id]/settlement`.
- Displays outstanding principal, accrued interest, approved waivers, and total payoff figure valid for 7 days.
- Allows immediate liquidation of the loan balance.

### 2.6 Promise to Pay (PTP) Self-Service
- Visible when the loan has non-zero DPD.
- Enables the borrower to enter a promised repayment date and amount, automatically notifying the operations team and halting aggressive collections outreach.

### 2.7 Digital No-Objection Certificate (NOC) Viewer
- Renders when the loan transitions to `CLOSED`.
- Displays the official certificate reference ID, borrower metadata, closure date, and the 64-character SHA-256 cryptographic signature.
