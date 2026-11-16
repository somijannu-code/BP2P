# CUSTOMER RISK ASSESSMENT & RATING ENGINE SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/compliance/screening.ts` (`CustomerRiskAssessmentEngine`)  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Regulatory Context & Objectives

In accordance with **RBI Master Direction — Know Your Customer (KYC) Direction, 2025 §53**:
- Regulated Entities must categorize customers into **Low**, **Medium**, and **High** risk tiers based on objective, deterministically evaluated criteria.
- Risk parameters must encompass customer identity, geographical location, social/financial status, nature of business activity, and banking information.
- The risk rating determines the depth of due diligence (CDD vs. EDD), onboarding approval authority, and the frequency of periodic KYC updates.

---

## 2. Deterministic Scoring Matrix

The scoring engine evaluates each applicant across four independent risk dimensions, yielding a normalized aggregate score between $0$ and $100$:

$$\text{Aggregate Risk Score} = W_{\text{PEP}} + W_{\text{Occ}} + W_{\text{Income}} + W_{\text{Geo}} + W_{\text{Bureau}}$$

| Dimension | Risk Factors & Criteria | Points Allocated |
| :--- | :--- | :--- |
| **PEP Status** | Confirmed or Declared Politically Exposed Person | **+50 points** |
| | Close Associate / Family Member of PEP | **+30 points** |
| | Non-PEP | **0 points** |
| **Occupation / Business** | Cash-intensive business, gems/jewelry, real estate, money changers | **+25 points** |
| | Self-employed professional / Independent consultant | **+10 points** |
| | Salaried executive / Public sector employee / Registered professional | **0 points** |
| **Income & Source of Funds** | Unverifiable cash source / High income declaration without ITR | **+20 points** |
| | High income with partial documentation | **+10 points** |
| | Salaried bank credit / Audited financials verified | **0 points** |
| **Geographic Jurisdiction** | High-risk border district / FATF grey/black listed origin | **+25 points** |
| | Tier-2 / Tier-3 standard domestic jurisdiction | **+5 points** |
| | Major metropolitan banking center | **0 points** |
| **Credit History / Bureau** | Clean credit history / Credit Score $\ge 750$ | **-5 points** (Mitigant) |
| | Default history / Written off debts / DPD $\ge 90$ | **+15 points** |

---

## 3. Risk Tier Categorization & Action Thresholds

```mermaid
graph LR
    A[Total Score: 0 - 100] --> B{Threshold Classification}
    B -- Score < 30 --> C[LOW RISK]
    B -- 30 <= Score < 60 --> D[MEDIUM RISK]
    B -- Score >= 60 OR PEP Flag --> E[HIGH RISK]
    
    C --> F[Standard CDD | 10-Yr KYC Refresh | Automated Clearance]
    D --> G[Standard CDD + Bank Corroboration | 8-Yr KYC Refresh]
    E --> H[Mandatory EDD | Senior Sign-off | 2-Yr KYC Refresh]
```

### 3.1 Low Risk (Score: $0 - 29$)
- **Profile**: Salaried individuals with verified domestic bank accounts, clear identity documents, low borrowing amounts, zero PEP association.
- **Operational Treatment**: Standard CDD; automated straight-through processing if identity corroboration succeeds.
- **Review Cycle**: Mandatory KYC refresh every 10 years.

### 3.2 Medium Risk (Score: $30 - 59$)
- **Profile**: Self-employed professionals, retail business owners, higher borrowing levels within statutory caps, non-resident Indian lenders.
- **Operational Treatment**: Standard CDD supplemented by bank statement analysis (3 months) and business registration corroboration.
- **Review Cycle**: Mandatory KYC refresh every 8 years.

### 3.3 High Risk (Score: $\ge 60$ or Overriding PEP Flag)
- **Profile**: Any Politically Exposed Person (overriding rule), entities with complex cross-border ownership, cash-intensive businesses, border district operations, or sanctions potential matches.
- **Operational Treatment**:
  - **Mandatory Enhanced Due Diligence (EDD)**.
  - Source of wealth and source of funds verification.
  - Dual-control sign-off (Maker and Senior Checker approval).
- **Review Cycle**: Mandatory KYC refresh every 2 years; continuous transaction monitoring.

---

## 4. Explainable Scoring Engine Output

To prevent "black-box" compliance decisions and satisfy regulatory auditability, `CustomerRiskAssessmentEngine.evaluate()` generates a structured, human-readable breakdown:

```json
{
  "participantId": "3b2e7a10-c481-4207-9b21-4f9e15a99901",
  "aggregateScore": 65,
  "riskTier": "HIGH",
  "factors": [
    {
      "dimension": "PEP_STATUS",
      "declared": true,
      "scoreContribution": 50,
      "reason": "Affirmative declaration: Holds senior public legislative office."
    },
    {
      "dimension": "OCCUPATION",
      "declared": "BUSINESS_OWNER",
      "scoreContribution": 10,
      "reason": "Retail trade business entity."
    },
    {
      "dimension": "GEOGRAPHY",
      "declared": "DELHI_NCR",
      "scoreContribution": 5,
      "reason": "Standard domestic metropolitan region."
    }
  ],
  "eddMandated": true,
  "eddReasons": [
    "PEP status mandates Senior Management approval and Enhanced Due Diligence under RBI KYC Directions §41.",
    "Aggregate risk score (65) exceeds High Risk threshold (60)."
  ],
  "evaluatedAt": "2026-11-16T12:00:00.000Z",
  "engineVersion": "1.0.0"
}
```

---

## 5. Storage & Dynamic Re-Assessment

- Risk ratings are persisted in `customer_profiles.risk_category` and detailed in `aml_risk_evaluations`.
- Trigger events for automated re-assessment:
  - Material change in declared income or occupation.
  - Loan request exceeding ₹5,00,000.
  - Periodic KYC refresh anniversary.
  - Any adverse screening alert or suspicious transaction report (STR).
