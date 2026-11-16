# BUSINESS CUSTOMER KYC & BENEFICIAL OWNERSHIP ARCHITECTURE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/kyc/business.ts` & Migration `007`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Context: PMLA Rule 9(3) (2023 Amendments)

Under Section 12 of the Prevention of Money-laundering Act, 2002 (PMLA) read with Rule 9(3) of the PML (Maintenance of Records) Rules, 2005 (as amended by Ministry of Finance Notification G.S.R. 175(E) dated March 7, 2023):
- **Statutory Beneficial Ownership Thresholds**:
  1. **Companies**: Natural person(s) who, whether acting alone or together, exercise control or have ownership/entitlement to more than **10%** of shares, capital, or profits of the company.
  2. **Partnership Firms & LLPs**: Natural person(s) who, whether acting alone or together, have ownership/entitlement to more than **10%** of capital or profits of the partnership.
  3. **Unincorporated Associations / Body of Individuals**: Natural person(s) who have ownership/entitlement to more than **15%** of property, capital, or profits.
  4. **Trusts**: Author of the trust, the trustee, and beneficiaries with **10%** or more interest in the trust.

---

## 2. Beneficial Ownership Evaluation Engine

```mermaid
flowchart TD
    B1[Business Entity Registered] --> B2[Capture Constitution & CIN/GSTIN/PAN]
    B2 --> B3[Capture Natural Beneficial Owners >= 10%]
    B3 --> B4{Total Declared Ownership <= 100%?}
    B4 -- No --> REJ[Invariant Breach: Exceeds 100% Ownership]
    B4 -- Yes --> B5{All Beneficial Owners KYC Verified?}
    B5 -- No --> BLK[Block Loan Approval: Unverified Beneficial Owners]
    B5 -- Yes --> B6{Any PEP Flagged?}
    B6 -- Yes --> EDD[Mandatory EDD & Maker-Checker Escalation]
    B6 -- No --> APR[Compliance Approval: Entity Cleared]
```

### Invariants Enforced by `BusinessKycService`
1. **Natural Person Invariant**: Beneficial owners must be natural living persons (ultimate individual owners), not intermediate holding companies.
2. **Arithmetic Invariant**:
   $$\sum_{i=1}^{K} \text{OwnershipBps}_i \le 10,000 \text{ bps} \quad (100.00\%)$$
3. **Verification Invariant**: A business loan application cannot transition to `APPROVED` or `LISTED` while any beneficial owner with $\ge 10\%$ ownership has pending or rejected KYC.

---

## 3. Database Schema Implementation (`007_customer_onboarding_kyc_aml_and_compliance.sql`)

```sql
CREATE TABLE IF NOT EXISTS business_entities (
    id BIGSERIAL PRIMARY KEY,
    borrower_participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    legal_business_name VARCHAR(255) NOT NULL,
    trade_name VARCHAR(255),
    constitution_type VARCHAR(40) NOT NULL CHECK (
        constitution_type IN ('SOLE_PROPRIETORSHIP', 'PARTNERSHIP_FIRM', 'LLP', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'TRUST_SOCIETY')
    ),
    cin_or_llpin VARCHAR(50),
    gstin VARCHAR(15),
    business_pan_masked VARCHAR(10) NOT NULL,
    date_of_incorporation DATE NOT NULL,
    nature_of_business VARCHAR(100) NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS beneficial_owners (
    id BIGSERIAL PRIMARY KEY,
    business_entity_id BIGINT NOT NULL REFERENCES business_entities(id) ON DELETE CASCADE,
    full_legal_name VARCHAR(200) NOT NULL,
    pan_masked VARCHAR(10) NOT NULL,
    aadhaar_masked VARCHAR(14) NOT NULL, -- UIDAI Masked only (XXXX-XXXX-1234)
    ownership_percentage_bps INT NOT NULL CHECK (ownership_percentage_bps BETWEEN 0 AND 10000),
    voting_rights_percentage_bps INT NOT NULL CHECK (voting_rights_percentage_bps BETWEEN 0 AND 10000),
    is_controlling_person BOOLEAN NOT NULL DEFAULT FALSE,
    is_pep BOOLEAN NOT NULL DEFAULT FALSE,
    kyc_verification_status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (kyc_verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

---

## 4. Verification Evidence

- [x] **PMLA Rule 9(3) 10% threshold verified**: Automated test in `tests/phase7-onboarding-and-compliance.test.ts` (Suite 3.2).
- [x] **Multi-owner registration verified**: 60% and 40% equity split evaluated cleanly in Suite 3.3–3.4.
- [x] **Completeness validation verified**: Unverified beneficial owners or missing declarations trigger explicit blocking reasons.
- [x] **Zero raw Aadhaar storage**: Beneficial owner Aadhaar stored strictly as `XXXX-XXXX-1234`.
