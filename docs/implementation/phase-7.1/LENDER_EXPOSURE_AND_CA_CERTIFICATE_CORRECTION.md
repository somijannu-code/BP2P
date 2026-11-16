# LENDER EXPOSURE LIMITS & CA CERTIFICATE GOVERNANCE: REGULATORY REMEDIATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/onboarding/lender.ts`, `src/components/onboarding/LenderOnboardingWizard.tsx`, `src/db/migrations/008_regulatory_accuracy_and_compliance_remediation.sql`  
**Governing Regulation:** Reserve Bank of India (NBFC - Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`), Paragraph 26  
**Date:** November 2026  
**Status:** **REMEDIATED & VERIFIED**

---

## 1. Statutory Context & The Regulatory Gap

Paragraph 26 of the RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (`RBI/DOR/2025-26/370`) establishes statutory limits on exposure to protect retail participants from excessive systemic risk:

1. **Overall Platform Exposure Cap:** The aggregate exposure of a lender to all borrowers across all P2P platforms shall not exceed **₹50,00,000 (₹50 Lakhs)** at any point in time.
2. **Single Borrower Exposure Cap:** The total exposure of a lender to the same borrower across all P2P platforms shall not exceed **₹50,000 (₹50 Thousand)**.
3. **CA Certificate Proviso:** Investments of a lender who intends to expose more than **₹10,00,000 (₹10 Lakhs)** across all P2P platforms shall be subject to producing a certificate from a practicing Chartered Accountant (CA) certifying a minimum net worth of **₹50,00,000 (₹50 Lakhs)**.

### The Prior Implementation Defect (Phase 7)
In the initial Phase 7 implementation, a critical legal misconception occurred in `src/lib/onboarding/lender.ts`:
- The engine enforced that if `proposedExposurePaise > 10,00,000 * 100`, a CA certificate was required.
- However, the validation rule evaluated:
  ```typescript
  // INCORRECT (Phase 7):
  if (certificate.certifiedNetWorthPaise < proposedExposurePaise) {
    throw new Error('Certified net worth must exceed proposed exposure');
  }
  ```
- **The Error:** This logic allowed a lender with a CA certificate of ₹15 Lakhs net worth to invest ₹12 Lakhs. This directly violated Paragraph 26! The RBI mandate does **not** state that net worth must simply exceed the exposure; it explicitly states that the CA must certify a net worth of **at least ₹50,00,000 (₹50 Lakhs)** before any exposure above ₹10 Lakhs is permitted.

---

## 2. Remediated Architecture & Algorithmic Rules

### 2.1 The Two-Tier Exposure Threshold Matrix
The remediated implementation establishes the strict statutory two-tier exposure validation ladder:

| Tier | Aggregate Exposure Range | CA Net-Worth Certificate | Minimum Certified Net Worth Required | Hard Regulatory Ceiling |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Retail Standard)** | ₹0 to ₹10,00,000 | **Not Required** | Not Applicable | ₹10,00,000 |
| **Tier 2 (High Net-Worth)** | ₹10,00,001 to ₹50,00,000 | **Mandatory** | **₹50,00,000 (₹50 Lakhs)** | ₹50,00,000 |
| **Prohibited** | Exceeding ₹50,00,000 | **N/A** | N/A | **Strictly Rejected (Non-Waivable)** |

### 2.2 Mathematical Model & paise Representation
All financial computations maintain strict integer representation in paise:
- $\text{THRESHOLD\_CA\_TRIGGER} = 10,00,000 \times 100 = 100,000,000\text{ paise}$.
- $\text{MINIMUM\_CERTIFIED\_NET\_WORTH} = 50,00,000 \times 100 = 500,000,000\text{ paise}$.
- $\text{STATUTORY\_EXPOSURE\_CAP} = 50,00,000 \times 100 = 500,000,000\text{ paise}$.
- $\text{SINGLE\_BORROWER\_CAP} = 50,000 \times 100 = 5,000,000\text{ paise}$.

### 2.3 CA Certificate Verification Standards
To prevent fraudulent or stale documentation, the CA Net-Worth Certificate must fulfill four non-negotiable structural criteria:
1. **ICAI UDIN Validation:** Must possess a valid 18-character alphanumeric Unique Document Identification Number (UDIN) formatted under ICAI standards (`/^[0-9]{2}[0-9]{6}[A-Z0-9]{10}$/i`).
2. **Practicing CA Membership Number:** Must record a valid 5-to-6 digit ICAI membership number.
3. **Temporal Validity:** Certificates expire after 12 months (365 days) from the date of issuance (`ca_cert_issue_date`).
4. **Certified Value:** `ca_certified_net_worth_paise` $\ge 500,000,000$ paise.

---

## 3. Database Schema Changes (Migration 008)

Migration `008_regulatory_accuracy_and_compliance_remediation.sql` updated the `lender_profiles` table to persist CA certification evidence and audit metadata:

```sql
ALTER TABLE lender_profiles
  ADD COLUMN IF NOT EXISTS ca_membership_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS ca_udin VARCHAR(18),
  ADD COLUMN IF NOT EXISTS ca_certified_net_worth_paise BIGINT,
  ADD COLUMN IF NOT EXISTS ca_cert_issue_date DATE,
  ADD COLUMN IF NOT EXISTS ca_cert_expiry_date DATE,
  ADD COLUMN IF NOT EXISTS exposure_verification_evidence JSONB DEFAULT '{}'::jsonb;
```

---

## 4. Cross-Platform Declaration vs Verified On-Platform Exposure

Because India does not yet operate a centralized real-time credit bureau or repository tracking aggregate P2P investments across all RBI-registered NBFC-P2P entities, compliance relies on a hybrid framework:
1. **Verified On-Platform Commitment:** The platform's internal financial ledger precisely calculates active allocations and outstanding principal for the lender on `lendenclub-p2p-platform`.
2. **Cross-Platform Statutory Affirmation:** During onboarding and prior to any exposure increase, the lender executes a legally binding statutory declaration certifying their aggregate exposure across all other P2P platforms in India.
3. **Disclosure & Warning:** The onboarding interface prominently displays:
   > *"Under Paragraph 26 of the RBI NBFC-P2P Directions, 2025, your aggregate exposure across all P2P platforms must not exceed ₹50 Lakhs. Submitting false exposure declarations constitutes a violation of RBI regulations."*

---

## 5. Verification & Test Evidence

The corrected behavior was verified through unit, integration, and UI tests:
- **Test 1:** Exposure of ₹10,00,000 (100,000,000 paise) proceeds without CA certificate prompt.
- **Test 2:** Exposure of ₹10,00,001 (100,000,100 paise) without certificate throws `CA Net-Worth Certificate Mandatory`.
- **Test 3:** Certificate with net worth ₹49,99,999 (499,999,900 paise) is strictly rejected with `CA Certificate Insufficient: Net worth must be >= ₹50,00,000`.
- **Test 4:** Certificate with net worth ₹50,00,000 (500,000,000 paise) and valid UDIN is successfully verified and accepted.
- **Test 5:** Certificate issued 366 days prior is rejected with `CA Certificate Expired: Validity is 12 months`.
- **Test 6:** Aggregate exposure of ₹50,00,001 is rejected with `Statutory Exposure Limit Breach`.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `01_lender_statutory_exposure.png`: Tier 1 vs Tier 2 exposure limits with regulatory citations.
- `02_ca_certificate_workflow.png`: CA certificate input form with UDIN validation, 12-month expiry verification, and cross-platform declaration.
