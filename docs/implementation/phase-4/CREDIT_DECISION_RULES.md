# Credit Decision Rules & Adverse Action Codes
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Regulatory Context

Under the RBI Fair Practices Code for NBFCs and Digital Lending Guidelines:
1. Every credit decision must be deterministic, auditable, and explainable.
2. Rejection decisions must be accompanied by explicit **Adverse Action Reason Codes** to inform the applicant why their request was denied.
3. Applicants denied credit are granted a statutory **Cooling-Off Period** (typically 90 days) before resubmission.

---

## 2. Catalog of Adverse Action Codes

| Code | Categorization | Failure Reason Description | Remedial / Recovery Guidance |
| :--- | :--- | :--- | :--- |
| `ADV-REG-001` | Statutory Cap | Aggregate borrowings across all P2P platforms exceed ₹50,000. | Pay off existing P2P loans before applying. |
| `ADV-BUR-001` | Credit Bureau | TransUnion CIBIL score is below the institutional cutoff of 600. | Improve credit history through on-time repayments. |
| `ADV-BUR-002` | Delinquency | Bureau report reflects 30+ DPD delinquencies or write-offs in last 12M. | Rectify outstanding overdue balances on bureau. |
| `ADV-LEV-001` | High FOIR | Calculated Fixed Obligation to Income Ratio (FOIR) exceeds 55.00%. | Reduce existing monthly debt obligations. |
| `ADV-INC-001` | Income Threshold | Verified net monthly income is below minimum viable platform cutoff. | Reapply with co-borrower or higher proven income. |
| `ADV-EMP-001` | Employment Vintage | Insufficient vintage at current employer or business entity (< 6 months). | Reapply after completing 6 months tenure. |
| `ADV-KYC-001` | Identity Verification | Discrepancy between PAN database name and bank account holder name. | Align name in bank records with Income Tax PAN. |

---

## 3. Policy Execution Rule Sets

The engine operates on versioned policies stored in `underwriting_rule_sets`:
- **Current Active Policy:** `CRD_POL_2025_V1`
- **Max FOIR:** 5,500 bps (55.00%)
- **Min Score for Auto-Approval:** 700 / 1000
- **Min Score for Manual Review:** 600 / 1000
- **Cutoff Score for Auto-Rejection:** < 600 / 1000
- **Score Reversion:** If an applicant's FOIR is between 50.01% and 55.00%, a 50-point leverage penalty is deducted.
