# PHASE 7.1 ISSUE REGISTER & REMEDIATION MATRIX

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 (Independent Regulatory Audit & Remediation)  
**Baseline Git Commit:** `8353b0c`  
**Date:** November 2026  
**Status:** **AUDITED — REMEDIATION IN PROGRESS**  

---

## 1. Severity Definitions

- **P0 — Critical Security / Legal Issue**: Immediate vulnerability, severe statutory violation, data leakage, or cryptographic defect.
- **P1 — Material Regulatory / Financial Issue**: Statutory interpretation inaccuracy, exposure limit miscalculation, incorrect regulatory reference, or compliance gap.
- **P2 — Functional / Data-Quality Issue**: Status tracking gap, missing state transition, unauthenticated session linkage, or data modeling limitation.
- **P3 — Documentation / Presentation Issue**: Misleading user-facing badge, typographical error, or unsupported marketing claim.

---

## 2. Master Issue Register

| Issue ID | Severity | Category | Legal / Technical Source | Existing Implementation | Identified Defect / Gap | Required Remediation | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **REG-01** | **P1** | Regulatory / Lending Limits | RBI NBFC-P2P Directions 2025 (`RBI/DOR/2025-26/370`) Paragraph 26 | `LenderOnboardingWizard.tsx` & `lender.ts` required CA certificate to certify net worth $\ge \text{exposure amount}$. | Confused trigger threshold with certified net-worth requirement. Paragraph 26 requires: when exposure $> ₹10\text{L}$, CA must certify minimum net worth of **₹50 lakh**. | Update calculation logic: trigger is $> ₹10\text{L}$, certified minimum net worth is ₹50L. Distinguish customer declaration vs verified platform data. | OPEN |
| **REG-02** | **P1** | Regulatory / Grievance | RBI NBFC-P2P Directions 2025 Paragraphs 51–53; RB-IOS 2021 | `GrievanceRedressalService.ts` cited superseded 2017 Paragraph 13; claimed 48-hr acknowledgment was an RBI statutory SLA; fabricated GRO details. | Incorrect paragraph citation; mischaracterized internal SLA as statutory; claimed automatic Ombudsman coverage without entity applicability check. | Update citation to Paragraphs 51–53; distinguish 1-month statutory deadline from internal 48-hr SLA; make GRO and Ombudsman configuration-driven. | OPEN |
| **REG-03** | **P1** | Privacy / Data Protection | DPDP Act 2023; Gazette Notification `G.S.R. 843(E)` (13 Nov 2025) | Phase 7 docs treated DPDP Act as fully in force immediately across all sections. | Ignored phased commencement schedule. Sections 3–5, 6(1)–(8), and 7–17 do not commence until 18 months post-publication (13 May 2027). | Establish dated DPDP commencement applicability matrix (`IN_FORCE`, `FUTURE_COMMENCEMENT`). Distinguish existing legal duties from future controls. | OPEN |
| **REG-04** | **P1** | Data Governance / AML | PMLA 2002 Section 12(1); PML Rules 2005; RBI KYC Directions §58 | `privacy-governance.ts` applied a single generic 5-year retention timer post-account closure. | Conflated transaction retention with identity record retention. PMLA mandates separate clocks: transactions = 5 yrs from transaction date; identity/address = 5 yrs from account closure / relationship termination. | Implement dual-clock retention engine with distinct trigger events, retention periods, legal holds, and auditable deletion/anonymization workflows. | OPEN |
| **REG-05** | **P1** | Identity Verification | Aadhaar Act 2016 §29; Digilocker Rules; Evidence Act | `aadhaar-adapter.ts` displayed `AADHAAR VERIFIED` based solely on masked input and SHA-256 XML hash. | A SHA-256 digest proves byte matching, not DigiLocker authenticity, issuer signatures, or customer identity corroboration. | Introduce evidence-based verification taxonomy: `DOCUMENT_RECEIVED`, `ISSUER_VALIDATION_PENDING`, `SANDBOX_SIMULATED`. Never claim live verification without provider signature proof. | OPEN |
| **REG-06** | **P1** | Identity Verification | Income Tax Act 1961 §139A; NSDL/Protean API specs | `pan-adapter.ts` set status to `KYC_VERIFIED` after local format check and string matching. | Format regex checking and Levenshtein name distance are preliminary format checks, not official verification. | Introduce granular PAN status taxonomy: `FORMAT_VALIDATED`, `ENTITY_TYPE_CHECKED`, `NAME_MATCH_ESTIMATED`, `PROVIDER_SUBMITTED`, `SANDBOX_SIMULATED`. | OPEN |
| **REG-07** | **P1** | AML / Sanctions | RBI KYC Directions §41–§42; UAPA §51A; UNSC Lists | `screening.ts` used static in-memory lists with no source provenance, refresh timestamps, or fail-safe behavior. | Screening failures or stale sources could pass undetected. Lack of official source metadata and distinct PEP classifications (domestic vs foreign). | Build screening source register with official URLs, hashes, and refresh dates; ensure screening failures fail safe; distinguish domestic vs foreign PEPs and EDD triggers. | OPEN |
| **REG-08** | **P1** | Corporate Governance / AML | PML Rules 2005 Rule 9(3); RBI KYC Directions §33 | `business.ts` applied a generic 10% threshold across all entity constitutions. | Failed to model entity-specific criteria (Company vs Partnership vs Trust) and the Senior Managing Official (SMO) fallback when no natural person meets the threshold. | Implement entity-specific statutory rules (Company: $> 10\%$, Partnership/LLP: $> 10\%$, Trust: $\ge 10\%$ + trustees, SMO fallback). | OPEN |
| **REG-09** | **P0** | Cryptography & Security | IT Act 2000 §43A; SPDI Rules 2011; AES-GCM standards | `document-vault.ts` used local env secret; lacked tamper tests, nonce collision checks, and key compromise response plans. | Lack of formal cryptographic tamper verification, key rotation metadata, and clear separation between dev secret vs production KMS/HSM. | Implement ciphertext tampering test suite, authentication tag verification, key rotation metadata, and token replay prevention. | OPEN |
| **REG-10** | **P2** | Consent Integrity | DPDP Act §6; Information Technology Act §10A | `manager.ts` captured consent text digest but lacked explicit authenticated session validation. | Potential for unauthenticated consent submission or ambiguous user linkage. | Bind consent records strictly to authenticated participant session IDs; prohibit pre-selected checkboxes; maintain tamper-resistant historical logs. | OPEN |
| **REG-11** | **P3** | User Interface / Claims | Consumer Protection Act 2019; Fair Practices Code | Onboarding wizards and operations console displayed misleading badges: `PAN VERIFIED`, `RBI REGISTERED`, `DPDP COMPLIANT`. | Misleads users and regulators in development/sandbox environment; confuses format checks with authoritative registrations. | Update all UI components to display accurate truth-in-status indicators: `FORMAT VALIDATED`, `SANDBOX SIMULATED`, `INFORMATION REQUIRED`, `PENDING REVIEW`. | OPEN |

---

## 3. Prioritized Resolution Plan

1. **Phase 1 Priority (P0 / P1 Remediation)**:
   - Resolve **REG-09** (Document Vault Cryptographic Hardening).
   - Resolve **REG-01** (Lender Exposure & ₹50L CA Net-Worth Logic).
   - Resolve **REG-02** (Grievance Redressal Paragraphs 51–53 & SLAs).
   - Resolve **REG-04** (PMLA Dual-Clock Retention Architecture).
   - Resolve **REG-03** (DPDP Phased Commencement Matrix).
   - Resolve **REG-05** & **REG-06** (Aadhaar & PAN Truthful Status Taxonomy).
   - Resolve **REG-07** & **REG-08** (AML Source Register & Entity-Specific Beneficial Ownership).
2. **Phase 2 Priority (P2 / P3 Remediation)**:
   - Resolve **REG-10** (Consent Authenticated Session Linkage).
   - Resolve **REG-11** (Frontend Truth-in-Status Claim Corrections).
   - Apply Migration `008_regulatory_accuracy_and_compliance_remediation.sql`.
   - Execute Comprehensive Automated Remediation & Regression Test Suite.
