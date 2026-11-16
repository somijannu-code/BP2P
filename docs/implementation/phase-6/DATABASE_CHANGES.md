# Database Changes: Migration 006 Specification

## 1. Overview

Migration 006 (`src/db/migrations/006_loan_servicing_delinquency_and_collections.sql`) extends the PostgreSQL 16 schema with dedicated, high-performance servicing, allocation, delinquency, collections, settlement, and multi-way reconciliation tables.

It maintains full backward compatibility with core tables from Migrations 001 through 005.

---

## 2. Inventory of Tables Created

| Table Name | Purpose | Primary Key | Foreign Keys |
|---|---|---|---|
| `loan_servicing_accounts` | Core servicing state machine and cumulative balances | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)` |
| `loan_servicing_events` | Immutable transition audit trail | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)` |
| `repayment_allocation_events` | Itemized 4-leg waterfall payment allocations | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)`, `installment_id` $\to$ `repayment_schedules(id)` |
| `delinquency_history` | Daily DPD and asset classification snapshots | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)` |
| `collection_cases` | Fair practices case management records | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)`, `borrower_id` $\to$ `borrower_profiles(participant_id)` |
| `collection_case_actions` | Chronological log of contacts and notices | `id` (BIGSERIAL) | `case_id` $\to$ `collection_cases(id)` |
| `promise_to_pay_records` | Borrower repayment commitments and status | `id` (BIGSERIAL) | `case_id` $\to$ `collection_cases(id)`, `loan_id` $\to$ `loans(id)` |
| `loan_settlement_quotes` | Early payoff quotes with approved waivers | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)` |
| `loan_closure_records` | Formal loan closure and digital NOC certificate hashes | `id` (BIGSERIAL) | `loan_id` $\to$ `loans(id)` |
| `servicing_reconciliation_batches` | Daily 5-way reconciliation summaries | `id` (BIGSERIAL) | None |
| `servicing_reconciliation_exceptions` | Itemized financial reconciliation discrepancies | `id` (BIGSERIAL) | `batch_id` $\to$ `servicing_reconciliation_batches(id)` |

---

## 3. Database Constraints & Integrity Rules

### 3.1 Waterfall Balance CHECK Constraint
```sql
CONSTRAINT chk_allocation_sum CHECK (
    allocated_charges_paise + allocated_interest_paise + 
    allocated_principal_paise + unallocated_remainder_paise = payment_amount_paise
)
```
Guarantees at the database level that no paise can be created or destroyed during allocation.

### 3.2 Settlement Quote Calculation CHECK Constraint
```sql
CONSTRAINT chk_quote_calc CHECK (
    total_settlement_paise = principal_balance_paise + interest_accrued_paise - prepayment_waiver_paise
)
```
Guarantees mathematical integrity of payoff quotes.

### 3.3 Idempotent Delinquency Snapshot UNIQUE Constraint
```sql
CONSTRAINT uq_loan_delinquency_date UNIQUE (loan_id, recalculated_date)
```
Guarantees that daily batch runs on the same date update existing snapshots rather than inserting duplicates.

---

## 4. Performance Indexes

```sql
CREATE INDEX idx_loan_servicing_status ON loan_servicing_accounts(status);
CREATE INDEX idx_loan_servicing_dpd ON loan_servicing_accounts(current_dpd, dpd_bucket);
CREATE INDEX idx_loan_servicing_due_date ON loan_servicing_accounts(next_installment_due_date);
CREATE INDEX idx_repayment_allocations_loan ON repayment_allocation_events(loan_id);
CREATE INDEX idx_delinquency_history_loan ON delinquency_history(loan_id, recalculated_date);
CREATE INDEX idx_collection_cases_status ON collection_cases(status, priority);
CREATE INDEX idx_collection_case_actions_case ON collection_case_actions(case_id);
CREATE INDEX idx_ptp_case ON promise_to_pay_records(case_id, status);
```
