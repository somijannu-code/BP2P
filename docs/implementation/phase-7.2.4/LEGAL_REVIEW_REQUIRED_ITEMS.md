# Legal Review Required Items & Open Regulatory Questions

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Date:** 16 November 2026  

---

## 1. Executive Summary

Phase 7.2.4 has eliminated manufactured certainty and aligned software representations with enacted statutes. Where legal applicability cannot be definitively concluded due to evolving subordinate rules, pending entity licensing, or regulatory intersection, the platform marks items as `LEGAL_REVIEW_REQUIRED` or `ENTITY_APPLICABILITY_UNVERIFIED` and maintains fail-closed technical gates.

This register documents the open legal questions and areas requiring ongoing review by institutional legal counsel and the Chief Compliance Officer (CCO).

---

## 2. Open Legal Questions & Regulatory Horizon Register

### 2.1 Entity Role: Independent NBFC-P2P Applicant vs Lending Service Provider (LSP)

#### Legal Question:
- LenDenClub's legal status is currently `PROPOSED_NBFC_P2P` with `RBI_COR_STATUS = 'PENDING_APPLICATION'`.
- If the RBI requires the corporate entity to restructure or if the business chooses to operate as a technology platform partnering with an existing licensed NBFC-P2P, how do regulatory obligations shift?

#### Regulatory Implications:
1. **Under NBFC-P2P Directions, 2025:** If LenDenClub receives a CoR, it becomes the Regulated Entity (RE), directly responsible for PMLA §12 reporting, CICRA §15 reporting, Paragraph 37 escrow mechanisms, and Paragraph 46 risk declarations.
2. **Under RBI Digital Lending Guidelines (DLG), 2022:** If LenDenClub acts as a technology partner to a third-party licensed NBFC, it is classified as a **Lending Service Provider (LSP)**. Under DLG 2022:
   - All underwriting and credit decisions must be taken by the RE, not the LSP.
   - All fund flows must bypass the LSP entirely.
   - The LSP acts as a Data Processor under DPDP Act 2023 Section 8(2).
- **Counsel Action Item:** Retain senior banking counsel to structure the Platform Technology Agreement specifying whether LenDenClub operates as a licensed NBFC-P2P principal or as an authorized Lending Service Provider.

---

### 2.2 Income-tax Act, 2025 Section 262: Subordinate Rules & Prescribed Limits

#### Legal Question:
- Income-tax Act, 2025 Section 262 commenced on 1 April 2026, empowering the Central Board of Direct Taxes (CBDT) to prescribe transactions where PAN quotation is mandatory.
- Under legacy Income Tax Rules (Rule 114B of 1962), transactions exceeding ₹50,000 required PAN.

#### Regulatory Implications:
- The CBDT is issuing updated Income Tax Rules under the 2025 Act.
- While Paragraph 17(10) of the RBI KYC Directions mandates verification *if PAN is obtained*, the exact statutory threshold where a borrower or lender *must* be compelled to submit PAN (versus Form 60) depends on the notified 2025 CBDT rules.
- **Counsel Action Item:** Monitor CBDT gazette notifications under Section 262. Audit the onboarding workflow to ensure the ₹50,000 threshold aligns with the newly prescribed transaction limits.

---

### 2.3 `THIRD_PARTY_DATA_ENRICHMENT` & Unverified Entity Applicability

#### Legal Question:
- Does an unlicensed software operator have the legal authority to source alternative behavioral or device telemetry data from commercial third-party data brokers to enhance underwriting models?

#### Regulatory Implications:
- Under DPDP Act 2023 Section 6(1), personal data processing requires specific, informed, and unbundled consent for every distinct purpose.
- Under RBI NBFC-P2P Directions Paragraph 22 and Paragraph 23(2), credit assessment must be transparent, objective, and board-approved. Sourcing alternative data without clear statutory grounding or express consent creates regulatory exposure.
- **Platform Status:** Classified as **`ENTITY_APPLICABILITY_UNVERIFIED`** in `consent_purposes`. `is_active = FALSE`. The technical execution gate permanently blocks this path.
- **Counsel Action Item:** Formal legal opinion required before any alternative data enrichment pipeline can be designed or enabled.

---

### 2.4 CICRA Section 21 & Thirty-Day Credit Rectification Mandate

#### Legal Question:
- When a borrower disputes a delinquency record submitted to TransUnion CIBIL, Experian, Equifax, or CRIF High Mark, what are the platform's exact statutory liabilities?

#### Regulatory Implications:
- Under Section 21 of CICRA 2005 and the *Credit Information Reporting Directions, 2025*, the credit institution must verify and update the record with all four CICs within thirty (30) days of receiving the dispute.
- Failure to rectify attracts statutory compensation of ₹100 per day of delay payable to the borrower under RBI regulations.
- **Counsel Action Item:** Review the automated dispute workflow in `src/lib/servicing/` to ensure end-to-end synchronization with all four CIC APIs within the statutory 30-day window.

---

### 2.5 DPBI Consent Manager Interoperability (Section 6(9))

#### Legal Question:
- Under the phased commencement of the DPDP Act 2023, Section 6(9) (governing Consent Manager registration with the Data Protection Board of India) commenced on **13 November 2026**.
- However, technical interoperability guidelines for Data Fiduciaries communicating with DPBI-registered Consent Managers have not been notified.

#### Regulatory Implications:
- LenDenClub's internal consent manager operates as an enterprise fiduciary consent engine.
- When external Consent Managers commence live operations, the platform must expose standardized consent query and revocation endpoints.
- **Counsel Action Item:** Track MeitY / DPBI technical releases on Consent Manager API schemas.

---

## 3. Governance Summary

| Open Item | Risk Classification | Trigger Event | Assigned Owner | Fallback Control |
|---|---|---|---|---|
| P2P Principal vs LSP Role | High | RBI CoR Application Decision | General Counsel / CCO | Strict Sandbox Gate |
| IT Act 2025 Subordinate Rules | Medium | CBDT Rules Notification | Tax Counsel | Form 60 Support |
| Third-Party Data Enrichment | High | Product Feature Proposal | CPO / DPO | Hard Gated (Disabled) |
| CIC 30-Day Rectification | Medium | Production CIC Onboarding | Servicing Lead | Automated Escalation |
| DPBI Consent Manager APIs | Low | MeitY Technical Release | Principal Architect | Internal Engine |
