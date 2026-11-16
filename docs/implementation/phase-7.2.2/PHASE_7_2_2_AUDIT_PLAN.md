# Phase 7.2.2 Audit Plan & Scope of Remediation

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Parent Phase:** Phase 7.2.1 — Final Independent Verification & Security Evidence Checkpoint  
**Milestone:** Phase 7.2.2 — DPDP Consent Legal Correction & Final Regulatory Accuracy Patch  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Date of Audit:** 16 November 2026  
**Status:** COMPLETE & INDEPENDENTLY VERIFIED  

---

## 1. Executive Summary & Audit Objectives

Phase 7.2.2 was initiated to perform a narrowly scoped, high-precision correction of the Digital Personal Data Protection Act, 2023 (DPDP Act) commencement timeline, statutory consent-withdrawal framework, and consent-purpose classification across the LenDenClub platform.

During the Phase 7.2.1 independent review, a critical legal misinterpretation was discovered: Section 6(9) of the DPDP Act was cited as the statutory consent-withdrawal provision and treated as having commenced on 13 November 2026. In statutory fact:
1. **Section 6(9)** strictly mandates the **Registration of Consent Managers with the Data Protection Board of India (DPBI)**, which commenced 13 November 2026 pursuant to Gazette Notification G.S.R. 843(E) Clause (b).
2. The genuine statutory provisions governing consent withdrawal are **Sections 6(4), 6(5), and 6(6)**:
   - **Section 6(4):** The Data Principal's right to withdraw consent with ease comparable to giving consent.
   - **Section 6(5):** The principle that withdrawal does not affect the legality of processing undertaken before withdrawal.
   - **Section 6(6):** The Data Fiduciary's obligation to cease processing and ensure data processors cease processing within a reasonable time, unless required or authorized by law.
3. Under Gazette Notification G.S.R. 843(E) Clause (c), **Section 6 (with the sole exception of sub-section (9)) does NOT commence until 13 May 2027 (18 months post-publication)**.
4. The platform's consent-withdrawal capabilities therefore constitute a **proactive internal privacy control (`INTERNAL_PRIVACY_CONTROL`)**, rather than an already commenced statutory duty.
5. In addition, the platform had bundled statutory KYC, PAN, Bank, and Credit Bureau processing under a generic boolean `is_mandatory: true` and mislabeled them as "irrevocable consent". Under DPDP Act Section 4(1)(b) / Section 7(c), PMLA 2002 Section 12, and RBI KYC Master Directions 2025 Section 16/58, statutory processing is **`PROCESSING_REQUIRED_BY_LAW`**, where consent is not the legal ground.
6. The citation of DPDP Section 17(1)(b) as an NBFC record retention exemption was legally erroneous (Section 17(1)(b) applies only to courts/tribunals). Direct statutory commands under PMLA Section 12(1) and RBI KYC Section 58 are the true legal bases.

---

## 2. Audit Scope & Verification Domains

The Phase 7.2.2 remediation and audit spans six strict domains:

```mermaid
flowchart TD
    D1["Domain A: DPDP Statutory Commencement Mapping<br/>(Sec 6(9) vs Sec 6(4)-(6) under G.S.R. 843(E))"]
    D2["Domain B: Consent Purpose Legal Basis Matrix<br/>(Separation of Law, Contract, and Consent)"]
    D3["Domain C: Consent Withdrawal Execution Invariants<br/>(Blocking Law/Contract; Allowing Consent-Based)"]
    D4["Domain D: Downstream Suppression & Event Outbox<br/>(Transactional Outbox & isConsentActive)"]
    D5["Domain E: PMLA Retention vs DPDP Erasure<br/>(Elimination of Sec 17(1)(b); Direct PMLA §12 Authority)"]
    D6["Domain F: Automated Regression & Evidence<br/>(Migration 010, 29 Suites, 828 Assertions)"]

    D1 --> D2 --> D3 --> D4 --> D5 --> D6
```

### Domain A: Statutory Mapping & Phased Commencement
- Audit `dpdp_commencement_register` and `src/lib/compliance/dpdp-commencement.ts`.
- Map `Sec_6_9` strictly to Consent Manager registration (`IN_FORCE`, 13 Nov 2026).
- Create `Sec_6_4_6` mapping for consent withdrawal (`FUTURE_COMMENCEMENT`, 13 May 2027, `PROACTIVE_ADOPTION`).
- Verify Gazette reference fixture `tests/fixtures/dpdp-gazette-gsr-843e-reference.ts`.

### Domain B: Legal Processing Basis Matrix
- Alter database table `consent_purposes` with `processing_legal_basis` and `withdrawal_behavior`.
- Classify all 11 purpose rows into three distinct categories:
  - `PROCESSING_REQUIRED_BY_LAW`: `KYC_PROCESSING`, `PAN_VERIFICATION`, `BANK_VERIFICATION`, `BUREAU_INQUIRY`, `CREDIT_REPORTING`, `MARKETPLACE_ANONYMOUS_LISTING`, `LENDER_MODEL_A_DECLARATION`.
  - `CONTRACTUAL_NECESSITY`: `TERMS_OF_SERVICE`, `PRIVACY_POLICY`, `COMMUNICATION_CHANNELS`.
  - `CONSENT_BASED`: `MARKETING_OPT_IN`.

### Domain C: Withdrawal Execution & Rejection Invariants
- Enforce strict rejection of withdrawal requests for `PROCESSING_REQUIRED_BY_LAW` with clear statutory explanation.
- Enforce strict rejection of withdrawal requests for `CONTRACTUAL_NECESSITY` requiring account closure.
- Permit withdrawal for `CONSENT_BASED` purposes under proactive internal privacy controls.
- Enforce idempotency on repeated withdrawal requests.

### Domain D: Downstream Suppression & Outbox Propagation
- Verify `isConsentActive` returns `false` immediately upon withdrawal.
- Ensure withdrawal publishes an outbox record to `transactional_outbox` with `aggregate_type = 'CONSENT'`, `event_type = 'CONSENT_WITHDRAWN'`, and `notes = 'INTERNAL_PRIVACY_CONTROL'`.
- Verify silent re-granting is blocked; affirmative opt-in is required to re-subscribe.

### Domain E: Statutory Retention vs Erasure & Section 17(1)(b) Elimination
- Eliminate citation of DPDP Section 17(1)(b) in `src/lib/security/retention-engine.ts`.
- Ground retention strictly in PMLA 2002 Section 12(1)(a)/(c)/(e) and RBI KYC Master Directions 2025 Section 58.
- Align erasure delay with future DPDP Section 8(7) statutory carve-out and post-expiry erasure with DPDP Section 12(3).

### Domain F: Automated Testing & Verification
- Author Migration 010 (`010_dpdp_consent_legal_correction.sql`).
- Author dedicated test suite `tests/phase7.2.2-dpdp-consent-correction.test.ts`.
- Update existing test suites (`schema.test.ts`, `phase7.1`, `phase7.2`, `phase7.2.1`).
- Execute master test suite (all 29 suites), TypeScript typecheck, and Next.js production build.

---

## 3. Operating Constraints & Compliance Commitments

1. **Model A Invariant:** Strictly manual marketplace with explicit individual slice selection. Zero auto-invest, syndication, or blind pooling.
2. **Local Sandbox Isolation:** `FINANCIAL_ENVIRONMENT=sandbox`, `LIVE_ESCROW_ENABLED=false`. All cryptographic operations, database queries, and API flows run locally without external live network dependencies.
3. **No Papering Over:** Legal and statutory definitions must be accurate in code, database schemas, UI text, and API responses. No synthetic shortcuts or misleading labels.
4. **Strict Phase Boundary:** Stop immediately upon completing Phase 7.2.2 deliverables. Do not commence Phase 8.
