# BENEFICIAL OWNERSHIP IDENTIFICATION: STATUTORY THRESHOLDS & SENIOR MANAGING OFFICIAL (SMO) GOVERNANCE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/kyc/business.ts`, `src/components/admin/ComplianceAmlWorkspace.tsx`  
**Governing Authorities & Statutory Regulations:**
1. Prevention of Money-Laundering (Maintenance of Records) Rules, 2005 (PML Rules 2005), Rule 9(3)
2. Prevention of Money-Laundering (Maintenance of Records) Amendment Rules, 2023 (Gazette Notification G.S.R. 163(E) dated 7 March 2023)
3. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Section 34
**Date:** November 2026  
**Status:** **REMEDIATED & STATUTORILY COMPLIANT**

---

## 1. Statutory Context & The 2023 Regulatory Shift

Identifying the ultimate natural person who owns or controls a legal entity (the Beneficial Owner or "BO") is a foundational requirement under the Prevention of Money Laundering Act, 2002.

Historically, Indian regulations permitted higher ownership thresholds (25% for companies, 15% for partnerships). However, under the **PML (Maintenance of Records) Amendment Rules, 2023** (effective March 2023) and reaffirmed in the **RBI KYC Master Directions 2025 Section 34**, India aligned with FATF standards by drastically reducing thresholds:
- Company controlling ownership threshold lowered from 25% to **more than 10%**.
- Partnership firm threshold lowered from 15% to **more than 10%**.
- Trust threshold established at **10% or more**.

### The Phase 7 Implementation Deficiencies
1. **Uniform Hardcoded 25% Threshold:** Phase 7 applied a single, obsolete 25% threshold across all corporate entities, failing to reflect the amended PML Rules.
2. **Missing Entity Nuances:** Failed to differentiate between strict greater-than ($> 10\%$) for companies/partnerships and greater-than-or-equal-to ($\ge 10\%$) for trusts.
3. **Absence of Senior Managing Official (SMO) Protocol:** When no single individual owned $> 10\%$, the system failed or threw an error rather than executing the statutory Senior Managing Official fallback mandated by Rule 9(3)(a)(ii).

---

## 2. Remediated Entity-Specific Statutory Threshold Matrix

The remediated `BusinessKycService` in `src/lib/kyc/business.ts` implements exact legal thresholds measured in basis points ($100\text{ bps} = 1\%$):

| Entity Constitution | Statutory Authority | Legal Threshold | Basis Points (bps) | Operator | Statutory Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Private Limited Company** | PML Rule 9(3)(a)(i) | **10%** | `1000 bps` | **Strictly Greater Than ($>$)** | Shares, capital, or profits |
| **Public Unlisted Company** | PML Rule 9(3)(a)(i) | **10%** | `1000 bps` | **Strictly Greater Than ($>$)** | Shares, capital, or voting rights |
| **Partnership Firm** | PML Rule 9(3)(b) | **10%** | `1000 bps` | **Strictly Greater Than ($>$)** | Capital or profits |
| **Limited Liability Partnership (LLP)** | PML Rule 9(3)(b) | **10%** | `1000 bps` | **Strictly Greater Than ($>$)** | Contribution or profits |
| **Unincorporated Association / BOI** | PML Rule 9(3)(c) | **15%** | `1500 bps` | **Strictly Greater Than ($>$)** | Property, capital, or profits |
| **Trust** | PML Rule 9(3)(e) | **10%** | `1000 bps` | **Greater Than or Equal ($\ge$)** | Beneficial interest in trust property |

---

## 3. Statutory Evaluation Hierarchy & SMO Fallback

Under Rule 9(3), the determination of beneficial ownership follows a non-negotiable sequential ladder:

```mermaid
flowchart TD
    ENTITY_IN["Legal Entity Profile (Articles, Shareholding Ledger, KYC)"] --> TEST1["Test 1: Controlling Ownership Interest"]
    
    TEST1 --> THRESHOLD{"Any natural person owns > 10% (or >= 10% for Trust)?"}
    THRESHOLD -->|"Yes"| IDENTIFIED["Identified as Beneficial Owner(s)"]
    THRESHOLD -->|"No"| TEST2["Test 2: Control Through Other Means (Rule 9(3)(a)(ii))"]
    
    TEST2 --> CTRL{"Any person exercises control via voting rights, agreements, veto?"}
    CTRL -->|"Yes"| CTRL_IDENTIFIED["Identified as Controlling BO"]
    CTRL -->|"No"| TEST3["Test 3: Senior Managing Official (SMO) Fallback"]
    
    TEST3 --> SMO_CHECK{"Natural person holding CEO, MD, or Whole-Time Director role?"}
    SMO_CHECK -->|"Identified"| SMO_RECORD["Record Senior Managing Official as Statutory BO"]
    SMO_CHECK -->|"Missing / Unverified"| BLOCK_ONBOARD["Block Onboarding: Unverified Governance Structure"]
    
    IDENTIFIED --> CHAIN_CHECK{"Is ownership held via intermediary entities?"}
    CHAIN_CHECK -->|"Direct"| VERIFY_INDIVIDUAL["Execute Individual KYC & AML on Natural Person"]
    CHAIN_CHECK -->|"Indirect / Layered"| TRACE_CHAIN{"Can chain be traced to natural person?"}
    TRACE_CHAIN -->|"Yes"| VERIFY_INDIVIDUAL
    TRACE_CHAIN -->|"Opaque / Blocked"| REJECT_OPAQUE["Block Onboarding: Untraceable Ownership Chain"]
```

### 3.1 The Senior Managing Official (SMO) Rule
Under Rule 9(3)(a)(ii) and Section 34(b) of the RBI KYC Directions:
- Where no natural person is identified under Test 1 (ownership $> 10\%$) or Test 2 (contractual control), the Reporting Entity **must** identify the relevant natural person who holds the position of **Senior Managing Official (SMO)**.
- The platform captures the SMO's full KYC dossier (PAN, Aadhaar/DigiLocker, Address), Board resolution designating their executive authority, and Director Identification Number (DIN).

### 3.2 Detection of Opaque or Untraceable Ownership Chains
If the ownership register reveals holding entities incorporated in non-cooperative jurisdictions, shell holding vehicles, or entities with bearer shares where the ultimate natural beneficial owner cannot be determined:
- The system flags `ownershipChainUntraceable: true`.
- Onboarding is automatically suspended.
- The case is escalated to the Principal Compliance Officer (PCO) for mandatory SAR (Suspicious Activity Report) evaluation.

---

## 4. Verification & Test Evidence

Verified in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Private Limited Threshold:** Confirmed statutory threshold is $> 10\%$ (`1000 bps`) citing PML Rule 9(3)(a).
- **Partnership Threshold:** Confirmed statutory threshold is $> 10\%$ (`1000 bps`) citing PML Rule 9(3)(b).
- **Trust Threshold:** Confirmed statutory threshold is $\ge 10\%$ (`1000 bps`) citing PML Rule 9(3)(e).
- **Untraceable Chain Protection:** Confirmed that an entity with opaque intermediate holding structures is flagged as non-compliant and prohibited from onboarding.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `07_beneficial_ownership_review.png`: Shows multi-layer shareholding visualization, statutory threshold compliance indicators, SMO designation records, and AML screening integration.
