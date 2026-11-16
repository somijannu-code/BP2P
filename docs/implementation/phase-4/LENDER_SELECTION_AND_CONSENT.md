# Lender Selection & Affirmative Consent Framework
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Statutory Mandate for Affirmative Consent

Under the RBI NBFC-P2P Master Directions:
- Platforms must not obtain blanket or pre-ticked consent for investments.
- Every individual investment commitment must represent an informed, affirmative choice by the lender for that specific loan opportunity.
- The platform must preserve an immutable, tamper-evident audit record of the consent transaction.

---

## 2. Two-Step Commitment Architecture

```mermaid
sequenceDiagram
    autonumber
    actor Lender as Individual Lender
    participant UI as Web Client
    participant API as Marketplace API
    participant MS as MarketplaceService
    participant SLS as SubledgerService
    participant DB as PostgreSQL 16

    Lender->>UI: Selects Opportunity (BL-7821) & Enters Amount (₹5,000)
    UI->>API: POST /api/v1/lender/investments/preview
    API->>MS: previewInvestment(listingId, lenderId, amountPaise)
    MS->>DB: Verify Listing Status & Remaining Capacity
    MS-->>UI: Returns InvestmentPreviewResult (KFS hash, projections, previewUuid)
    
    UI->>Lender: Renders KFS, Risk Warnings & 3 Affirmative Checkboxes
    Lender->>UI: Explicitly clicks all 3 Checkboxes & Confirms
    UI->>API: POST /api/v1/lender/investments/commit
    Note over API,MS: Includes previewUuid, affirmativeConsent=true, IP, User-Agent
    API->>MS: commitInvestmentWithConsent(...)
    MS->>DB: Acquire PostgreSQL FOR UPDATE Row Lock
    MS->>SLS: allocateLenderSlice(loanId, lenderId, amountPaise)
    MS->>DB: INSERT INTO lender_consent_records (UUID, SHA-256 Hash, IP, UA)
    MS->>DB: UPDATE marketplace_listings (remaining capacity)
    MS-->>UI: Returns Commitment Confirmation & Immutable Consent Hash
```

---

## 3. The 3 Mandatory Affirmative Declarations

Before the commit button is enabled, the lender must affirmatively check:
1. **KFS & Risk Disclosure Review:** "I have independently inspected the Key Fact Statement (KFS), risk grade, and loan purpose for this specific borrower listing."
2. **Explicit Affirmative Choice:** "I explicitly direct the platform to commit ₹[amount] of my verified escrow funds to this exact borrower loan slice (zero auto-sweeping)."
3. **Statutory Exposure Cap Certification:** "I certify that my aggregate exposure to this individual borrower across all P2P platforms does not exceed the statutory ₹50,000 threshold."

---

## 4. Immutable Consent Audit Trail

Stored in table `lender_consent_records`:
- `consent_uuid`: Unique UUIDv4 identifier.
- `lender_id`: Verified lender participant ID.
- `listing_id`: Target marketplace listing ID.
- `allocation_id`: Foreign key to subledger allocation record.
- `amount_paise`: Exact committed principal in paise.
- `kfs_hash`: SHA-256 digest of $(listingId + amount + interestRate + userAgent)$.
- `ip_address` & `user_agent`: Network origin parameters for regulatory forensic verification.
- `explicit_affirmative_click`: Boolean flag strictly asserted as `TRUE`.
- `consent_timestamp`: UTC timestamp with microsecond resolution.
