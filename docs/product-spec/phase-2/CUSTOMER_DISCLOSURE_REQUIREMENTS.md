# Customer & Public Disclosure Requirements Specification

**Document Reference:** `docs/product-spec/phase-2/CUSTOMER_DISCLOSURE_REQUIREMENTS.md`  
**Classification:** Statutory Disclosures, Fair Practices & Transparency Architecture  
**Governing Standard:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`), RBI Guidelines on Digital Lending & Fair Practices Code  
**Design Mandate:** Non-Negotiable Transparency; Standardized Key Fact Statement (KFS); Zero Misleading Advertising

---

## 1. Statutory Disclosure Framework

The Reserve Bank of India mandates strict transparency standards across three distinct visibility domains:
1. **Disclosures to Lenders** (Prior to investment and on ongoing basis).
2. **Disclosures to Borrowers** (Prior to loan commitment and within KFS).
3. **Public Disclosures** (Available to all visitors on the public portal).

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       STATUTORY DISCLOSURE TAXONOMY                         │
├───────────────────────┬─────────────────────────┬───────────────────────────┤
│ LENDER DISCLOSURES    │ BORROWER DISCLOSURES    │ PUBLIC DISCLOSURES        │
├───────────────────────┼─────────────────────────┼───────────────────────────┤
│ - Borrower Risk Grade │ - Lender category &     │ - Credit scoring          │
│   & Credit Score      │   approved amounts      │   methodology summary     │
│ - Loan Purpose & Term │ - Interest rate & APR   │ - Grievance mechanism &   │
│ - APR & Fee Deductions│ - Key Fact Statement    │   GRO contact details     │
│ - Default Risk & Zero │ - Cooling-off period    │ - Historical delinquency  │
│   Return Guarantee    │ - Total cost of credit  │   by DPD & write-offs     │
│ - Loss of Principal   │ - Privacy: Lender names │ - Business model &        │
│   warning             │   & contacts excluded   │   CoR registration status │
└───────────────────────┴─────────────────────────┴───────────────────────────┘
```

---

## 2. Mandatory Disclosures to Lenders

Prior to individual loan approval, the platform must present the following facts on every loan card and approval confirmation dialog:

### 2.1 Anonymized Borrower Information
- **Allowed Data:** Anonymized Identifier (`Borrower #BL-7712`), Age, Gender, City Tier (e.g., Tier-1 / Metro), Industry/Profession (e.g., IT Services), Verified Monthly Income Bracket (e.g., ₹75,000–₹1,00,000).
- **Strictly Excluded Data:** Borrower full legal name, physical home/office address, mobile number, email, Aadhaar number, PAN, and specific employer name.

### 2.2 Financial & Risk Terms
- **Loan Details:** Purpose, Requested Principal, Term in Months, and Monthly EMI.
- **Credit Risk Profile:** Platform Risk Grade (`Grade A` to `Grade D`), Platform Credit Score (300–1,000), and Bureau Score Category.
- **Yield & Fees:** Nominal Interest Rate (reducing balance), Annualized Percentage Rate (APR), Platform Facilitation Fee (rupees and percentage), Estimated Net Yield.

### 2.3 Non-Dismissible Statutory Risk Notice
Displayed before loan commitment:
> [!WARNING]
> **STATUTORY RISK DISCLOSURE TO LENDERS (RBI 2025 DIRECTIONS)**  
> 1. P2P lending is an unsecured lending marketplace and carries a significant risk of borrower default.  
> 2. The platform, the Reserve Bank of India, and the Government of India **do not guarantee or assure** the repayment of principal or payment of interest.  
> 3. Lenders may lose a part or the entire principal amount invested.  
> 4. Diversification across multiple borrowers mitigates single-name concentration risk but **does not eliminate credit risk or guarantee returns**.  
> 5. Investment in P2P lending is not covered by the Deposit Insurance and Credit Guarantee Corporation (DICGC).

---

## 3. Mandatory Disclosures to Borrowers

### 3.1 Transparent Loan Terms & Offer Breakdown
Before accepting a loan offer, borrowers must be presented with:
1. **Lender Mapping Summary:** Discloses that the loan will be funded by multiple registered peer lenders (e.g., "Funded by 15 individual retail lenders"). Lenders' personal names, contact info, and addresses are strictly concealed to protect lender privacy.
2. **Total Cost of Credit:** All fees, taxes, and interest charges itemized in rupees.

### 3.2 Standardized Key Fact Statement (KFS)
In strict conformity with the RBI Digital Lending Directions, the KFS must include:

| Section | Parameter | Sample Value |
|:---|:---|:---:|
| **1. Loan Particulars** | Sanctioned Loan Amount | ₹1,00,000 |
| | Net Disbursed Amount | ₹97,640 |
| | Loan Tenure | 24 Months |
| | Number of Installments | 24 |
| | Monthly Installment (EMI) | ₹4,778 |
| | Type of Interest Rate | Reducing Balance |
| **2. Annual Percentage Rate** | Nominal Interest Rate | 13.50% p.a. |
| | **Annual Percentage Rate (APR)** | **15.82% p.a.** |
| **3. Fee Breakdown** | Platform Facilitation Fee | ₹2,000 |
| | Goods and Services Tax (GST 18%) | ₹360 |
| | Verification & Documentation Fee | ₹0 |
| | Prepayment / Foreclosure Charges | **NIL** (Statutory Rule) |
| **4. Delinquency Charges** | Late Payment Administrative Fee | ₹350 per bounce |
| **5. Statutory Rights** | Cooling-Off / Look-Up Period | **3 Calendar Days** |
| | Grievance Redressal Officer | Name, Phone, Email, Office Address |

---

## 4. Public Web Portal Disclosures

The platform must maintain a permanently accessible, unauthenticated **Regulatory Disclosures** portal containing:

### 4.1 Business Model & Registration Details
- Full legal corporate name, Corporate Identification Number (CIN), Registered Office Address.
- Reserve Bank of India Certificate of Registration (CoR) number and date of issuance.
- Categorical declaration: *"The company is a Non-Banking Financial Company - Peer to Peer Lending Platform (Base Layer). The Reserve Bank of India does not accept any responsibility or guarantee about the financial soundness of the platform."*

### 4.2 Credit Scoring & Assessment Methodology Summary
- Summary of how borrowers are evaluated across bureau history, cash-flow stability, employment vintage, and FOIR affordability.
- Explanation of Risk Grades (`Grade A` through `Grade D`).

### 4.3 Quarterly Portfolio Health & Delinquency Performance
Published within 15 calendar days following the close of each quarter:
- Total Disbursed Loans (Count and Rupee Value).
- Active Outstanding Portfolio.
- Delinquency Aging Breakdown:
  - Performing / Current (0 DPD)
  - SMA-0 (1–30 DPD)
  - SMA-1 (31–60 DPD)
  - SMA-2 (61–90 DPD)
  - Non-Performing Assets (NPA, $>90$ DPD)
- Historical Principal & Interest Loss / Write-Off Percentages.

### 4.4 Grievance Redressal Mechanism & Escalation Matrix
- Tier-1: Customer Support Desk (Email, Phone, In-App).
- Tier-2: Principal Grievance Redressal Officer (Name, Telephone, Email, Physical Office).
- Tier-3: Escalation to the **Reserve Bank Integrated Ombudsman Scheme** (Direct URL to RBI CMS portal: `https://cms.rbi.org.in`).
