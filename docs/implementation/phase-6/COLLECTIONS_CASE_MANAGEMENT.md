# Fair Practices Collections & Promise-to-Pay (PTP) Management

## 1. Regulatory Framework & Fair Practices Code

Collections operations on the LenDenClub platform strictly adhere to the **Reserve Bank of India (RBI) Fair Practices Code for NBFCs**, the **RBI Guidelines on Digital Lending (2022)**, and the **NBFC-P2P Master Directions**.

The platform enforces ethical, transparent, and non-coercive recovery mechanisms.

### Core Ethical Guarantees:
1. **Permitted Contact Window:** Borrowers may only be contacted between **08:00 AM and 07:00 PM IST**. Automated or manual contact outside these hours is strictly blocked.
2. **Zero Harassment Policy:** Prohibits abusive language, persistent calling, physical intimidation, or threats of extra-legal action.
3. **Strict Privacy Protection:** Collections personnel and automated notifications are strictly prohibited from contacting borrower relatives, friends, or contacts from phonebooks. Third-party disclosure of delinquency is a non-negotiable compliance violation.
4. **Mandatory Identification:** Recovery officers must identify themselves and disclose the platform name (LenDenClub) and the specific loan account number.
5. **Grievance Redressal:** If a borrower registers a dispute, the case transitions to `DISPUTED` and all active collections contacts pause pending internal review.

---

## 2. Collections Case Lifecycle

```
[DELINQUENCY DETECTED (DPD > 0)]
               │
               ▼
           +--------+
           |  OPEN  |  (Priority set by DPD: LOW / MEDIUM / HIGH / CRITICAL)
           +--------+
               │
               ▼ (Officer Assigned)
         +----------+
         | ASSIGNED |
         +----------+
               │
               ├───────────────────────────────────────────────┐
               ▼ (Contact Attempted via SMS/Email/Phone)       ▼ (Dispute Filed)
      +-------------------+                             +----------+
      | CONTACT_ATTEMPTED |                             | DISPUTED |
      +-------------------+                             +----------+
               │                                               │
               ▼ (Borrower Commits Date & Amount)              │ (Internal Review)
      +-------------------+                                    │
      |  PROMISE_TO_PAY   |                                    │
      +-------------------+                                    │
               │                                               │
               ├─────────────────────────┐                     │
               ▼ (Payment Received)      ▼ (PTP Expired)       │
         +----------+              +-----------+               │
         | RESOLVED |              | ESCALATED |◄──────────────┘
         +----------+              +-----------+
               │                         │
               ▼                         ▼
         +----------+              +-----------+
         |  CLOSED  |              | RECOVERY  |
         +----------+              +-----------+
```

---

## 3. Promise-to-Pay (PTP) Management

When a borrower commits to repay an overdue amount by a specific date, a formal PTP record is created in `promise_to_pay_records`:

```sql
CREATE TABLE promise_to_pay_records (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT NOT NULL REFERENCES collection_cases(id),
    loan_id BIGINT NOT NULL REFERENCES loans(id),
    promised_amount_paise BIGINT NOT NULL CHECK (promised_amount_paise > 0),
    promised_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'HONORED', 'BROKEN', 'CANCELLED')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

### PTP State Transitions:
- `PENDING`: Commitment active; next follow-up date is synchronized to the promised date.
- `HONORED`: Repayment received on or before the promised date matching or exceeding the promised amount.
- `BROKEN`: Promised date passed without corresponding repayment; case escalates in priority.
- `CANCELLED`: Commitment superseded by loan restructuring or settlement quote.

---

## 4. Financial Non-Mutability Invariant

> [!IMPORTANT]
> **Staff Cannot Alter Financial Balances via Collections Cases.**
> Collections recovery staff and operations agents have zero authority to modify, discount, forgive, or write down loan balances directly in the collections module.
> 
> All financial movements, fee waivers, or balance liquidations must proceed exclusively through the formal `RepaymentAllocationService` or the `LoanSettlementService` with maker-checker approvals.
