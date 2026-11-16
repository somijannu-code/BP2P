# Loan Product & Pricing Specification

**Document Reference:** `docs/product-spec/phase-2/LOAN_PRODUCT_AND_PRICING_SPECIFICATION.md`  
**Classification:** Financial Product Engineering & Pricing Architecture  
**Governing Standard:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`) & RBI Guidelines on Digital Lending (2022/2025)  
**Design Mandate:** Board-Approved Pricing Policies; Transparent Annualized Percentage Rate (APR); Zero Return Guarantees

---

## 1. Product Catalogue Overview

Under the 2025 Directions, P2P lending platforms may only facilitate **clean, unsecured personal and business credit**. Secured loans, international loans, and credit cards are strictly outside the permitted regulatory scope.

The platform establishes three standardized loan products:
1. **Prime Personal Loan (PPL):** For salaried individuals (Emergency, Medical, Education, Home Improvement).
2. **Short-Term Micro Personal Loan (SMPL):** For small-ticket bridge credit (Tenure 3 to 12 months).
3. **Small Business / Merchant Working Capital Loan (SBWL):** For GST-registered sole proprietors and MSMEs.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       LOAN PRODUCT PORTFOLIO SUMMARY                        │
├─────────────────────┬───────────────────────┬───────────────────────────────┤
│ Product Name        │ Target Borrower       │ Permitted Amount & Tenure     │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ Prime Personal Loan │ Salaried Professionals│ ₹50,000 to ₹5,00,000          │
│ (PPL)               │ (Income $\ge$ ₹35K)   │ 12 to 36 Months               │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ Micro Personal Loan │ Salaried Individuals  │ ₹15,000 to ₹60,000            │
│ (SMPL)              │ (Income $\ge$ ₹20K)   │ 3 to 12 Months                │
├─────────────────────┼───────────────────────┼───────────────────────────────┤
│ Merchant Working    │ MSME / Sole Prop      │ ₹50,000 to ₹7,50,000          │
│ Capital Loan (SBWL) │ (GST & ITR Verified)  │ 6 to 24 Months                │
└─────────────────────┴───────────────────────┴───────────────────────────────┘
```

---

## 2. Product Specifications

### 2.1 Product 1: Prime Personal Loan (PPL)

- **Eligibility Criteria:**
  - Age: 21 to 58 years; Resident Indian.
  - Employment: Minimum 12 months total work experience; $\ge 6$ months in current organization.
  - Net Monthly Salary: Minimum ₹35,000 credited via bank transfer.
  - Credit Bureau Score: $\ge 700$.
- **Permitted Loan Amount:** ₹50,000 (5,000,000 paise) to ₹5,00,000 (50,000,000 paise).
- **Tenure:** 12, 18, 24, 30, or 36 Months. (Max 36M statutory cap).
- **Interest Pricing (Reducing Balance):** 12.0% to 18.0% p.a. based on assigned Risk Grade.
- **Platform Facilitation Fee:** 1.5% to 2.5% of loan principal (+ applicable 18% GST), deducted upfront from loan disbursement or paid directly via Escrow.
- **Repayment Method:** Monthly EMI via NPCI eNACH or UPI AutoPay 2.0.
- **Prepayment / Foreclosure Policy:** Zero foreclosure penalty (RBI Fair Practices Code). Interest charged only up to the exact date of settlement.

---

### 2.2 Product 2: Short-Term Micro Personal Loan (SMPL)

- **Eligibility Criteria:**
  - Age: 21 to 55 years; Resident Indian.
  - Net Monthly Income: Minimum ₹20,000.
  - Credit Bureau Score: $\ge 640$ (or New-to-Credit with verified 6-month salary credits).
- **Permitted Loan Amount:** ₹15,000 (1,500,000 paise) to ₹60,000 (6,000,000 paise).
- **Tenure:** 3, 6, 9, or 12 Months.
- **Interest Pricing (Reducing Balance):** 19.0% to 26.0% p.a.
- **Platform Facilitation Fee:** Flat ₹750 or 2.5% of loan principal (whichever is higher) + 18% GST.
- **Repayment Method:** Monthly EMI via eNACH / UPI AutoPay.

---

### 2.3 Product 3: Small Business / Merchant Working Capital Loan (SBWL)

- **Eligibility Criteria:**
  - Entity: Sole Proprietorship, Partnership, or One Person Company.
  - Business Vintage: Minimum 24 months of verified operations.
  - Annual Turnover: $\ge ₹15,00,000$ verified via GST returns and 12 months current bank statements.
  - Credit Bureau Score: Commercial bureau score $\ge 680$ and promoter personal score $\ge 680$.
- **Permitted Loan Amount:** ₹50,000 to ₹7,50,000. (Always subject to ₹10,00,000 aggregate P2P cap).
- **Tenure:** 6, 12, 18, or 24 Months.
- **Interest Pricing (Reducing Balance):** 15.0% to 22.0% p.a.
- **Platform Facilitation Fee:** 2.0% to 3.0% of loan principal + 18% GST.
- **Repayment Method:** Bi-weekly or Monthly EMI via eNACH mandate on business current account.

---

## 3. Annualized Percentage Rate (APR) Calculation Standard

In compliance with the **RBI Guidelines on Digital Lending**, every loan quote must compute and disclose the all-inclusive APR:

### 3.1 The APR Formula
The APR is the internal rate of return ($r_{apr}$) that equates the net disbursement amount with the present value of all future repayment installments:

$$\text{NetDisbursement} = \sum_{t=1}^{n} \frac{\text{EMI}_t}{(1 + r_{apr})^t}$$

Where:
- $\text{NetDisbursement} = \text{Principal} - (\text{UpfrontPlatformFee} + \text{DocumentationCharges} + \text{Taxes})$
- $\text{EMI}_t$ = Monthly repayment amount at month $t$.
- $n$ = Number of installments.
- $\text{APR} = 12 \times r_{apr} \times 100\%$

### 3.2 Sample APR Comparison Table (Shown in Borrower KFS)

| Parameter | Case A: Grade A Prime (₹1,00,000 / 24M) | Case B: Grade C Standard (₹1,00,000 / 24M) |
|:---|:---:|:---:|
| **Loan Principal** | ₹1,00,000 | ₹1,00,000 |
| **Nominal Interest Rate (Reducing)** | 13.5% p.a. | 21.0% p.a. |
| **Monthly EMI** | ₹4,778 | ₹5,139 |
| **Platform Processing Fee (excl GST)**| ₹2,000 (2.0%) | ₹2,500 (2.5%) |
| **GST on Processing Fee (18%)** | ₹360 | ₹450 |
| **Net Disbursed to Bank Account** | **₹97,640** | **₹97,050** |
| **Total Interest Payable** | ₹14,672 | ₹23,336 |
| **Total Repaid by Borrower** | ₹1,14,672 | ₹1,23,336 |
| **Effective APR** | **15.82%** | **23.94%** |

---

## 4. Fee & Revenue Policy Invariants

1. **Upfront Disclosure:** No hidden fees, membership subscription charges, or un-disclosed convenience levies.
2. **Fixed-Amount or Fixed-Proportion Pricing:** Fees must follow a predictable board-approved matrix.
3. **No Fees Contingent on Recovery:** The platform facilitation fee is an administrative service charge for marketplace matching and underwriting. Under RBI rules, platforms cannot charge contingent "success fees" that mimic credit risk participation.
4. **Transparent Lender Platform Fee:** Lenders are charged a flat management fee (e.g., 1.0% of realized cash flows) to cover trustee escrow administration and CIC reporting.

---

## 5. Delinquency & Penal Charges Policy

Under the **RBI Fair Lending Practice – Penal Charges in Loan Accounts (2024/2025)**:
1. **Penal Charges, Not Penal Interest:** Penalty for late payment must be levied strictly as an administrative "Penal Charge", not compounded as "Penal Interest" added to the principal balance.
2. **Reasonable & Proportionate:** Late payment fee is capped at a board-approved flat rate (e.g., ₹250 to ₹500 per default occurrence) and must be clearly disclosed in the KFS.
3. **Zero Capitalization:** Penal charges must never be added to the principal to generate interest-on-penalties.
