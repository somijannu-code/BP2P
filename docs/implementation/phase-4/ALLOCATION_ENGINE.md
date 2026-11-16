# Allocation Engine & Concurrency Protection
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Concurrency Challenge in Model A

In a manual marketplace, high-yield or prime Grade A loans frequently experience concurrent investment requests from multiple lenders at the exact same millisecond.

Without strict dual-fencing concurrency protection, race conditions can cause:
1. **Over-funding:** Total commitments exceeding the sanctioned principal of the loan.
2. **Cap Breaches:** Multiple concurrent commitments from one lender exceeding the ₹50,000 single-borrower statutory ceiling.
3. **Ghost Allocations:** Committing funds that exceed the lender's available escrow float balance.

---

## 2. Dual-Layer Fencing Architecture

To guarantee absolute transactional integrity, `MarketplaceService.commitInvestmentWithConsent` enforces a dual-layer fence:

```mermaid
flowchart TD
    Req[Incoming Investment Commitment Request] --> L1{Layer 1: Redis Redlock Distributed Mutex}
    
    L1 -->|Acquire Lock: lock:marketplace:listing:id| L2[Enter Critical Execution Block]
    L1 -->|Lock Busy| RETRY[Retry with Exponential Backoff or Fail Fast]
    
    L2 --> TX[Begin PostgreSQL Transaction]
    TX --> RLOCK[SELECT * FROM marketplace_listings WHERE id = ... FOR UPDATE]
    
    RLOCK --> VAL{Validate Remaining Capacity >= Request}
    VAL -->|False| RB[Rollback & Throw Over-funding Error]
    VAL -->|True| ALLOC[P2PSubledgerService.allocateLenderSlice]
    
    ALLOC --> CONS[Insert Immutable Consent Record]
    CONS --> UPD[Update Listing Remaining Principal & Status]
    UPD --> CMT[Commit PostgreSQL Transaction]
    CMT --> REL[Release Redis Redlock Mutex]
```

### Layer 1: Redis Distributed Mutex (Redlock)
- Prevents redundant cross-node contention across application server instances.
- Lock key format: `lock:marketplace:listing:{listingId}`.
- Configured TTL: 5,000 ms with auto-release safety.

### Layer 2: PostgreSQL Pessimistic Row Lock (`FOR UPDATE`)
- Evaluated inside the transactional boundary.
- Guarantees that even if two requests enter the database concurrently, one is serialized after the other, reading the decremented `remaining_principal_paise`.
- The database CHECK constraint `chk_loan_funding_bound` on `loans` provides a final hardware-level invariant check (`funded_amount_paise <= principal_amount_paise`).

---

## 3. Atomic Subledger Integration

Upon verifying remaining capacity, the service invokes `P2PSubledgerService.allocateLenderSlice`:
1. Validates that the lender has sufficient unallocated escrow float.
2. Asserts that the lender's total allocation to this borrower does not exceed ₹50,000.
3. Inserts a record into `loan_allocations` with status `APPROVED_BY_LENDER`.
4. Decrements `lender_profiles.unallocated_escrow_float_paise` and increments `active_platform_investments_paise`.
5. Emits an immutable event to `transactional_outbox`.
