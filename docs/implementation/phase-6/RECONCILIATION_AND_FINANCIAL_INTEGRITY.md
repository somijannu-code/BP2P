# Servicing Multi-Way Financial Reconciliation & Integrity

## 1. Overview

Financial integrity in a P2P lending platform requires continuous mathematical verification across multiple independent ledgers and payment interfaces.

The **Servicing Reconciliation Engine** (`src/lib/servicing/reconciliation.ts`) implements a simultaneous **5-Way Matching Protocol** that reconciles payment receipts, allocation events, double-entry ledger journals, subledger co-lender credits, and Apache Fineract core banking outbox events.

---

## 2. 5-Way Reconciliation Topology

```
                  1. COLLECTION REQUESTS
                  (Escrow Provider Receipts)
                             │
                             ▼
              2. REPAYMENT ALLOCATION EVENTS
                 (Deterministic Waterfall)
                             │
            ┌────────────────┴────────────────┐
            ▼                                 ▼
   3. GENERAL LEDGER                 4. P2P SUBLEDGER
   (Double-Entry Journals)           (Co-Lender Payout Shares)
            │                                 │
            └────────────────┬────────────────┘
                             ▼
                 5. TRANSACTIONAL OUTBOX
               (Apache Fineract Mirror Lag)
```

---

## 3. Reconciliation Verification Checks

### Check 1: Collections vs. Allocation Equality
Verifies that total verified cash received in the ICICI Trustee Escrow Collection account equals the gross volume of allocated payments:
$$\sum \text{Collection Requests (COMPLETED)} \equiv \sum \text{Repayment Allocations (Gross)}$$
- If mismatched $\to$ flags exception `ALLOCATION_MISMATCH`.

### Check 2: Allocation vs. Subledger Co-Lender Shares
Verifies that allocated principal and interest are fully distributed to co-lenders with zero loss or leakage:
$$\sum (\text{Allocated Principal} + \text{Allocated Interest}) \equiv \sum (\text{Lender Principal Share} + \text{Lender Interest Share})$$
- If mismatched $\to$ flags exception `LEDGER_SUBLEDGER_MISMATCH`.

### Check 3: Duplicate Transaction ID Check
Scans for duplicate bank transaction identifiers (`provider_transaction_id`) across all allocation records:
$$\text{Count}(\text{provider\_transaction\_id}) \le 1$$
- If duplicate found $\to$ flags exception `DUPLICATE_PAYMENT`.

### Check 4: Core Banking Outbox Queue Lag
Monitors the pending event count in `transactional_outbox`:
$$\text{Count}(\text{status} = \text{'PENDING'} \land \text{event\_type} \sim \text{'SERVICING\_*'}) \le 50$$
- If lag exceeds 50 events $\to$ flags exception `FINERACT_OUTBOX_LAG`.

---

## 4. Reconciliation Schema & Audit Tables

### 4.1 Reconciliation Batches (`servicing_reconciliation_batches`)
```sql
CREATE TABLE servicing_reconciliation_batches (
    id BIGSERIAL PRIMARY KEY,
    batch_uuid VARCHAR(36) NOT NULL UNIQUE,
    reconciliation_date DATE NOT NULL,
    total_collections_verified_paise BIGINT NOT NULL DEFAULT 0,
    total_allocated_principal_paise BIGINT NOT NULL DEFAULT 0,
    total_allocated_interest_paise BIGINT NOT NULL DEFAULT 0,
    total_lender_disbursed_paise BIGINT NOT NULL DEFAULT 0,
    is_5way_balanced BOOLEAN NOT NULL DEFAULT TRUE,
    discrepancy_count INT NOT NULL DEFAULT 0,
    status VARCHAR(25) NOT NULL DEFAULT 'BALANCED'
        CHECK (status IN ('BALANCED', 'DISCREPANCY_FLAGGED', 'APPROVED_BY_OPS')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

### 4.2 Reconciliation Exceptions (`servicing_reconciliation_exceptions`)
```sql
CREATE TABLE servicing_reconciliation_exceptions (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES servicing_reconciliation_batches(id),
    exception_type VARCHAR(30) NOT NULL
        CHECK (exception_type IN (
            'ALLOCATION_MISMATCH',
            'LEDGER_SUBLEDGER_MISMATCH',
            'DUPLICATE_PAYMENT',
            'ORPHAN_ALLOCATION',
            'FINERACT_OUTBOX_LAG'
        )),
    reference_id VARCHAR(100) NOT NULL,
    expected_amount_paise BIGINT,
    actual_amount_paise BIGINT,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```
