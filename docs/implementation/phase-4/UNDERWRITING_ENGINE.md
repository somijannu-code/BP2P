# Explainable Credit Assessment & Underwriting Rule Engine
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Underwriting Engine Architecture

The underwriting engine (`UnderwritingEngine`) is a server-side, deterministic credit evaluation framework. It computes an explainable 1,000-point scorecard, tests for hard regulatory and institutional knock-outs, assigns an institutional risk grade (Grade A to D), and handles operational maker-checker queues.

```mermaid
flowchart TD
    App[Submitted Loan Application] --> KO{Hard Knock-Out Checks}
    
    KO -->|Knock-out Triggered| REJ[Decision: REJECTED]
    KO -->|All Pass| SC[1000-Point Scorecard Evaluation]
    
    SC --> D1[Credit Bureau 300 pts]
    SC --> D2[Leverage & FOIR 250 pts]
    SC --> D3[Cashflow & Banking 200 pts]
    SC --> D4[Employment & Vintage 150 pts]
    SC --> D5[Identity & Fraud 100 pts]
    
    D1 & D2 & D3 & D4 & D5 --> AGG[Aggregate Score Calculation]
    
    AGG --> DEC{Score Threshold}
    DEC -->|Score >= 700| APP[Decision: APPROVED -> Generate Loan]
    DEC -->|Score 600 - 699| REV[Decision: MANUAL_REVIEW -> Maker-Checker Queue]
    DEC -->|Score < 600| REJ2[Decision: REJECTED -> Adverse Action Codes]
```

---

## 2. Hard Knock-Out Rules

Before computing the credit scorecard, the engine verifies the application against hard knock-out rules. Any failure results in immediate adverse rejection:

| Knock-Out Code | Rule Name | Description & Regulatory Basis |
| :--- | :--- | :--- |
| `KO-REG-001` | Statutory ₹50,000 Borrower Cap | Proposed loan + existing active platform borrowing exceeds ₹50,000. |
| `KO-REG-002` | Permissible Tenure Limits | Requested tenure is outside statutory/product bounds (3 to 36 months). |
| `KO-BUR-001` | Minimum Bureau Score | TransUnion CIBIL score is below 600 or exhibits written-off status. |
| `KO-LEV-001` | Excessive Leverage / FOIR | Post-loan Fixed Obligation to Income Ratio (FOIR) exceeds 55.00%. |

---

## 3. Scorecard Dimensions & Weights

Total possible score: **1,000 Points**.

1. **Credit Bureau Dimension (300 points / 30%):**
   - CIBIL $\ge 750$: 300 pts
   - CIBIL $700 - 749$: 240 pts
   - CIBIL $650 - 699$: 180 pts
   - CIBIL $600 - 649$: 120 pts
   - CIBIL $< 600$: 0 pts (Triggers `KO-BUR-001`)

2. **Leverage & FOIR Dimension (250 points / 25%):**
   - $\text{FOIR} \le 30\%$: 250 pts
   - $\text{FOIR} \le 40\%$: 200 pts
   - $\text{FOIR} \le 50\%$: 150 pts
   - $\text{FOIR} \le 55\%$: 100 pts
   - $\text{FOIR} > 55\%$: 0 pts (Triggers `KO-LEV-001`)

3. **Cashflow & Banking Stability (200 points / 20%):**
   - Income $\ge ₹60,000$/month: 200 pts
   - Income $\ge ₹40,000$/month: 160 pts
   - Income $\ge ₹25,000$/month: 120 pts
   - Income $< ₹25,000$/month: 80 pts

4. **Employment Vintage & Profile (150 points / 15%):**
   - Salaried (MNC / Listed / Govt): 150 pts
   - Salaried (Private SME / Startup): 120 pts
   - Self-Employed Professional: 100 pts
   - Other Business: 80 pts

5. **Identity & Fraud Verification (100 points / 10%):**
   - PAN verified + Bank match + KYC complete: 100 pts

---

## 4. Risk Grading & Recommended Interest Rates

| Total Score | Risk Grade | Decision | Benchmark Interest Rate (% p.a.) |
| :--- | :--- | :--- | :--- |
| **850 – 1000** | **Grade A** | Auto-Approve | 12.0% – 13.5% |
| **700 – 849** | **Grade B** | Auto-Approve | 13.5% – 15.0% |
| **600 – 699** | **Grade C / D** | Manual Review | 15.0% – 18.0% |
| **< 600** | **REJECT** | Reject | Adverse Action Issued |

---

## 5. Operations Maker-Checker Queue

For scores between 600 and 699, the engine inserts a record into `manual_review_tasks`. A senior operations analyst must independently review the applicant's banking statements and make an explicit maker-checker resolution (`APPROVE`, `REJECT`, or `REQUEST_INFO`) with audit notes.
