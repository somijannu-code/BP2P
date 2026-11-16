# AML & SANCTIONS SCREENING: MASTER SOURCE REGISTER & FAIL-SAFE ARCHITECTURE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/compliance/screening.ts`, `src/components/admin/ComplianceAmlWorkspace.tsx`, `src/db/migrations/008_regulatory_accuracy_and_compliance_remediation.sql`  
**Governing Authorities & Statutory Instruments:**
1. Prevention of Money Laundering Act, 2002 (PMLA 2002), Section 12
2. Unlawful Activities (Prevention) Act, 1967 (UAPA), Section 51A
3. United Nations (Security Council) Act, 1947
4. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Sections 51, 52 & 54
5. Financial Action Task Force (FATF) Recommendations 6, 7 & 12
**Date:** November 2026  
**Status:** **REMEDIATED & FAIL-SAFE VERIFIED**

---

## 1. Statutory Mandates & Regulatory Gaps

Under Section 51A of the Unlawful Activities (Prevention) Act, 1967, and Sections 51–52 of the RBI KYC Directions 2025, Regulated Entities are legally prohibited from entering into any account-based relationship or executing transactions with individuals or entities designated under:
1. United Nations Security Council (UNSC) Resolution 1267/1989/2253 (ISIL/Da'esh and Al-Qaida Sanctions Committee).
2. UNSC Resolution 1988 (1988 Sanctions Committee concerning the Taliban).
3. UNSC Resolution 1718 (DPRK Non-Proliferation Committee).
4. Central Government (Ministry of Home Affairs) UAPA Orders and Gazettes (First and Fourth Schedules).

### The Prior Audit Deficiencies (Phase 7)
1. **Unregistered Screening Sources:** The platform executed screening against ad-hoc in-memory arrays without tracking source versions, gazette notification dates, or update freshness.
2. **Fail-Open Disaster Pattern:** If a screening database call encountered an error or network timeout, the exception handler defaulted to `{ status: 'CLEAR', matches: [] }`. **This represented a catastrophic compliance vulnerability**: an attacker could trigger an API error to bypass sanctions screening completely.
3. **Flawed PEP Treatment:** Politically Exposed Persons (PEPs) were subjected to immediate automated rejection, confusing high-risk customer due diligence with criminal/terrorist prohibitions.

---

## 2. Remediated Architecture: Fail-Safe Screening Engine

The remediated screening engine in `src/lib/compliance/screening.ts` enforces non-negotiable fail-safe behavior:

```mermaid
flowchart TD
    CUST_IN["Customer Profile (Name, DOB, Nationality, Address)"] --> REG_CHECK["Step 1: Check Master Source Register Freshness"]
    
    REG_CHECK --> STALE_CHECK{"Any Source Stale (> 7 Days)?"}
    STALE_CHECK -->|"Yes"| FAIL_STALE["Status: SOURCE_STALE -> REVIEW_REQUIRED (Never Clear)"]
    STALE_CHECK -->|"Fresh"| EXEC_SEARCH["Step 2: Execute Multi-List Screening"]
    
    EXEC_SEARCH --> ERR_CHECK{"Database Query Error or Timeout?"}
    ERR_CHECK -->|"Error"| FAIL_ERR["Status: SCREENING_FAILED -> REVIEW_REQUIRED (Fail-Safe)"]
    ERR_CHECK -->|"Success"| SANCTIONS_CHECK{"UNSC / MHA Sanctions Match?"}
    
    SANCTIONS_CHECK -->|"Positive Match"| REJECT_SANCTION["Status: SANCTIONED -> HARD REJECTION & FIU FREEZE"]
    SANCTIONS_CHECK -->|"No Match"| PEP_CHECK{"Politically Exposed Person (PEP)?"}
    
    PEP_CHECK -->|"Yes"| PEP_EDD["Status: PEP_IDENTIFIED -> REVIEW_REQUIRED (Mandatory EDD)"]
    PEP_CHECK -->|"No"| CLEAR["Status: CLEAR -> Auto-Approved"]
```

### 2.1 The Master Source Register
Migration `008` established the persistent `aml_screening_sources` register:

```sql
CREATE TABLE IF NOT EXISTS aml_screening_sources (
  source_id VARCHAR(50) PRIMARY KEY,
  source_name VARCHAR(255) NOT NULL,
  governing_body VARCHAR(255) NOT NULL,
  mandate_reference VARCHAR(255) NOT NULL,
  last_updated_at TIMESTAMPTZ NOT NULL,
  source_version VARCHAR(50) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  freshness_threshold_hours INT NOT NULL DEFAULT 168 -- 7 Days
);
```

#### Monitored Regulatory Lists:
- `UNSC_1267`: United Nations ISIL/Da'esh & Al-Qaida Consolidated Sanctions List.
- `UNSC_1988`: United Nations Taliban Sanctions List.
- `UNSC_1718`: United Nations DPRK Non-Proliferation List.
- `MHA_UAPA_4TH`: Ministry of Home Affairs UAPA 4th Schedule (Designated Terrorist Individuals).
- `FATF_DEFICIENT`: FATF High-Risk and Monitored Jurisdictions (Blacklist / Greylist).
- `DOMESTIC_PEP`: Registry of Indian Senior Political and Public Figures.

---

## 3. PEP Treatment: Enhanced Due Diligence (EDD), Not Rejection

Under FATF Recommendation 12 and Section 41 of the RBI KYC Directions 2025:
- Being a Politically Exposed Person (PEP) or a close relative or associate of a PEP **is not illegal** and does not warrant automatic disqualification.
- When a PEP is identified:
  1. The engine transitions the profile to `REVIEW_REQUIRED`.
  2. Automated onboarding progression is halted.
  3. The task is routed to the Principal Compliance Officer (PCO).
  4. Mandatory Enhanced Due Diligence (EDD) is executed:
     - Verified source of wealth and funds.
     - Documented justification for commercial borrowing or lending.
     - Formal sign-off by Senior Management prior to account activation.

---

## 4. Verification & Test Evidence

The fail-safe engine was verified in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Stale Source Trap:** Verified that when a sanctions source exceeds its 168-hour freshness threshold, the engine returns `SOURCE_STALE` and routes to manual review; it **never** returns `CLEAR`.
- **Query Failure Trap:** Verified that when an underlying query throws an exception, the engine catches it, logs a compliance alarm, and returns `SCREENING_FAILED` with `disposition: 'REVIEW_REQUIRED'`.
- **PEP Non-Rejection:** Verified that a confirmed PEP match returns `status: 'PEP_IDENTIFIED'` and `disposition: 'REVIEW_REQUIRED'`, demonstrating proper EDD routing instead of crude rejection.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `06_compliance_screening_workspace.png`: Displays active sanctions source register, freshness status, fail-safe screening controls, and PEP EDD triage workflow.
