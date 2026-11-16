# AML & SANCTIONS SOURCE COVERAGE & FRESHNESS AUDIT: FAIL-SAFE ARCHITECTURE & PEP GOVERNANCE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.2 Independent Regulatory Accuracy Audit  
**Module:** `src/lib/compliance/screening.ts`, `src/db/migrations/008_regulatory_accuracy_and_compliance_remediation.sql`  
**Governing Authorities & Statutory Regulations:**
1. Prevention of Money Laundering Act, 2002 (PMLA 2002), Section 12
2. Unlawful Activities (Prevention) Act, 1967 (UAPA), Section 35 & 51A
3. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Sections 38, 41, 42 & 51
4. United Nations Security Council (UNSC) Consolidated Sanctions Framework
**Date:** November 2026  
**Status:** **AUTHORITATIVE AUDIT REPORT**

---

## 1. Statutory Mandate & Fail-Safe Invariants

Under Section 51A of the Unlawful Activities (Prevention) Act, 1967, and Sections 51–52 of the RBI KYC Directions 2025, Regulated Entities are legally prohibited from entering into account-based relationships or executing financial transactions with individuals or entities designated on official terrorist watchlists.

### 1.1 The Fail-Safe Non-Negotiable Invariants:
1. **Never Clear on Failure:** If a sanctions screening database query fails, encounters a network timeout, or suffers an internal exception, the engine **shall never output `CLEAR`**. The outcome must transition to `SCREENING_FAILED` or `SOURCE_UNAVAILABLE` with disposition `REVIEW_REQUIRED`.
2. **Never Clear on Stale Data:** If any active sanctions source list has exceeded its freshness threshold (e.g., 7 days / 168 hours without successful synchronization), the engine **shall never output `CLEAR`**. The outcome must transition to `SOURCE_STALE` with disposition `REVIEW_REQUIRED`.
3. **Transparent Limited Coverage:** In a local sandbox, screening against a few simulated test aliases (e.g. `SANCTION_TEST`, `SUSPICIOUS_ALIAS`) does **not** constitute comprehensive global sanctions screening. The platform must explicitly disclose that it operates in sandbox simulation mode.

---

## 2. Master AML Screening Source Register

The persistent relational register in `aml_screening_sources` (Migration 008) tracks each official sanctions authority, publication URL, update frequency, and verification digest:

| Source Code | Issuing Authority | List Name & Legal Mandate | Official Reference URL | Next Refresh Cycle | Content Hash / Version | Operational Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`UNSC_1267`** | UN Security Council Sanctions Committee | ISIL (Da'esh) & Al-Qaida Sanctions List (UNSC Res 1267) | [un.org/securitycouncil/sanctions/1267](https://www.un.org/securitycouncil/sanctions/1267/aq_sanctions_list) | Daily (24h) | `UNSC-2026.11` (SHA-256 pinned) | **ACTIVE** |
| **`UNSC_1988`** | UN Security Council 1988 Committee | 1988 Sanctions List (Taliban) | [un.org/securitycouncil/sanctions/1988](https://www.un.org/securitycouncil/sanctions/1988/materials) | Weekly (168h) | `UNSC-1988-2026.11` | **ACTIVE** |
| **`UNSC_1718`** | UN Security Council 1718 Committee | DPRK Non-Proliferation Sanctions List | [un.org/securitycouncil/sanctions/1718](https://www.un.org/securitycouncil/sanctions/1718/materials) | Weekly (168h) | `UNSC-1718-2026.11` | **ACTIVE** |
| **`MHA_UAPA`** | Ministry of Home Affairs, Government of India | UAPA Fourth Schedule Designated Individual Terrorists | [mha.gov.in/uapa](https://www.mha.gov.in/en/commoncontent/unlawful-associations-unlawful-activities-prevention-act-1967-uapa) | As Gazetted | `MHA-UAPA-2026.11` | **ACTIVE** |
| **`DOMESTIC_PEP`** | Public Asset Registries & CVC | Domestic Politically Exposed Persons (PEPs) Register | [cvc.gov.in](https://cvc.gov.in) | Monthly | `PEP-DOM-2026.11` | **ACTIVE** |
| **`FOREIGN_PEP`** | FATF / Transparency International | Foreign Politically Exposed Persons Register | [fatf-gafi.org](https://www.fatf-gafi.org) | Monthly | `PEP-FOR-2026.11` | **ACTIVE** |

---

## 3. Disambiguated Screening Outcome Taxonomy

In Phase 7.2, the screening engine taxonomy was expanded to explicitly distinguish every potential system outcome:

```mermaid
flowchart TD
    QUERY["Customer Screening Request"] --> CHECK_SRC{"Sources Fresh & Available?"}
    
    CHECK_SRC -->|"Source Stale"| STALE["Outcome: SOURCE_STALE -> REVIEW_REQUIRED"]
    CHECK_SRC -->|"DB / API Timeout"| UNAVAIL["Outcome: SOURCE_UNAVAILABLE -> REVIEW_REQUIRED"]
    CHECK_SRC -->|"Available & Fresh"| MATCH_CHECK{"Sanctions Match Assessment"}
    
    MATCH_CHECK -->|"Exact Match (Confidence >= 90%)"| CONFIRMED["Outcome: CONFIRMED_MATCH -> BLOCKED_PENDING_REVIEW"]
    MATCH_CHECK -->|"Fuzzy Match (60% <= Confidence < 90%)"| POTENTIAL["Outcome: POTENTIAL_MATCH -> REVIEW_REQUIRED"]
    MATCH_CHECK -->|"False Positive Cleared by Compliance"| FP["Outcome: FALSE_POSITIVE -> CLEAR"]
    MATCH_CHECK -->|"No Match (Score = 0)"| CLEAR["Outcome: CLEAR (Auto-Approved)"]
```

### State Definitions:
1. **`CLEAR`**: Customer name queried against all fresh, active sources with 0% similarity; auto-approved.
2. **`POTENTIAL_MATCH`**: Name or alias matches a sanctions entry with partial similarity ($60\% - 89\%$); automatically holds account and queues for Principal Compliance Officer (PCO) manual maker-checker review.
3. **`CONFIRMED_MATCH`**: Positive identification ($\ge 90\%$ confidence); hard freeze on participant funds, outbox event generated, and STR drafted for FIU-IND.
4. **`FALSE_POSITIVE`**: PCO has investigated a potential match, verified secondary identifiers (DOB, Father's Name, Nationality), and formally recorded a non-match justification.
5. **`REVIEW_REQUIRED`**: Default triage status when an exception, potential match, or PEP identification occurs.
6. **`SOURCE_UNAVAILABLE`**: Network or database connection to the sanctions index is unreachable; fails safe to prevent unverified onboarding.
7. **`SOURCE_STALE`**: Sanctions index has not been refreshed within its validity window; fails safe.
8. **`BLOCKED_PENDING_REVIEW`**: Account is actively frozen pending formal regulatory determination.

---

## 4. PEP Governance: Non-Automatic Rejection Principle

Under FATF Recommendation 12 and Sections 41–42 of the RBI KYC Directions 2025:
- **Politically Exposed Persons (PEPs)** are defined as individuals who are or have been entrusted with prominent public functions in India or foreign countries (e.g., Heads of State, senior politicians, senior government/judicial/military officers, senior executives of state-owned corporations).
- **The Core Legal Rule:** Being a PEP is **not a criminal offense** and does **not justify automatic rejection**.
- **The Mandatory Safeguard:** Onboarding a PEP requires:
  1. Automated classification as **`HIGH`** risk.
  2. Mandatory **Enhanced Due Diligence (EDD)**:
     - Documented, verified source of wealth and source of funds.
     - Enhanced transaction monitoring rules.
     - Formal sign-off and approval by Senior Management (Designated Director or Principal Officer) prior to account activation.

---

## 5. Verification & Automated Test Evidence

Verified in `tests/phase7.2-evidence-verification.test.ts` (Section 5):
- **Stale Source Trap:** Verified that when `simulateStaleSource: true`, outcome is `SOURCE_STALE` and `outcomeStatus !== 'CLEAR'`.
- **Query Failure Trap:** Verified that when `simulateQueryFailure: true`, outcome is `SCREENING_FAILED` and `outcomeStatus !== 'CLEAR'`.
- **Exact Match:** Verified that watch test aliases return `CONFIRMED_MATCH` with confidence $\ge 90\%$.
- **PEP Non-Rejection:** Verified that a PEP applicant is classified as `HIGH` risk with `eddRequired: true`, upholding the non-automatic rejection rule.
- **Pvt Ltd BO Rule:** Verified that corporate beneficial ownership threshold is strictly $> 10\%$ (`1000 bps`) citing PML Rule 9(3)(a).
