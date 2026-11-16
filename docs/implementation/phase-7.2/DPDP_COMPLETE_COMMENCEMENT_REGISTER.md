# COMPLETE DPDP ACT 2023 STATUTORY COMMENCEMENT REGISTER

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.2 Independent Regulatory Accuracy Audit  
**Module:** `src/lib/compliance/dpdp-commencement.ts`  
**Governing Authority:** Ministry of Electronics and Information Technology (MeitY), Government of India  
**Primary Gazette Notification:** `G.S.R. 843(E)` dated 13 November 2025  
**Audit Reference Date:** 16 November 2026  
**Status:** **AUTHORITATIVE STATUTORY RECONSTRUCTION**

---

## 1. Executive Summary & Legal Interpretation Baseline

The Digital Personal Data Protection Act, 2023 (Act No. 22 of 2023) received Presidential assent on 11 August 2023. Under Section 1(2), the Act provides that it shall come into force on such date as the Central Government may appoint, and different dates may be appointed for different provisions.

On **13 November 2025**, the Central Government published Gazette Notification `G.S.R. 843(E)` establishing an official, binding three-phase commencement framework:
1. **Clause (a) — Phase 1 (13 November 2025):** Preliminary provisions, definitions, rule-making powers, and institutional constitution of the Data Protection Board of India (DPBI).
2. **Clause (b) — Phase 2 (13 November 2026 - Exactly 1 Year Post-Publication):** Section 6(9) (Data Principal's Right to Withdraw Consent with Equivalent Ease) and Section 27(1)(d) (DPBI powers to accept voluntary undertakings and issue directions regarding consent withdrawal non-compliance).
3. **Clause (c) — Phase 3 (13 May 2027 - Exactly 18 Months Post-Publication):** Substantive Data Fiduciary obligations (Notice, Grounds, Security Safeguards), Data Principal rights (Access, Erasure, Grievance, Nomination), full DPBI dispute adjudication, TDSAT appeals, and the statutory penalty regime.

### Critical Audit Findings on Platform Claims:
- **Prohibition of "100% DPDP Compliant" Claims:** As of 16 November 2026, the comprehensive Data Fiduciary obligations (Sections 3–5, 8, 9, 10) and Data Principal access/erasure rights (Sections 11–14) are **not yet in force by law**. Claiming that the platform is "100% DPDP Compliant" is legally fallacious.
- **Enforceability vs Voluntary Adoption:** The platform has implemented itemized notices (Section 5), unbundled consents (Section 6), and DSAR data export (Section 11). However, these controls constitute **proactive voluntary institutional adoption**, NOT current statutory compliance.
- **Active Enforceability:** Only **Section 6(9)** (Consent Withdrawal) and definitions (Sections 1 & 2) represent legally enforceable statutory duties on Data Fiduciaries as of mid-November 2026.

---

## 2. Complete Statutory Provision Schedule under G.S.R. 843(E)

```mermaid
timeline
    title Phased Commencement of DPDP Act 2023 under G.S.R. 843(E)
    13 November 2025 : Phase 1 - In Force : Sec 1, 2 (Definitions) : Sec 18-26 (DPBI Constitution) : Sec 40, 42, 43 (Rule-Making Powers)
    13 November 2026 : Phase 2 - In Force (Audit Date) : Sec 6(9) (Right to Withdraw Consent) : Sec 27(1)(d) (DPBI Withdrawal Undertakings)
    13 May 2027 : Phase 3 - Future Commencement : Sec 3-5 (Notice & Grounds) : Sec 6(1)-(8) (Consent Formats) : Sec 8 (Security Safeguards) : Sec 11-14 (Access, Erasure, Grievance) : Full Penalty Regime
```

### Master Provision Register (Evaluated as of 16 November 2026):

| Provision Reference | Statutory Subject Matter | Gazette Ref / Clause | Scheduled Date | Legal Status (16 Nov 2026) | Legally Enforceable? | Platform Implementation Status | Code Evidence / Technical Implementation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Section 1 & 2** | Short title, commencement, application, and definitions | Clause (a) | 13 Nov 2025 | **`IN_FORCE`** | **YES** | **IMPLEMENTED** | `src/lib/compliance/dpdp-commencement.ts` (`Sec_1_2`) |
| **Section 18–26** | Establishment, composition, qualifications, and proceedings of DPBI | Clause (a) | 13 Nov 2025 | **`IN_FORCE`** | **YES** | **IMPLEMENTED** | Institutional constitution tracking (`Sec_18_26`) |
| **Section 40, 42, 43** | Rule-making powers, Schedule amendments, and removing difficulties | Clause (a) | 13 Nov 2025 | **`IN_FORCE`** | **YES** | **IMPLEMENTED** | Subordinate legislation reference (`Sec_40_42_43`) |
| **Section 6(9)** | Right of Data Principal to withdraw consent with equivalent ease | Clause (b) | 13 Nov 2026 | **`IN_FORCE`** | **YES** | **IMPLEMENTED** | `ConsentManagementService.withdrawConsent()` in `src/lib/consent/manager.ts` |
| **Section 27(1)(d)** | DPBI powers to call for info, accept undertakings on withdrawal breaches | Clause (b) | 13 Nov 2026 | **`IN_FORCE`** | **YES** | **IMPLEMENTED** | Regulatory inspection audit readiness (`Sec_27_1_d`) |
| **Section 3 & 4** | General application of Act and grounds for personal data processing | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | Contractual consent baseline (`Sec_3_4`) |
| **Section 5** | Mandatory itemised notice preceding or accompanying consent | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | `LenderOnboardingWizard.tsx` unbundled notices |
| **Section 6(1)–(8)** | Requirements for valid consent, affirmative action, Consent Managers | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | `ConsentManagementService.grantConsent()` with `isAffirmativeOptIn` |
| **Section 7** | Legitimate uses for processing without consent (employment, subsidy) | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | Contractual necessity classification (`Sec_7`) |
| **Section 8** | Obligations of Data Fiduciary: accuracy, security, breach reporting | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | `DocumentVaultService` AES-256-GCM authenticated encryption |
| **Section 9** | Processing personal data of children and persons with disabilities | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **IMPLEMENTED** | Strict 18+ age validation in borrower/lender onboarding |
| **Section 10** | Additional obligations of Significant Data Fiduciaries (DPO, DPIA) | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PLANNED** | Not applicable until formal Central Government designation |
| **Section 11** | Right to access information about personal data (DSAR Export) | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | `PrivacyGovernanceService.exportCustomerData()` |
| **Section 12** | Right to correction and erasure of personal data | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | `PrivacyGovernanceService.evaluateErasureRequest()` (PMLA Subordination) |
| **Section 13** | Right of grievance redressal against Data Fiduciary | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | Grievance module supports `DATA_PRIVACY_DPDP` |
| **Section 14** | Right of Data Principal to nominate upon death or incapacity | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | Nominee capture in `LenderOnboardingWizard.tsx` |
| **Section 15** | Duties of Data Principal (furnishing authentic information) | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PROACTIVE_ADOPTION** | Self-declaration terms of service (`Sec_15`) |
| **Section 16** | Cross-border transfer restrictions outside notified countries | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **IMPLEMENTED** | Local-only India data residency policy (`Sec_16`) |
| **Section 17** | Statutory exemptions (crime prevention, enforcement of legal rights) | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **IMPLEMENTED** | Legal basis for PMLA retention overriding DPDP erasure |
| **Section 27–28** | Full complaint inquiry and adjudication procedures of DPBI | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PLANNED** | Awaiting operationalization of Board portal |
| **Section 29–32** | TDSAT Appeals, Alternate Dispute Resolution, Voluntary Undertakings | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PLANNED** | Awaiting operationalization |
| **Section 33–34** | Monetary Penalties for breaches (up to ₹250 Cr) to Consolidated Fund | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PLANNED** | Awaiting operationalization |
| **Section 35–39** | Central Government directions, blocking orders, overriding effect | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **IMPLEMENTED** | Compliance operationalization |
| **Section 44 & Sched** | Consequential amendments (IT Act §43A repeal) & Penalty Schedule | Clause (c) | 13 May 2027 | **`FUTURE_COMMENCEMENT`** | **NO** | **PLANNED** | IT Act §43A remains governing baseline until 13 May 2027 |

---

## 3. Legal Analysis: The Interim Legal Basis (Until 13 May 2027)

Because the substantive provisions of Chapter II (Obligations of Data Fiduciary) and Chapter III (Rights of Data Principal) do not take legal effect until 13 May 2027, the platform's current processing of personal data is governed by the **interim legal baseline**:
1. **Information Technology Act, 2000, Section 43A:** Governs compensation for failure to protect sensitive personal data. (Note: Section 44 of DPDP Act repeals Section 43A, but that repeal does NOT commence until 13 May 2027!).
2. **IT (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011 (SPDI Rules):** Remains the active legal baseline for consent and privacy notices.
3. **RBI Master Direction - Information Technology Governance, Risk, Controls and Regulatory Reporting, 2023:** Imposes sector-specific data security and encryption obligations.
4. **PMLA 2002 Section 12:** Mandates retention of customer identification and financial transactions for 5 years, which legally overrides any premature erasure claim.

---

## 4. Verification & Automated Test Evidence

Verified in `tests/phase7.2-evidence-verification.test.ts` (Section 2):
- Evaluated against reference date `2026-11-16T00:00:00.000Z`.
- Confirmed that `PROVISIONS_CATALOG` contains 24 distinct statutory entries covering all 44 sections and the Schedule.
- Confirmed that Section 6(9) is `IN_FORCE` with `isLegallyEnforceableNow: true`.
- Confirmed that Sections 5, 8, 11, 12, 17, and 44 are `FUTURE_COMMENCEMENT` with `isLegallyEnforceableNow: false`.
- Confirmed that the platform explicitly distinguishes voluntary proactive adoption from active legal mandates.
