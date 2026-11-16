# Phase 7.2.4 Audit Plan: Regulatory Reference Corrections & Entity Applicability

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Milestone:** Phase 7.2.4  
**Parent Phase:** Phase 7.2.3 — Consent Purpose Legal-Basis Audit & Data Erasure Accuracy  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Date:** 16 November 2026  

---

## 1. Mission & Strategic Objectives

Phase 7.2.4 is a targeted statutory-reference correction and entity-applicability audit. The previous Phase 7.2.3 review successfully decoupled notice from consent and introduced multi-category erasure, but carried forward several inaccurate statutory citations and unsupported entity-level legal conclusions.

The core objective of Phase 7.2.4 is to establish an unassailable legal-basis matrix grounded in:
1. **Actual Processing Activities:** Separating distinct technical actions rather than applying omnibus labels.
2. **Actual Legal Entity Responsibilities:** Distinguishing the unlicensed software operator, proposed NBFC-P2P, licensed partner, escrow trustee, and credit bureaus.
3. **Correct Official Statutory References:** Updating outdated citations from the 2017 RBI Directions and 1961 Income Tax Act to the operative **RBI NBFC-P2P Directions, 2025** (`RBI/DOR/2025-26/370`), **RBI NBFC KYC Directions, 2025** (`RBI/DOR/2025-26/361`), and **Income-tax Act, 2025 Section 262**.
4. **Authentic Participant Consent Requirements:** Grounding bureau inquiry consent directly in RBI Paragraph 23(3), separating CICRA Section 20 privacy principles, and enforcing Paragraph 40(1)(i) borrower identity consent.
5. **Sandbox vs Live Provider Capabilities:** Enforcing `ENTITY_APPLICABILITY_UNVERIFIED` for unlicensed software operator roles and preserving the hard RBI Certificate of Registration (CoR) execution gate.

---

## 2. Official Primary Legal Sources

| Legal Instrument | Document / Gazette Citation | Key Provisions Audited |
|---|---|---|
| **RBI Master Direction - NBFC-P2P Directions, 2025** | `RBI/DOR/2025-26/370` (28 Nov 2025) | Paragraphs 12 (CoR), 22 (Permissible activities), 23(1) (Due diligence), 23(2) (Credit assessment), 23(3) (Credit access consent), 37 (Escrow & bank verification), 39 (CIC reporting), 40 & 40(1)(i) (Marketplace disclosures & identity consent), 42 (Participant agreements), 46 (Lender risk declaration). |
| **RBI Master Direction - KYC Directions, 2025** | `RBI/DOR/2025-26/361` | Sections 15–16 (CIP & OVDs), Paragraph 17(10) (Conditional PAN verification if obtained), Section 58 (Record retention). |
| **Income-tax Act, 2025** | Gazette `2025/265620.pdf` (Commenced 1 April 2026) | Section 262 (Permanent Account Number quotation; replaces obsolete 1961 §139A). |
| **Credit Information Companies (Regulation) Act, 2005 (CICRA)** | India Code Act No. 30 of 2005 | Section 15 (Obligation to furnish credit info), Section 17 (Information to be furnished), Section 19 (Accuracy), Section 20 (Privacy Principles). |
| **RBI Master Direction - Credit Information Reporting Directions, 2025** | Incorporated by reference in Para 39 | Uniform reporting formats, data correction windows, membership criteria. |
| **Digital Personal Data Protection Act, 2023 (DPDP Act)** | Gazette G.S.R. 843(E) | Section 5 (Notice), Section 6 (Consent), Section 8(7) (Purpose-exhaustion erasure), Section 12(3) (Right to erasure). |

---

## 3. Audit Scope & 5-Domain Architecture

```mermaid
flowchart TD
    Audit["Phase 7.2.4 Legal Audit"] --> DomainA["Domain A: Entity Applicability<br/>(Distinguish Software Operator vs Licensed NBFC-P2P)"]
    Audit --> DomainB["Domain B: Purpose Citations<br/>(RBI Para 23(3), 37, 39, 40, 46; IT Act 2025 §262)"]
    Audit --> DomainC["Domain C: Taxonomy Expansion<br/>(Add ENTITY_APPLICABILITY_UNVERIFIED)"]
    Audit --> DomainD["Domain D: Forward Migration 012<br/>(Schema upgrades & historical audit trail)"]
    Audit --> DomainE["Domain E: Automated Verification<br/>(20 targeted test areas in dedicated test suite)"]
```

### Domain A: Entity & Regulatory Applicability
- Evaluate whether the platform software operator is independently an RBI-registered NBFC-P2P.
- Clarify that because `RBI_COR_STATUS = 'PENDING_APPLICATION'`, statutory obligations under PMLA §12 and RBI Directions bind the *licensed NBFC-P2P entity*, while the software operator acts as a technology processor.
- Apply `ENTITY_APPLICABILITY_UNVERIFIED` to operations where direct statutory authority for the software operator has not been legally established.

### Domain B: Correcting the 11 Purposes
- Rectify outdated 2017 paragraph citations to the 2025 Directions.
- Modernize Income Tax citations to Income-tax Act, 2025 Section 262.
- Ground credit bureau inquiry consent in Paragraph 23(3) and classify CICRA Section 20 as privacy principles.
- Separate anonymous marketplace listing from Paragraph 40(1)(i) borrower personal identity disclosure.
- Map lender risk declaration accurately to Paragraph 46 (eliminating Paragraph 10(1) misattribution).

### Domain C: Correcting Legal-Basis Taxonomy
- Introduce `ENTITY_APPLICABILITY_UNVERIFIED` into database check constraints and TypeScript types.
- Ensure that unverified legal bases permanently block live processing under fail-closed execution gates.

### Domain D: Forward-Only Migration 012
- Deploy `012_rbi_cicra_incometax_legal_reference_corrections.sql`.
- Maintain historical versioning table `consent_purpose_legal_basis_history`.

### Domain E: Comprehensive Verification
- Dedicated test suite `tests/phase7.2.4-regulatory-reference-corrections.test.ts` covering 20 mandatory test areas.
- Master regression pass across all 31 suites (950+ assertions).

---

## 4. Verification Checkpoint & Sign-Off Criteria

1. [x] Baseline commit and working tree cleanly established (`7e9d2ef`).
2. [x] Migration 012 written and verified on embedded PostgreSQL.
3. [x] TypeScript contracts updated and compiled cleanly with zero errors (`tsc --noEmit`).
4. [x] Next.js production build compiled cleanly (`npm run build`).
5. [x] Dedicated test suite passes 100% of assertions.
6. [x] Master test runner executes 31 suites with 0 failures.
7. [x] Complete set of 13 documentation deliverables authored.
8. [x] Strict stop condition enforced.
