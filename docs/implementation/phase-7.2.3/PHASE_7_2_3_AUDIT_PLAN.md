# Phase 7.2.3 Audit Plan & Forensic Legal-Basis Scope

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.3 — Consent Purpose Legal-Basis Audit & Data Erasure Accuracy  
**Parent Phase:** Phase 7.2.2 — DPDP Consent Legal Correction & Regulatory Accuracy Patch  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Branch:** `phase-7.2.3/legal-basis-and-erasure-audit`  
**Date of Audit:** 16 November 2026  
**Status:** COMPLETE & VERIFIED  

---

## 1. Executive Summary & Audit Mandate

Phase 7.2.3 was commissioned to perform a granular, purpose-by-purpose forensic audit of all customer personal-data processing activities across the LenDenClub platform.

While Phase 7.2.2 corrected the statutory timeline of DPDP Act Section 6(9) versus Section 6(4)–(6), it grouped the 11 platform consent purposes into broad buckets (`PROCESSING_REQUIRED_BY_LAW`, `CONTRACTUAL_NECESSITY`, and `CONSENT_BASED`). A preliminary audit revealed that:
1. `BUREAU_INQUIRY` was improperly labeled as a consent-free legal obligation, ignoring **CICRA 2005 Section 20**, which explicitly requires customer consent to pull a credit report.
2. `MARKETPLACE_ANONYMOUS_LISTING` was labeled as a statutory legal obligation, despite marketplace listing being the core service requested by the borrower under the platform borrowing agreement, with RBI Directions Paragraph 40 regulating the disclosure format (anonymously).
3. `PRIVACY_POLICY` acknowledgment was treated as a legal basis for processing or contractual necessity, contravening **DPDP Act Section 5**, which establishes privacy notices as transparency delivery duties rather than grounds authorizing processing.
4. `COMMUNICATION_CHANNELS` risked conflating essential transactional notices with optional promotional updates.
5. In data erasure, DPDP Act Section 12(3) was mistakenly cited as a "data minimisation" provision rather than the specific statutory Right to Erasure, and the system lacked the capability for **selective erasure** (erasing optional marketing data while keeping PMLA-mandated financial/KYC records retained).

Phase 7.2.3 eliminates all blanket labels, establishes an auditable legal basis for each processing purpose, enhances the erasure engine with a 7-state taxonomy, and proves selective erasure.

---

## 2. Six Core Audit Domains

```mermaid
flowchart TD
    D1["Domain A: Purpose-by-Purpose Legal-Basis Matrix<br/>(11 Purposes Forensically Evaluated)"]
    D2["Domain B: Specific High-Risk Purposes<br/>(CICRA §20 Bureau Consent, Para 40 Listing, Privacy Notice)"]
    D3["Domain C: Contractual Necessity 9-Part Test<br/>(Core Service vs Commercial Convenience)"]
    D4["Domain D: DPDP Erasure & Selective Retention<br/>(7-State Taxonomy & Category-Specific Erasure)"]
    D5["Domain E: Database & Code Remediation<br/>(Migration 011, selective_erasure_audit_log)"]
    D6["Domain F: Automated Regression & Build<br/>(30 Suites, 895 Assertions, Zero Failures)"]

    D1 --> D2 --> D3 --> D4 --> D5 --> D6
```

### Domain A: Purpose-by-Purpose Legal-Basis Classification
- Every purpose must receive exactly one audited status under the final classification rules:
  - `VERIFIED_LEGAL_OBLIGATION`
  - `VERIFIED_CONTRACTUAL_NECESSITY`
  - `VERIFIED_CONSENT`
  - `INTERNAL_POLICY`
  - `NOT_CURRENTLY_ACTIVE`
  - `LEGAL_REVIEW_REQUIRED`

### Domain B: Detailed Review of Specialized Processing
- **`BUREAU_INQUIRY`**: Governed by CICRA 2005 §20 (`VERIFIED_CONSENT`).
- **`CREDIT_REPORTING`**: Governed by CICRA 2005 §15 & RBI NBFC-P2P Directions Paragraph 39 (`VERIFIED_LEGAL_OBLIGATION` with loan agreement consent clause).
- **`MARKETPLACE_ANONYMOUS_LISTING`**: Governed by Platform Borrower Agreement & RBI Paragraph 40 (`VERIFIED_CONTRACTUAL_NECESSITY`).
- **`PRIVACY_POLICY`**: Governed by DPDP Act §5 (`INTERNAL_POLICY` - Proof of Notice Delivery; not an independent processing basis).

### Domain C: Contractual Necessity 9-Part Test
- Rigorously apply the 9-part test to each purpose claiming contractual necessity.
- Exclude convenient, optional, or non-essential features from contractual necessity.

### Domain D: DPDP Erasure & Selective Retention
- Implement 7-state erasure workflow:
  `ERASURE_ELIGIBLE`, `RETENTION_REQUIRED_BY_LAW`, `LEGAL_HOLD`, `PURPOSE_STILL_ACTIVE`, `PARTIAL_ERASURE_POSSIBLE`, `MANUAL_LEGAL_REVIEW_REQUIRED`, `ERASURE_COMPLETED`.
- Prove selective erasure: Optional marketing data can be erased while PMLA §12 financial records are retained (`PARTIAL_ERASURE_POSSIBLE`).
- Correct descriptions of DPDP Section 8(7) (purpose-exhaustion erasure) and Section 12(3) (Data Principal right to erasure).

### Domain E: Database & Schema Remediation
- Execute Migration 011 (`011_consent_legal_basis_and_erasure_accuracy.sql`).
- Add columns `legal_basis_status`, `statutory_legal_source`, `contract_reference` to `consent_purposes`.
- Create `selective_erasure_audit_log`.

### Domain F: Automated Testing & Verification
- Author dedicated test suite `tests/phase7.2.3-legal-basis-erasure.test.ts` (62 assertions covering 20 test cases).
- Register Suite 30 in master test runner (`tests/run-all-tests.ts`).
- Verify full test suite (895 assertions), TypeScript compilation, and Next.js production build.

---

## 3. Strict Operating Invariants

1. **Model A Invariant:** Strictly manual marketplace with explicit individual lender slice selection. Zero auto-invest or auto-allocation.
2. **Local Sandbox Boundary:** `FINANCIAL_ENVIRONMENT=sandbox`, `LIVE_ESCROW_ENABLED=false`. All operations run locally without live bank or external provider calls.
3. **Strict Stop Condition:** Stop immediately upon completing Phase 7.2.3 deliverables. Do not commence Phase 8.
