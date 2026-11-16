# BORROWER ONBOARDING & KYC WORKFLOW SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/onboarding/borrower.ts` & `BorrowerOnboardingWizard.tsx`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Regulatory Context & Statutory Mandates

The borrower onboarding workflow is designed to fulfill:
- **RBI NBFC-P2P Directions 2025 §6(1)(ii)**: Statutory aggregate exposure cap of **₹10,00,000 (100,000,000 paise)** across all P2P platforms.
- **RBI KYC Directions 2025 §15**: Mandatory Customer Identification Procedure (CIP), Officially Valid Document (OVD) collection, and PAN verification.
- **Digital Lending Guidelines 2022 §5**: Bank account ownership verification via penny drop prior to any loan disbursal.
- **DPDP Act 2023 §6**: Unbundled, purpose-specific consent capture.

---

## 2. Step-by-Step Borrower Onboarding Journey

```mermaid
flowchart TD
    S1[Step 1: Contact & Demographics] --> S2[Step 2: Address & OVD]
    S2 --> S3[Step 3: Identity & Bank Verification]
    S3 --> S4[Step 4: DPDP Purpose-Specific Consents]
    S4 --> S5[Step 5: Automated AML & Risk Evaluation]
    S5 --> S6{Screening Alert or High Risk?}
    S6 -- Yes --> ESC[Transition: KYC_REVIEW_REQUIRED / EDD_PENDING]
    S6 -- No --> VER[Transition: KYC_VERIFIED]
    VER --> ACT[Activate Participant & Enable Origination]
```

### Stage 1: Demographics & Financial Coordinates
- Collects: Legal Name, Date of Birth, Gender, Occupation (`SALARIED`, `SELF_EMPLOYED_PROFESSIONAL`, `BUSINESS_OWNER`), Annual Income in Paise, Source of Funds.
- Politically Exposed Person (PEP) Affirmative Declaration: Customer must declare whether they or immediate family members hold senior public or government offices.

### Stage 2: Address Corroboration (OVD)
- Captures: Current residential address, city, state, pincode, country (`INDIA`).
- Backed by Officially Valid Documents: Passport, Driving License, Voter ID, or Digilocker Masked Aadhaar.

### Stage 3: PAN & Disbursal Bank Verification
- **PAN Verification**: Real-time validation of 10-character PAN syntax and NSDL issuing authority check via `PanVerificationAdapter`.
- **Bank Penny-Drop**: Verification of account number, IFSC code, and fuzzy name match ($\ge 70\%$) via `BankAccountVerificationAdapter`.
- **UIDAI Security Invariant**: Zero raw 12-digit Aadhaar stored; only masked representation (`XXXX-XXXX-1234`) and SHA-256 XML hash persisted.

### Stage 4: Purpose-Specific Consent Capture (DPDP Act 2023)
The borrower must affirmatively grant individual consents:
1. `TERMS_OF_SERVICE`: Platform operating agreement.
2. `PRIVACY_POLICY`: DPDP Act 2023 data processing notice.
3. `KYC_PROCESSING`: Customer identification procedure consent.
4. `PAN_VERIFICATION`: NSDL verification authorization.
5. `BANK_VERIFICATION`: Penny drop authorization.
6. `BUREAU_INQUIRY`: Credit information pull consent (CICRA 2005).
7. `MARKETPLACE_ANONYMOUS_LISTING`: Consent to list anonymized credit profile in Model A marketplace.

### Stage 5: Automated Screening & Risk Classification
- Automated sanctions screening against UN 1267/1988/1718 and MHA UAPA lists.
- PEP screening and customer risk scoring (Low, Medium, High).
- If risk score $\ge 70$ or screening match detected, case routes to Maker-Checker queue (`KYC_REVIEW_REQUIRED`).
- If clean, status transitions to `KYC_VERIFIED`.

---

## 3. Statutory Cap Enforcement Matrix

```typescript
// Enforce Statutory Aggregate Borrower Cap across all platforms: Max ₹10,00,000
const STATUTORY_MAX_BORROWER_CAP_PAISE = 100000000n; // 100 Million Paise

if (requestedAmountPaise > STATUTORY_MAX_BORROWER_CAP_PAISE) {
  throw new Error(
    `Statutory Cap Breach: RBI NBFC-P2P Directions cap aggregate borrower exposure across all P2P platforms at ₹10,00,000.`
  );
}
```

---

## 4. Verification Status

- [x] **End-to-End automated test**: Passed in `tests/phase7-onboarding-and-compliance.test.ts` (Suite 9.1).
- [x] **Zero raw Aadhaar verified**: Only `XXXX-XXXX-1234` stored.
- [x] **UI Wizard verified**: High-resolution screenshot captured in `01_borrower_onboarding_profile.png`.
- [x] **Statutory aggregate cap verified**: Enforced in `BorrowerApplicationService` and database check constraint.
