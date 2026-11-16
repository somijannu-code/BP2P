# Apache Fineract 1.10+ Integration Architecture
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  

---

## 1. Role of Apache Fineract in the P2P Architecture

As decided in the **Phase 3 Architecture Reconciliation Report**, Apache Fineract is utilized as an **institutional banking backplane** rather than the primary transactional ledger for P2P marketplace operations.

### Division of Ownership:
- **Dedicated PostgreSQL Subledger (Local Platform):**
  - Owns participant identity, KYC verification state, and statutory limits.
  - Owns marketplace listings, bidding, and 1-to-N fractional slice allocations.
  - Owns individual lender affirmative consent audit logs.
  - Owns micro-level pro-rata repayment allocation across lenders.
  - Owns the low-latency double-entry participant ledger.
- **Apache Fineract 1.10+ (Banking Core):**
  - Owns the macro general ledger (GL) chart of accounts for statutory regulatory reporting.
  - Owns aggregated portfolio-level loan records and amortization schedules.
  - Serves as the institutional audit trail for third-party NBFC banking partners.

---

## 2. Typed Client Implementation (`src/lib/fineract/client.ts`)

The integration client wraps the Apache Fineract REST API (`/fineract-provider/api/v1`) with full TypeScript typing, error mapping, and security headers.

### Required HTTP Headers
Every request transmitted to Fineract includes:
1. `Fineract-Platform-TenantId: default`: Identifies the tenant schema. Supports multi-tenant institutional partitioning.
2. `Authorization: Basic <base64(username:password)>`: Standard HTTP Basic authentication.
3. `Content-Type: application/json`
4. `X-Correlation-ID: <uuid>`: Distributed tracing identifier preserved across Next.js, Node.js, and Fineract logs.

### Client API Methods
The client exposes four core methods:
- `checkHealth(correlationId?: string)`: Probes `/health` or tenant ping endpoint; returns `FineractResult<boolean>`.
- `createGLAccount(account, correlationId?)`: Creates general ledger accounts (Assets, Liabilities, Equity, Revenue, Expense) inside Fineract.
- `postJournalEntry(entry, correlationId?)`: Transmits balanced debit/credit journal entries to Fineract's accounting API (`/journalentries`).
- `createLoan(loan, correlationId?)`: Creates an aggregated loan contract inside Fineract's loan portfolio module.

---

## 3. Resilience, Timeouts & Fail-Closed Semantics

Financial operations cannot tolerate indeterminate states. If Fineract becomes sluggish or unreachable:
1. **Strict Timeouts:**
   Configurable timeout (default: 5,000 ms). If Fineract does not respond within the deadline, the client aborts the HTTP request via `AbortController`.
2. **Fail-Closed Principle:**
   If a synchronous call to Fineract fails, the platform does not assume success.
3. **Decoupling via Transactional Outbox:**
   To prevent upstream Fineract latency or outages from blocking high-speed marketplace transactions (such as lender investments), all calls to Fineract are buffered through the **Transactional Outbox (`transactional_outbox`)**.
   - The subledger commits the allocation or repayment locally within PostgreSQL in <5 ms.
   - An outbox event is simultaneously committed in the same database transaction.
   - An asynchronous worker dispatches the aggregated posting to Fineract with automatic retries and exponential backoff.

---

## 4. Dual-System Daily Reconciliation

To ensure that the local PostgreSQL subledger and Apache Fineract never drift:
1. **Daily Automated Reconciliation Job:**
   Runs at 23:59 IST after banking cutoff.
2. **Comparison Vectors:**
   - Total Escrow 1 Inflows (Bank UTRs vs Local Ledger vs Fineract GL).
   - Total Escrow 1 Outflows (Disbursements).
   - Total Escrow 2 Inflows (Borrower Repayments).
   - Total Escrow 2 Outflows (Lender Payouts).
   - Aggregate Loan Portfolio Outstanding Balance.
3. **Discrepancy Reporting:**
   Any difference greater than 0 paise generates a critical discrepancy record in `reconciliation_reports` and alerts the compliance and financial operations teams.
