# Credit Assessment & Underwriting Specification

**Document Reference:** `docs/product-spec/phase-2/CREDIT_AND_UNDERWRITING_SPECIFICATION.md`  
**Classification:** Risk Governance & Quantitative Credit Policy  
**Governing Standard:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`) & Master Directions on Responsible Lending Conduct  
**Design Mandate:** Explainable Scorecards; Multi-Bureau Verification; Clear Adverse Action Reasons; Zero Black-Box Opacity

---

## 1. Credit Governance Principles

In compliance with the 2025 Directions, the platform must operate an objective, board-approved Credit Assessment and Underwriting Policy. Under Indian banking norms:
1. **No Single-Bureau Reliance:** A high credit bureau score alone does not guarantee creditworthiness. Assessment must synthesize bureau data, cash-flow banking statements, income stability, and existing leverage.
2. **Explainability & Non-Arbitrariness:** Every credit decision (approval, limit assignment, risk pricing, or rejection) must be explainable, deterministic, and traceable to specific policy rules.
3. **Transparent Rejection Disclosures:** Adverse actions must output standardized reason codes communicated to applicants in plain language.
4. **Statutory Caps Override Scoring:** Regardless of creditworthiness, no borrower may be approved for $> ₹10,00,000$ aggregate P2P debt or $> 36$ months tenure.

---

## 2. Input Variables & External Data Sources

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       CREDIT ASSESSMENT INPUT MATRIX                        │
├─────────────────────┬───────────────────────┬───────────────────────────────┤
│ Category            │ Primary Attributes    │ Data Source & Verification    │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ 1. Identity & Fraud │ Name, DOB, Age, Phone,│ NSDL PAN API, Digilocker XML, │
│    Integrity        │ Address, Device Hash  │ Hunter Fraud Check, AML watch │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ 2. Credit Bureau    │ Score, Tradelines,    │ CIBIL / Experian / CRIF /     │
│    Tradeline History│ DPD history, Inquiries│ Equifax via CIC API partner   │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ 3. Cash-Flow &      │ Salary Credits, ABB,  │ Account Aggregator (AA) /     │
│    Banking Health   │ Inward Cheque Bounces │ 6 Months Bank Statement Parser│
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ 4. Employment &     │ Employer Name, Vintage│ EPFO UAN Verification API /   │
│    Stability        │ Designation, Sector   │ Corporate Domain Email Auth   │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ 5. Leverage &       │ Existing EMIs, FOIR,  │ Bureau Tradelines + Bank      │
│    Affordability    │ Requested Loan Amount │ Statement Debit Matching      │
└─────────────────────┴───────────────────────┴───────────────────────────────┘
```

---

## 3. Explainable Risk Scorecard Methodology

The platform scores applicants on a 1,000-point scale across five structured dimensions:

### 3.1 Scorecard Weights

$$\text{TotalCreditScore} = \sum_{i=1}^{5} w_i \times S_i$$

| Dimension | Description | Max Points | Weight ($w_i$) |
|:---|:---|:---:|:---:|
| **$S_1$: Credit Bureau Track Record** | Score quality, vintage, credit mix (secured vs unsecured) | 300 | 30% |
| **$S_2$: Leverage & FOIR** | Fixed Obligation to Income Ratio, current active loans | 250 | 25% |
| **$S_3$: Banking Behavior & Cash Flow**| Salary consistency, average bank balance, zero returns | 200 | 20% |
| **$S_4$: Employment & Income Vintage** | Employer tier, job stability, years of experience | 150 | 15% |
| **$S_5$: Identity & Fraud Score** | Match consistency, device velocity, fraud database check| 100 | 10% |
| **Total** | | **1,000** | **100%** |

---

## 4. Risk Grading & Pricing Matrix

Applicants scoring $\ge 600$ are categorized into Risk Grades defining loan terms and interest pricing:

| Score Range | Risk Grade | Risk Profile | Permitted Loan Amount Range | Max Tenure | Indicative Interest Rate (Reducing) | APR Range (Inclusive of Fees) |
|:---:|:---:|:---|:---:|:---:|:---:|:---:|
| **850 – 1,000** | **Grade A** | Prime / Low Risk | ₹50,000 to ₹5,00,000 | 36 Months | 12.0% – 14.5% | 13.5% – 16.2% |
| **750 – 849** | **Grade B** | Near Prime / Moderate | ₹30,000 to ₹3,50,000 | 36 Months | 15.0% – 18.0% | 17.0% – 20.5% |
| **680 – 749** | **Grade C** | Standard Risk | ₹20,000 to ₹2,00,000 | 24 Months | 19.0% – 23.0% | 21.5% – 26.0% |
| **600 – 679** | **Grade D** | High Risk / Monitored | ₹15,000 to ₹1,00,000 | 12 Months | 24.0% – 28.0% | 27.5% – 32.0% |
| **< 600** | **REJECT** | Unacceptable Risk | ₹0 (Declined) | — | — | — |

*Note: All rates and APRs represent annualized reducing balance calculations. Zero flat-rate quotes.*

---

## 5. Hard Knock-Out & Rejection Decision Rules

Regardless of the aggregate score, any candidate matching a **Knock-Out Trigger** is immediately declined:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            KNOCK-OUT TRIGGERS                               │
├─────────────┬──────────────────────────────────────────┬────────────────────┤
│ Trigger Code│ Condition                                │ Adverse Action Msg │
├─────────────┼──────────────────────────────────────────┼────────────────────┤
│ KO-REG-001  │ Aggregate P2P Debt > ₹10,00,000          │ Max P2P limit met  │
│ KO-REG-002  │ Requested Tenure > 36 Months             │ Max tenure exceeded│
│ KO-BUR-001  │ Bureau Score < 620 (or -1/NTC with no AA)│ Score below policy │
│ KO-BUR-002  │ Active 60+ DPD write-off in past 12 mos  │ Delinquent history │
│ KO-BNK-001  │ > 2 Inward Cheque/NACH Bounces in 90 days│ Unstable cash flow │
│ KO-LEV-001  │ Calculated FOIR > 55%                    │ Debt ratio exceeded│
│ KO-FRD-001  │ PAN name vs Aadhaar mismatch (<85%)      │ Identity mismatch  │
│ KO-FRD-002  │ Hunter Fraud Flag / High-risk device     │ Fraud anomaly flag │
└─────────────┴──────────────────────────────────────────┴────────────────────┘
```

---

## 6. Affordability & FOIR Calculation Specification

Under the Board-Approved Underwriting Policy, loan sizing is strictly governed by the borrower's disposable surplus:

$$\text{NetMonthlyIncome (NMI)} = \text{VerifiedMedianSalaryCredits}(\text{Past 6 Months})$$

$$\text{ExistingMonthlyObligations (EMO)} = \sum \text{ActiveTradelineEMIs} + \text{UnreportedBankingDebits}$$

$$\text{MaxPermissibleNewEMI} = (\text{NMI} \times 0.55) - \text{EMO}$$

If $\text{MaxPermissibleNewEMI} \le 0$, the loan is declined under `REJ_INSUFFICIENT_FOIR_HEADROOM`.

---

## 7. Manual Underwriting Queue & Review Triggers

Applications meeting borderline thresholds are routed to the **Credit Analyst Worklist**:
1. Bureau score between 650 and 680 with strong salary cash flow.
2. Address verification discrepancy (permanent Aadhaar address differs from current rental agreement).
3. Employer not in primary verified company master list (requires salary slip and bank statement cross-matching).

**Maker-Checker Mandate:** Any credit analyst override must be counter-signed by a **Senior Credit Manager** before a loan can be listed on the marketplace.

---

## 8. Auditability & Adverse Action Tracking

- **Immutable Decision Log:** Every underwriting evaluation writes an immutable audit record:
  ```json
  {
    "evaluation_id": "eval_789123",
    "borrower_id": "bor_456",
    "policy_version": "CRD_POL_2025_V1",
    "calculated_score": 732,
    "assigned_grade": "GRADE_C",
    "foir_calculated": 0.442,
    "knockout_checks_passed": true,
    "decision": "APPROVED",
    "evaluated_at": "2026-11-16T13:00:00Z",
    "evaluator_type": "AUTOMATED_RULE_ENGINE"
  }
  ```
- **Adverse Action Notice:** Rejected applicants receive an automated email within 24 hours citing the primary factual reasons for decline and providing the contact email of the Credit Review Cell for appeals.
