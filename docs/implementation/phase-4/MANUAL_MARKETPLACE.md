# Manual P2P Marketplace (Model A Discovery & Controls)
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Operating Model A Specification

Model A establishes a manual, discovery-driven peer-to-peer marketplace. It stands in direct contrast to algorithmic auto-invest models:

```mermaid
flowchart LR
    A[Approved Loan] -->|Ops Approval| B[Marketplace Listing BL-XXXX]
    B -->|Browse & Filter| C[Lender Discovery]
    C -->|Inspect KFS| D[Investment Preview]
    D -->|Affirmative Consent| E[Slice Commitment]
    E -->|Dual-Fenced Lock| F[P2P Subledger Allocation]
    F -->|100% Target Reached| G[Listing FULLY_FUNDED]
```

### Core Invariants of Model A:
1. **Manual Discovery:** Lenders must browse and review individual borrower loan cards.
2. **Zero Algorithmic Sweeping:** The platform never automatically commits, sweeps, or allocates lender escrow funds to loans without an affirmative click for that specific loan listing.
3. **Borrower Anonymity:** In accordance with P2P directions and privacy regulations, borrower identities are anonymized with unique pseudonymous identifiers (`BL-XXXX`). Zero real names, phone numbers, email addresses, or full Aadhaar/PAN details are exposed to prospective lenders.
4. **Operations Gating:** Only authorized operations personnel can publish an approved loan to the active marketplace.

---

## 2. Listing Operations & Management

The operational lifecycle of a marketplace listing is governed by the state machine in `marketplace_listings`:
- `ACTIVE`: Published and open for lender discovery and investment commitments.
- `FUNDING_IN_PROGRESS`: Has received one or more partial lender commitments but has remaining capacity.
- `PAUSED`: Temporarily frozen by operations (e.g. for re-verification). Cannot accept new commitments.
- `FULLY_FUNDED`: 100% committed ($Remaining Principal = 0$). Automatically locked against any further investment.
- `CLOSED`: Terminated after expiration or cancelled by operations.

### Listing Controls in Operations Console:
- `PUBLISH`: Transitions loan from `APPROVED_FOR_LISTING` to `LISTED` and creates active marketplace entry.
- `PAUSE`: Freezes active listing with mandatory operational audit note.
- `RESUME`: Restores paused listing to active discovery.
- `CANCEL`: Closes listing and cancels unfulfilled loan.
