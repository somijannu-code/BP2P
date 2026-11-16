# CUSTOMER ONBOARDING ARCHITECTURE & LIFECYCLE MANAGEMENT

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/onboarding/lifecycle.ts` & Schema Migration `007`  
**Status:** **IMPLEMENTED & TESTED (100% PASSING)**  

---

## 1. Architectural Overview & Design Principles

The customer onboarding architecture provides a unified identity foundation for both borrowers and lenders while strictly isolating role-specific regulatory obligations.

### Core Principles
1. **Unified Customer Identity**: Every customer is anchored to a primary row in the `participants` table. Borrower profiles, lender profiles, and business entity profiles reference this root identity.
2. **Progressive Disclosure & Resumability**: Onboarding steps are saved continuously in `draft_payload` (JSONB), enabling users to pause and resume without losing verification state.
3. **Deterministic State Machine**: A 14-state deterministic graph governs customer status. Arbitrary state jumps (e.g. from `CONTACT_VERIFICATION_PENDING` directly to `KYC_VERIFIED`) are strictly blocked by server-side state transition assertions.
4. **Separation of Verification from Authorization**: Submitting documents or initiating verifications never automatically marks a customer as `KYC_VERIFIED`. Transition to active status requires deterministic adapter clearance or independent Maker-Checker dual control.

---

## 2. Customer Lifecycle State Machine

```
                      +-----------------------------+
                      |    REGISTRATION_STARTED     |
                      +-----------------------------+
                                     |
                                     v
                      +-----------------------------+
                      | CONTACT_VERIFICATION_PENDING|
                      +-----------------------------+
                                     |
                                     v
                      +-----------------------------+
                      |      CONTACT_VERIFIED       |
                      +-----------------------------+
                                     |
             +-----------------------+-----------------------+
             |                                               |
             v                                               v
+-------------------------+                     +-------------------------+
|   PROFILE_INCOMPLETE    |                     |       KYC_PENDING       |
+-------------------------+                     +-------------------------+
             |                                               |
             +-----------------------+-----------------------+
                                     |
                                     v
                      +-----------------------------+
                      |       KYC_IN_PROGRESS       |
                      +-----------------------------+
                                     |
         +---------------------------+---------------------------+
         |                           |                           |
         v                           v                           v
+------------------+        +------------------+        +------------------+
|   KYC_VERIFIED   |        |   KYC_REJECTED   |        |   EDD_PENDING    |
+------------------+        +------------------+        +------------------+
         |                           |                           |
         v                           v                           v
+------------------+        +------------------+        +------------------+
|    RESTRICTED    |        |      CLOSED      |        | EDD_IN_PROGRESS  |
|    SUSPENDED     |        |                  |        +------------------+
+------------------+        +------------------+
```

### Detailed State Taxonomy
| State Code | Category | Operational Definition | Permitted Next States |
| :--- | :--- | :--- | :--- |
| `REGISTRATION_STARTED` | Transient | Participant created; initial credentials registered. | `CONTACT_VERIFICATION_PENDING`, `CLOSED` |
| `CONTACT_VERIFICATION_PENDING` | Verification | OTP sent to registered mobile/email. | `CONTACT_VERIFIED`, `REGISTRATION_STARTED`, `CLOSED` |
| `CONTACT_VERIFIED` | Milestone | Mobile and email verified; basic contact established. | `PROFILE_INCOMPLETE`, `KYC_PENDING`, `CLOSED` |
| `PROFILE_INCOMPLETE` | In-Progress | Partial draft saved; awaiting demographic/address data. | `KYC_PENDING`, `CLOSED` |
| `KYC_PENDING` | Ready | Mandatory inputs collected; queued for verification engine. | `KYC_IN_PROGRESS`, `CLOSED` |
| `KYC_IN_PROGRESS` | Engine | Real-time PAN, Bank, Aadhaar, and Screening adapters executing. | `KYC_REVIEW_REQUIRED`, `KYC_VERIFIED`, `KYC_REJECTED`, `EDD_PENDING`, `CLOSED` |
| `KYC_REVIEW_REQUIRED` | Escalation | Name match anomaly or low fuzzy score; assigned to Maker. | `KYC_VERIFIED`, `KYC_REJECTED`, `EDD_PENDING`, `CLOSED` |
| `EDD_PENDING` | AML Trigger | High risk classification or PEP match requires Enhanced Due Diligence. | `EDD_IN_PROGRESS`, `CLOSED` |
| `EDD_IN_PROGRESS` | Investigation | Senior Compliance Officer conducting source-of-wealth evaluation. | `KYC_VERIFIED`, `KYC_REJECTED`, `RESTRICTED`, `CLOSED` |
| `KYC_VERIFIED` | Milestone | Customer fully cleared; core `participants.status` updated to `ACTIVE`. | `RESTRICTED`, `SUSPENDED`, `CLOSED`, `EDD_PENDING` |
| `KYC_REJECTED` | Terminal/Remediation | Failed verification; reapplication allowed after dispute review. | `KYC_PENDING`, `CLOSED` |
| `RESTRICTED` | Risk Action | Account restricted (e.g. withdrawal block due to suspicious alert). | `KYC_VERIFIED`, `SUSPENDED`, `CLOSED` |
| `SUSPENDED` | Sanction | Account suspended for suspected fraud or sanctions hit. | `RESTRICTED`, `CLOSED` |
| `CLOSED` | Terminal | Account formally terminated and closed. | *None* |

---

## 3. Database Schema Implementation (`007_customer_onboarding_kyc_aml_and_compliance.sql`)

The onboarding engine persists application state in `customer_onboarding_applications`:
```sql
CREATE TABLE IF NOT EXISTS customer_onboarding_applications (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    application_type VARCHAR(30) NOT NULL CHECK (application_type IN ('BORROWER_INDIVIDUAL', 'LENDER_INDIVIDUAL', 'BORROWER_BUSINESS')),
    current_stage VARCHAR(30) NOT NULL DEFAULT 'REGISTRATION',
    status VARCHAR(35) NOT NULL DEFAULT 'REGISTRATION_STARTED',
    is_resumable BOOLEAN NOT NULL DEFAULT TRUE,
    draft_payload JSONB DEFAULT '{}'::jsonb,
    kyc_risk_category VARCHAR(10) DEFAULT 'LOW',
    assigned_compliance_officer_id BIGINT,
    rejection_reason_code VARCHAR(50),
    rejection_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);
```

---

## 4. Verification Evidence

- [x] **14 states validated**: Automated unit tests verify all legitimate transitions.
- [x] **Invalid state transitions blocked**: Verified that jumping from `REGISTRATION_STARTED` directly to `KYC_VERIFIED` throws `Invalid Onboarding Transition`.
- [x] **Draft payload persistence verified**: Form delta correctly stored and retrieved from PostgreSQL JSONB column.
- [x] **Participant status sync verified**: Upon reaching `KYC_VERIFIED`, `participants.status` is atomically updated to `ACTIVE`.
