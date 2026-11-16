# ANTI-MONEY LAUNDERING (AML), CDD & EDD WORKFLOW SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/compliance/screening.ts` & `src/lib/compliance/maker-checker.ts`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Regulatory Context & Statutory Mandates

The Anti-Money Laundering (AML), Customer Due Diligence (CDD), and Enhanced Due Diligence (EDD) frameworks are engineered in strict compliance with:
- **Prevention of Money Laundering Act, 2002 (PMLA)** and **Prevention of Money-Laundering (Maintenance of Records) Rules, 2005**: Mandating customer identification, beneficial ownership determination, and suspicious transaction reporting.
- **RBI Master Direction — Know Your Customer (KYC) Direction, 2025 (Updated)**:
  - **§14–§18 (Customer Identification Procedure - CIP)**: Verification of identity and address through Officially Valid Documents (OVDs).
  - **§40–§42 (Politically Exposed Persons - PEPs)**: Senior management approval and Enhanced Due Diligence for PEP relationships.
  - **§53–§56 (Ongoing Due Diligence & Transaction Monitoring)**: Continuous review of risk classifications and transaction profiles.
- **Unlawful Activities (Prevention) Act, 1967 (UAPA) Section 51A**: Prohibition on making funds available to designated terrorist individuals/entities.
- **Financial Action Task Force (FATF) Recommendations 10, 12, 16**: Standards on customer due diligence, PEPs, and wire transfers.

---

## 2. Customer Due Diligence (CDD) Framework

Every participant (borrower, individual lender, institutional lender, or partner) undergoes mandatory Standard CDD prior to onboarding:

```mermaid
flowchart TD
    A[Customer Application] --> B[Customer Identification Procedure]
    B --> C[OVD Corroboration & Digital KYC]
    C --> D[Automated Sanctions & PEP Screening]
    D --> E[Deterministic Customer Risk Scoring]
    E --> F{Risk Level}
    F -- Low / Medium --> G[Standard CDD Cleared]
    F -- High / PEP / Sanctions Hit --> H[Trigger Enhanced Due Diligence]
    G --> I[KYC_VERIFIED]
    H --> J[Compliance Maker Review]
    J --> K[Compliance Checker Approval]
    K -- Approved --> I
    K -- Rejected --> L[KYC_REJECTED / Suspicious Report]
```

### 2.1 Minimum CDD Requirements
1. **Natural Persons**:
   - Legal name corroboration against Government ID (NSDL PAN database).
   - Date of birth and gender corroboration.
   - Address verification via Officially Valid Document (OVD): Passport, Driving License, Voter ID, or Digilocker Masked Aadhaar XML.
   - Bank account ownership validation via Penny Drop (IMPS) with fuzzy name match ($\ge 70\%$).
   - Explicit declaration of PEP status and source of funds/wealth.
2. **Legal Persons & Juridical Entities**:
   - Registration/Incorporation certificate (MCA/ROC).
   - Permanent Account Number (PAN) in entity name.
   - Constitution documents (MOA/AOA, Partnership Deed, Trust Deed).
   - Resolution of the Board of Directors or governing body authorizing P2P platform participation.
   - Identification of all Ultimate Beneficial Owners (UBOs) holding $\ge 10\%$ ownership or control (PMLA Rule 9(3)).

---

## 3. Enhanced Due Diligence (EDD) Framework

Enhanced Due Diligence is an escalated supervisory protocol triggered deterministically by risk scoring or compliance alerts.

### 3.1 Mandatory EDD Triggers
- **Politically Exposed Persons (PEPs)**: Self-declared or identified PEP matches (or immediate family members/close associates).
- **High-Risk Risk Assessment Score**: Score $\ge 60/100$ based on jurisdiction, occupation, or high income-to-loan ratios.
- **Institutional / Corporate Borrowers**: All non-individual corporate applicants.
- **High-Value Exposure**:
  - Borrowers requesting single or aggregate borrowings $\ge ₹5,00,000$ (50% of the ₹10L statutory ceiling).
  - Lenders declaring aggregate investments $\ge ₹10,00,000$ (mandating CA Net-Worth Certificate per RBI §6(1)(i)).
- **Adverse Screening Hits**: Potential name matches on sanctions watchlists requiring human false-positive clearance.

### 3.2 EDD Execution Steps
1. **Source of Funds & Wealth Corroboration**:
   - Collection of audited financial statements, income tax returns (ITR-V for past 2 years), or certified bank account statements (6 months).
   - Verification of legitimate origin of invested funds (for lenders) or repayment capacity (for borrowers).
2. **Senior Management Approval**:
   - EDD cases cannot be cleared by automated algorithms.
   - Requires formal review by a Compliance Officer (Maker) and final sign-off by a designated Senior Checker (`chk_maker_checker_distinct`).
3. **Enhanced Periodic Monitoring**:
   - Low-risk accounts: KYC refreshed every 10 years.
   - Medium-risk accounts: KYC refreshed every 8 years.
   - High-risk / PEP accounts: KYC refreshed every 2 years with continuous transaction surveillance.

---

## 4. Maker-Checker Segregation of Duties for AML

Under Section 14 of the RBI P2P Directions and internal risk policies, no single employee or automated process can unilaterally override an AML alert:

```
+---------------------------------------------------------------------------------+
|                       MAKER-CHECKER AML DUAL-CONTROL WORKFLOW                   |
+---------------------------------------------------------------------------------+
|                                                                                 |
|  [AML Alert Raised]                                                             |
|         │                                                                       |
|         ▼                                                                       |
|  [Compliance Maker] (Role: COMPLIANCE / AUDITOR)                                 |
|         │                                                                       |
|         ├─ Analyzes matching score, OVD documents & source of wealth            |
|         ├─ Gathers corroborating evidence                                       |
|         └─ Submits Recommendation: "APPROVE_WITH_EDD" or "CONFIRM_SUSPICIOUS"   |
|         │                                                                       |
|         ▼                                                                       |
|  [Compliance Checker] (Role: ADMIN / COMPLIANCE_OFFICER)                        |
|         │                                                                       |
|         ├─ CONSTRAINT: checker_id != maker_id (Enforced in DB and API)          |
|         ├─ Performs independent verification of evidence                        |
|         └─ Final Decision: "CHECKER_APPROVED" or "CHECKER_REJECTED"             |
|                                                                                 |
+---------------------------------------------------------------------------------+
```

### Segregation Enforcement Invariants
- Database constraint: `CONSTRAINT chk_maker_checker_distinct CHECK (checker_id IS NULL OR checker_id != maker_id)`.
- Server-side validation: API returns HTTP 400 `CANNOT_APPROVE_OWN_CASE` if `session.userId === case.maker_id`.
- Immutable Audit Trail: Every recommendation, justification text, and decision timestamp is recorded in `compliance_cases`.

---

## 5. Ongoing Monitoring & Suspicious Transaction Reporting (STR)

1. **Transaction Velocity & Pattern Monitoring**:
   - Rapid layering or structured repayments (smurfing below reporting thresholds).
   - Loan funding patterns inconsistent with declared income or net worth.
2. **FIU-IND Reporting Architecture**:
   - Red-flagged transactions or confirmed sanctions hits generate internal STR draft records.
   - All records retained for a minimum of 5 years post-account closure in compliance with PMLA Section 12(1).
