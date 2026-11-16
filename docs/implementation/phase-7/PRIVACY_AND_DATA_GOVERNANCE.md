# PRIVACY, DATA PROTECTION & GOVERNANCE ARCHITECTURE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/security/privacy-governance.ts` (`PrivacyGovernanceService`)  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Context & Privacy Principles

The data protection and privacy architecture implements full compliance with:
- **Digital Personal Data Protection Act, 2023 (DPDP Act)**:
  - **Section 4**: Lawful processing of digital personal data.
  - **Section 6**: Itemised notice, clear affirmative consent, right to withdraw consent.
  - **Section 8**: Obligations of Data Fiduciary (data accuracy, security safeguards, erasure upon purpose completion, grievance redressal).
  - **Section 11**: Rights of the Data Principal:
    1. Right to access information about personal data (DSAR).
    2. Right to correction and erasure of personal data.
    3. Right to grievance redressal.
    4. Right to nominate a representative.
- **Reserve Bank of India (RBI) IT Governance, Risk & Controls Directions 2023**: Mandating data privacy policies, data localization within Indian borders, and customer confidentiality.
- **PMLA Section 12(1)**: 5-year mandatory statutory retention exception to data erasure.

---

## 2. Data Principal Rights Implementation

### 2.1 Right to Access Personal Data (DSAR Export)
Under DPDP Section 11(1), any registered borrower or lender can request a complete copy of all digital personal data processed by the platform.

```typescript
// Architecture of generateDsarExport() in PrivacyGovernanceService
const dsarPayload = {
  exportMetadata: {
    exportId: "dsar_8f1b2c...",
    generatedAt: "2026-11-16T12:00:00.000Z",
    participantId: "3b2e7a10-c481-4207-9b21-4f9e15a99901",
    dataFiduciary: "LenDenClub P2P Lending Platform",
    governingStatute: "DPDP Act 2023 Section 11(1)"
  },
  demographics: { /* Legal Name, DOB, Gender, Masked Mobile/Email */ },
  addresses: [ /* Address history with corroborating OVD types */ ],
  kycIdentifiers: {
    panMasked: "ABCDE****F",
    aadhaarMasked: "XXXX-XXXX-1234",
    bankAccountMasked: "XXXXXXXX1234",
    ifsc: "HDFC0001234"
  },
  consentAuditTrail: [ /* All historical granted and withdrawn consents */ ],
  uploadedDocuments: [ /* Document metadata and verification timestamps */ ],
  loanParticipationHistory: [ /* Loans originated or funded */ ],
  repaymentHistory: [ /* Repayment schedules and collections */ ]
};
```

### 2.2 Right to Correction & Updating
- Customers can update demographic details (e.g. communication address, phone number).
- Material updates to core identifiers (PAN, Legal Name, Disbursal Bank Account) invalidate previous KYC verification and trigger a **Re-KYC Workflow**.

### 2.3 Right to Erasure vs. Statutory Retention Conflict
The most complex legal tension in fintech privacy is between:
1. **DPDP Act §8(7)**: Obligation to erase personal data as soon as the purpose has been served.
2. **PMLA §12(1) & RBI Directions**: Obligation to preserve all customer identity records and transaction history for at least 5 years post-account closure.

**Platform Resolution:**
- If the customer has an **active borrowing, outstanding loan, pending disbursement, or open escrow funds**: Erasure is **categorically rejected** (Statutory Purpose Incomplete).
- If the account has been **closed for less than 5 years**: Erasure of transactional and identity records is **deferred until the 5-year statutory limitation expires**. Marketing preferences and optional telemetry are erased immediately.
- If the account has **zero active loans and was closed $\ge 5$ years ago**: Complete, irreversible data purging / anonymization is executed.

---

## 3. Data Minimization & Masking Invariants

1. **Aadhaar Masking (UIDAI Section 29)**:
   - Raw 12-digit Aadhaar numbers are **never stored** on platform disks, databases, memory dumps, or error logs.
   - Only masked strings (`XXXX-XXXX-1234`) and SHA-256 XML hashes are persisted.
2. **PAN Masking**:
   - Stored in encrypted column; displayed on UI and API exports in masked format `ABCDE****F`.
3. **Bank Account Number Masking**:
   - Displayed and exported as `XXXXXXXX5678`, revealing only the final 4 digits.
4. **Model A Marketplace Anonymization**:
   - Prospective lenders evaluate loan risk based purely on credit tier, income bracket, DTI ratio, and loan purpose.
   - Borrower's real name, contact details, home address, and employer name are strictly hidden during the marketplace auction.

---

## 4. Data Localization & Sovereign Storage

- In compliance with **RBI Circular on Storage of Payment System Data (April 2018)** and DPDP guidelines:
  - All customer personal data, transaction records, and cryptographic vaults reside exclusively within physical servers located within the Republic of India.
  - Zero cross-border transfer of sensitive financial personal data without specific regulatory exemption.
