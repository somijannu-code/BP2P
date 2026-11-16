# Loan Funding Lifecycle & State Machine
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. End-to-End Loan State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Borrower Origination
    DRAFT --> SUBMITTED: Complete Application Submitted
    SUBMITTED --> IN_UNDERWRITING: Underwriting Engine Triggered
    IN_UNDERWRITING --> APPROVED: 1000-Point Scorecard >= 700
    IN_UNDERWRITING --> MANUAL_REVIEW: Scorecard 600 - 699
    IN_UNDERWRITING --> REJECTED: Scorecard < 600 or Knockout
    
    MANUAL_REVIEW --> APPROVED: Ops Committee Approval
    MANUAL_REVIEW --> REJECTED: Ops Committee Rejection
    
    APPROVED --> APPROVED_FOR_LISTING: Core Loan Entity Initialized
    APPROVED_FOR_LISTING --> LISTED: Published by Ops (BL-XXXX)
    
    LISTED --> FUNDING_IN_PROGRESS: First Lender Commitment
    FUNDING_IN_PROGRESS --> FUNDING_IN_PROGRESS: Subsequent Commitments
    FUNDING_IN_PROGRESS --> PAUSED: Temporary Operations Halt
    PAUSED --> FUNDING_IN_PROGRESS: Ops Resume
    
    FUNDING_IN_PROGRESS --> FULLY_FUNDED: 100% Target Principal Reached
    
    note right of FULLY_FUNDED
        Phase 4 Terminal State:
        Pre-Disbursement Ledger Freeze.
        Zero Live Bank Releases.
    end note
    
    FULLY_FUNDED --> COOLING_OFF: Phase 5 Initiation
    COOLING_OFF --> DISBURSED: Escrow Release
```

---

## 2. State Transition Audit Log

Every transition is tracked in `listing_state_history`:
- `listing_id`: ID of the affected listing.
- `previous_status`: Originating state.
- `new_status`: Destination state.
- `actor_type`: `BORROWER`, `LENDER`, `OPERATIONS`, or `SYSTEM_CRON`.
- `actor_id`: User identifier or automated system worker ID.
- `reason`: Justification note for regulatory traceability.
- `created_at`: Immutable timestamp.

---

## 3. Phase 4 Terminal State Invariant: Pre-Disbursement Lock

When a loan transitions to `FULLY_FUNDED`:
1. The marketplace listing is immediately locked against further commitments (`remaining_principal_paise = 0`).
2. The underlying core loan status is updated to `FULLY_FUNDED`.
3. Lender slices are securely bound in `loan_allocations`.
4. **Strict Pre-Disbursement Freeze:** No live bank disbursement, UPI payout, or trustee escrow release can occur in Phase 4. All live money transfers are deferred to Phase 5.
