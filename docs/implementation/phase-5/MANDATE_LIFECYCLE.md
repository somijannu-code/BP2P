# eNACH & UPI Autopay Mandate Lifecycle

**Module:** `src/lib/repayment/mandate.ts`  
**Table:** `collection_mandates`  
**Governing Body:** National Payments Corporation of India (NPCI)  

---

## 1. Mandate Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Mandate Details Captured
    DRAFT --> PENDING_VERIFICATION: Registered with NPCI Sponsor Bank
    PENDING_VERIFICATION --> ACTIVE: Borrower Authenticated (Netbanking / OTP / Debit Card) & UMRN Assigned
    PENDING_VERIFICATION --> FAILED: Bank Rejection / Authentication Failure
    ACTIVE --> PAUSED: Borrower Restructuring / Moratorium
    PAUSED --> ACTIVE: Resumed Normal Repayment
    ACTIVE --> REVOKED: Borrower Mandate Cancellation
    ACTIVE --> EXPIRED: Mandate End Date Reached (e.g. 5 Years)
    ACTIVE --> [*]: Loan Closed & Settled
```

---

## 2. Unique Mandate Reference Number (UMRN)

Upon successful authentication with the borrower's destination bank through NPCI's clearing house:
- NPCI assigns a globally unique 20-character alphanumeric **Unique Mandate Reference Number (UMRN)**.
- The UMRN is recorded in `collection_mandates.umrn` and must accompany all subsequent automated debit presentation files.
- The mandate maximum amount (`max_amount_paise`) enforces a hard debit cap (typically $\ge 2\times \text{EMI}$) to prevent unauthorized debit overruns.
