# Loan Servicing Lifecycle & State Machine Specification

## 1. Overview

The Loan Servicing Lifecycle defines the finite state machine governing loan servicing accounts from post-disbursement activation through amortisation, delinquency, settlement, and final closure certification.

Every state transition is validated against a strict legal transition matrix and immutably recorded in the `loan_servicing_events` audit table.

---

## 2. Legal State Machine Diagram

```
                 [LOAN SANCTIONED & SIGNED]
                             │
                             ▼
                   +--------------------+
                   | PENDING_ACTIVATION |
                   +--------------------+
                             │ (activateLoanServicing)
                             ▼
                      +--------------+  (Overdue DPD > 0)
       ┌─────────────►|    ACTIVE    |───────────────────┐
       │ (Cured)      +--------------+                   │
       │                     │                           ▼
       │                     │ (EMI Initiated)     +-----------+
       │                     ▼                     |  OVERDUE  |
       │          +-----------------------+        +-----------+
       │          | REPAYMENT_IN_PROGRESS |              │ (DPD > 30)
       │          +-----------------------+              ▼
       │                     │                     +------------+
       └─────────────────────┴────────────────────►| DELINQUENT |
                                                   +------------+
                                                         │
                                                         ▼
                                             +----------------------+
                                             | RECOVERY_IN_PROGRESS |
                                             +----------------------+
                                                         │
                             ┌───────────────────────────┘
                             │ (Full Payoff)
                             ▼
                       +-----------+
                       |  SETTLED  |
                       +-----------+
                             │ (Zero Balance Verified + NOC)
                             ▼
                       +-----------+
                       |  CLOSED   |  ◄── Terminal State
                       +-----------+
```

---

## 3. Legal Transitions Matrix

| From Status | Permitted Target Statuses | Trigger Event |
|---|---|---|
| `PENDING_ACTIVATION` | `ACTIVE`, `CANCELLED` | Verified agreement, schedule generated, disbursal confirmed |
| `ACTIVE` | `REPAYMENT_IN_PROGRESS`, `OVERDUE`, `SETTLED`, `ON_HOLD`, `CLOSED` | Installment due, payment received, or settlement |
| `REPAYMENT_IN_PROGRESS` | `ACTIVE`, `OVERDUE`, `SETTLED`, `ON_HOLD` | Waterfall allocation completion or failed collection |
| `OVERDUE` | `ACTIVE`, `DELINQUENT`, `REPAYMENT_IN_PROGRESS`, `SETTLED`, `ON_HOLD` | Cured via repayment, DPD increment (>30 days), or payoff |
| `DELINQUENT` | `ACTIVE`, `OVERDUE`, `RECOVERY_IN_PROGRESS`, `REPAYMENT_IN_PROGRESS`, `SETTLED`, `ON_HOLD` | Cured via repayment, legal escalation, or payoff |
| `RECOVERY_IN_PROGRESS` | `ACTIVE`, `DELINQUENT`, `SETTLED`, `CLOSED`, `ON_HOLD` | Hard recovery, legal resolution, settlement, write-off |
| `SETTLED` | `CLOSED`, `ON_HOLD` | Issuance of cryptographic No-Objection Certificate (NOC) |
| `ON_HOLD` | `ACTIVE`, `OVERDUE`, `DELINQUENT`, `RECOVERY_IN_PROGRESS`, `SETTLED` | Administrative hold release by risk officer |
| `CLOSED` | *None* | **Terminal State** (Immutable once closed) |
| `CANCELLED` | *None* | **Terminal State** |

---

## 4. Activation Prerequisites

Before a loan servicing account transitions from `PENDING_ACTIVATION` to `ACTIVE`, the following three invariants must be satisfied:

1. **Approved Loan Record:** The loan must exist in `loans` with `status IN ('ACTIVE', 'DISBURSED', 'SANCTIONED')`.
2. **Fully Signed Bilateral Agreement:** A valid agreement must exist in `loan_agreements` with `status === 'FULLY_SIGNED'` and non-null `signed_document_hash`.
3. **Finalized Repayment Schedule:** At least one installment must exist in `repayment_schedules` with valid principal and interest due amounts.

Attempting to activate servicing without satisfying all three preconditions throws an explicit validation error.

---

## 5. Servicing Audit Event Schema

Every transition creates an immutable record in `loan_servicing_events`:

| Column | Type | Description |
|---|---|---|
| `id` | `BIGSERIAL` | Primary Key |
| `loan_id` | `BIGINT` | Target loan foreign key |
| `previous_status` | `VARCHAR(30)` | Previous lifecycle status |
| `new_status` | `VARCHAR(30)` | New lifecycle status |
| `actor_id` | `VARCHAR(50)` | User or automated service ID performing transition |
| `actor_role` | `VARCHAR(50)` | Security role (`SERVICING_ENGINE`, `RISK_OFFICER`, etc.) |
| `reason` | `TEXT` | Human-readable explanation |
| `event_type` | `VARCHAR(50)` | Tagged event category (`ACTIVATION`, `DPD_INCREMENT`, `SETTLEMENT`) |
| `payload_json` | `JSONB` | Contextual event data |
| `created_at` | `TIMESTAMP` | System timestamp (UTC) |

---

## 6. Curing Mechanics

When an account is in `OVERDUE` or `DELINQUENT` status:
1. Allocating a repayment that clears all overdue installments triggers the delinquency recalculation engine.
2. The DPD engine determines that $\text{overdue unpaid installments} = 0$, resetting $\text{current\_dpd} = 0$ and $\text{dpd\_bucket} = \text{'CURRENT'}$.
3. The servicing account status is automatically cured from `OVERDUE` or `DELINQUENT` back to `ACTIVE`.
4. Associated collection cases and promises-to-pay are updated accordingly.
