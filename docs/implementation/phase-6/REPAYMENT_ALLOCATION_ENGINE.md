# Repayment Allocation & Waterfall Engine Specification

## 1. Overview

The Repayment Allocation Engine executes deterministic financial allocations of borrower repayments in strict conformance with RBI NBFC-P2P Directions, Model A rules, and Indian accounting standards.

All calculations are performed using 64-bit integer paise (`BigInt`) to completely eliminate floating-point rounding errors and fractional paise drift.

---

## 2. Strict 4-Leg Waterfall Rules

When a verified payment is processed against an active loan, funds are allocated sequentially across four contractual priority legs:

```
[INCOMING PAYMENT: P paise]
             │
             ▼
   Leg 1: Permitted Charges
   allocatedCharges = min(P, chargesDue)
   remainingAfterCharges = P - allocatedCharges
             │
             ▼
   Leg 2: Accrued Interest
   allocatedInterest = min(remainingAfterCharges, interestDue)
   remainingAfterInterest = remainingAfterCharges - allocatedInterest
             │
             ▼
   Leg 3: Principal Amortisation
   allocatedPrincipal = min(remainingAfterInterest, principalDue)
   unallocatedRemainder = remainingAfterInterest - allocatedPrincipal
             │
             ▼
   Leg 4: Unallocated Remainder
   (Held in escrow collection for next installment or refund)
```

### Mathematical Invariant
At all times, across every allocation event, the sum of the four legs must strictly equal the incoming payment amount:
$$\text{allocated\_charges} + \text{allocated\_interest} + \text{allocated\_principal} + \text{unallocated\_remainder} \equiv \text{payment\_amount}$$

This invariant is verified at the runtime code layer and strictly enforced at the database layer via PostgreSQL table constraint:
```sql
CONSTRAINT chk_allocation_sum CHECK (
    allocated_charges_paise + allocated_interest_paise + 
    allocated_principal_paise + unallocated_remainder_paise = payment_amount_paise
)
```

---

## 3. Pro-Rata Co-Lender Distribution

Under Model A, loans are funded by peer lenders who explicitly committed capital up to the statutory limit of ₹50,000 per lender. When a repayment is allocated, collected principal and interest are distributed pro-rata across all participating lenders.

### Distribution Formula
For each lender $i$ with committed slice $S_i$ out of total sanctioned principal $P_{\text{total}}$:

$$\text{Share Ratio}_i = \frac{S_i}{P_{\text{total}}}$$

$$\text{Principal Share}_i = \left\lfloor \text{allocated\_principal} \times \text{Share Ratio}_i \right\rfloor$$

$$\text{Interest Share}_i = \left\lfloor \text{allocated\_interest} \times \text{Share Ratio}_i \right\rfloor$$

### Remainder Absorption (Zero Drift Guarantee)
To prevent rounding drift across multiple lenders, the final lender in the syndicate absorbs any fractional paise remainder:
$$\text{Principal Share}_{\text{last}} = \text{allocated\_principal} - \sum_{i=1}^{N-1} \text{Principal Share}_i$$
$$\text{Interest Share}_{\text{last}} = \text{allocated\_interest} - \sum_{i=1}^{N-1} \text{Interest Share}_i$$

---

## 4. Immutable Allocation Event Schema

Every execution creates an immutable record in `repayment_allocation_events`:

```sql
CREATE TABLE repayment_allocation_events (
    id BIGSERIAL PRIMARY KEY,
    allocation_uuid VARCHAR(36) NOT NULL UNIQUE,
    loan_id BIGINT NOT NULL REFERENCES loans(id),
    installment_id BIGINT REFERENCES repayment_schedules(id),
    provider_transaction_id VARCHAR(100),
    payment_amount_paise BIGINT NOT NULL CHECK (payment_amount_paise > 0),
    allocated_charges_paise BIGINT NOT NULL DEFAULT 0,
    allocated_interest_paise BIGINT NOT NULL DEFAULT 0,
    allocated_principal_paise BIGINT NOT NULL DEFAULT 0,
    unallocated_remainder_paise BIGINT NOT NULL DEFAULT 0,
    balance_before_paise BIGINT NOT NULL,
    balance_after_paise BIGINT NOT NULL,
    waterfall_rule_version VARCHAR(20) NOT NULL DEFAULT 'WATERFALL_V1',
    ledger_journal_id BIGINT,
    is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
    reversal_allocation_id BIGINT REFERENCES repayment_allocation_events(id),
    allocated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

---

## 5. Non-Mutating Reversals (`reverseAllocation`)

In case of duplicate payment refunds, disputed transactions, or banking chargebacks:
1. The historical allocation event is **never mutated or deleted**.
2. Its flag is updated to `is_reversed = TRUE`.
3. An inverse compensatory journal entry is posted to the General Ledger.
4. The loan servicing account's outstanding principal balance and cumulative totals are restored.
5. The associated repayment schedule installment status is restored to `OVERDUE`.
6. Subledger allocations are reversed.
7. An audit event `ALLOCATION_REVERSED` is logged in `loan_servicing_events`.
