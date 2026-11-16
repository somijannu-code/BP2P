# Comprehensive Product Requirements Document (PRD)

**Document Reference:** `docs/product-spec/phase-2/PRODUCT_REQUIREMENTS_DOCUMENT.md`  
**Classification:** Enterprise Fintech Product Specification  
**Version:** 2.0 (Phase 2 Master Baseline)  
**Governing Standard:** Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Scope:** Modules A through T (Public, Lender, Borrower, Matching, Escrow, Core Banking, Servicing, Operations)

---

## 1. Document Structure & Traceability

This document establishes functional requirements across all 20 modules of the platform. Every functional requirement carries:
- **Unique Identifier:** e.g., `PRD-LND-001`, `PRD-BOR-001`, `PRD-ESC-001`.
- **Priority Tier:** `P0` (Statutory / Critical Path MVP), `P1` (Production Standard), `P2` (Advanced Optimization).
- **Testable Acceptance Criteria:** Verifiable pass/fail statements.

---

## 2. Module Specifications (A through T)

### Module A: Public Website & Transparency Portal

#### Objective
Deliver public educational content, transparency disclosures, and participant onboarding funnels adhering strictly to RBI Fair Practices Code and Digital Lending Directions.

#### Requirements
- **`PRD-PUB-001` (Priority: P0): Statutory Disclosure Display**
  - **Action:** System renders a persistent public "Regulatory Disclosures" page.
  - **Content:** Regulated Entity CoR number, Registered Office, Board-approved credit assessment methodology, grievance redressal matrix with Grievance Redressal Officer (GRO) contact details, and RBI Sachet portal link.
  - **Acceptance Criteria:** Page loads in under 1.5s; all contact emails and phone numbers are verified; links to RBI Ombudsman scheme are live and unblocked.
- **`PRD-PUB-002` (Priority: P0): Non-Assurance Risk Banner**
  - **Action:** Prominently display the non-dismissible statutory risk warning on the homepage hero and footer:
    > *"P2P lending is subject to credit risk of default by borrowers. Return of principal or payment of interest is not guaranteed by the platform or the Reserve Bank of India. Funds are not deposits covered by DICGC."*
  - **Acceptance Criteria:** Visible without scrolling on standard desktop and mobile viewports; zero promises of guaranteed yields or fixed returns.
- **`PRD-PUB-003` (Priority: P1): Quarterly Portfolio Performance Disclosures**
  - **Action:** Automatically publish quarterly portfolio performance metrics: total disbursed loans, active loans, DPD delinquency buckets (SMA-0, SMA-1, SMA-2, NPA), and historical principal write-off percentages.
  - **Acceptance Criteria:** Data derived directly from the reconciled general ledger; zero hardcoded marketing statistics.

---

### Module B: Lender Application & Onboarding

#### Objective
Enable Indian resident retail and institutional lenders to register, verify identity, declare aggregate exposures, and access the lending marketplace.

#### Requirements
- **`PRD-LND-001` (Priority: P0): Mobile & Aadhaar eKYC Verification**
  - **Action:** Lender submits 10-digit mobile number, verifies via 6-digit OTP, and performs Aadhaar verification via Digilocker XML flow.
  - **Control:** System extracts name, DOB, and masked Aadhaar (`XXXX-XXXX-1234`). Full 12-digit Aadhaar is never stored (UIDAI Section 29 compliance).
  - **Acceptance Criteria:** Rejects non-Indian numbers; locks out after 5 invalid OTP attempts; verifies Digilocker cryptographic signature.
- **`PRD-LND-002` (Priority: P0): NSDL PAN Validation & Name Matching**
  - **Action:** Lender inputs 10-character PAN. System queries NSDL API.
  - **Rule:** Fuzzy string matching between PAN legal name and Aadhaar name must exceed 85% confidence score; otherwise routes to manual KYC queue.
  - **Acceptance Criteria:** Verified PAN record stored with SHA-256 hash; duplicate PAN registration strictly rejected.
- **`PRD-LND-003` (Priority: P0): Penny-Drop Bank Account Verification**
  - **Action:** Lender submits Bank Account Number and IFSC. System executes ₹1 penny-drop API.
  - **Rule:** Registered name on bank account must match verified PAN name. The verified account becomes the **Sole Permitted Destination** for all lender withdrawals and principal/interest returns.
  - **Acceptance Criteria:** Rejects mismatched account names; stores verified IFSC, bank name, and masked account number.
- **`PRD-LND-004` (Priority: P0): Statutory Exposure Declarations & Net Worth Check**
  - **Action:** Lender completes mandatory self-declaration of aggregate P2P investments across all platforms.
  - **Rule:**
    - If total platform exposure $\le ₹10,00,000$: System accepts electronic self-declaration.
    - If total platform exposure $> ₹10,00,000$: System mandates upload of a Chartered Accountant (CA) Certificate verifying net worth $\ge ₹50,00,000$. Account is flagged `PENDING_CA_AUDIT` until manual approval by Compliance Officer.
    - If total platform exposure $> ₹50,00,000$: System hard-blocks further investment requests (`ERR_STATUTORY_CAP_EXCEEDED`).
  - **Acceptance Criteria:** Lenders without approved CA certificate cannot allocate funds exceeding ₹10,00,000.

---

### Module C: Borrower Application & Eligibility Onboarding

#### Objective
Capture borrower applications, authenticate identity, verify income and bank accounts, and capture consent for credit bureau scoring.

#### Requirements
- **`PRD-BOR-001` (Priority: P0): Borrower Aadhaar & PAN KYC**
  - **Action:** Borrower completes Digilocker Aadhaar eKYC and NSDL PAN verification matching name and photo.
  - **Acceptance Criteria:** Rejects applicants under 21 years old; rejects invalid or non-individual PANs.
- **`PRD-BOR-002` (Priority: P0): Credit Information Bureau Consent & Pull**
  - **Action:** Borrower provides explicit, timestamped, digitally recorded consent to pull credit reports from CIBIL, Experian, CRIF High Mark, and Equifax.
  - **Rule:** System pulls credit report via API, extracts credit score, active tradelines, DPD history, and total existing unsecured loan obligations.
  - **Acceptance Criteria:** Consent log records IP, timestamp, user ID, and exact consent text. Bureau pull fails closed if consent record is absent.
- **`PRD-BOR-003` (Priority: P0): Bank Account & Cash-Flow Verification**
  - **Action:** Borrower links salary account via Account Aggregator (AA) framework or uploads 6 months of PDF bank statements.
  - **Rule:** System analyzes salary credits, average monthly balance (AMB), bounced cheques, and existing EMI debits.
  - **Acceptance Criteria:** Statement parser detects tampered PDFs; computes verified monthly disposable income.
- **`PRD-BOR-004` (Priority: P0): Aggregate Borrowing Cap Verification**
  - **Action:** System aggregates active P2P loan tradelines from bureau data and borrower self-declaration.
  - **Rule:** Aggregate outstanding borrowing across all P2P platforms must not exceed ₹10,00,000. Maximum tenure must not exceed 36 months.
  - **Acceptance Criteria:** System automatically rejects applications where `CurrentP2PDebt + RequestedLoan > 100000000 paise` (₹10 Lakh).

---

### Module D & E: Marketplace, Application Processing & Borrower Discovery

#### Objective
Present verified loan opportunities to lenders with transparent risk categorization while preventing unauthorized public scraping or borrower harassment.

#### Requirements
- **`PRD-MKT-001` (Priority: P0): Anonymized Borrower Loan Cards**
  - **Action:** Authenticated lenders view eligible loan listings displaying: Loan Purpose, Amount, Tenure, Assigned Risk Grade (e.g., Grade A to E), Platform Credit Score, Interest Rate, APR, and Monthly EMI.
  - **Rule:** Under no circumstances are borrower contact details, full legal names, physical addresses, or phone numbers exposed to lenders (privacy protection under RBI 2025 Directions).
  - **Acceptance Criteria:** Zero PII leakage in marketplace API responses.
- **`PRD-MKT-002` (Priority: P0): Concentration Control & Single Borrower Cap**
  - **Action:** When a lender selects a loan to fund:
  - **Rule:** Maximum investment by a single lender into a single loan/borrower is capped at **₹50,000** (5,000,000 paise).
  - **Acceptance Criteria:** UI input validation and API backend enforce `amount <= 5000000`. Any attempt to invest > ₹50,000 throws validation error `ERR_SINGLE_BORROWER_LIMIT`.

---

### Module F: Credit Assessment & Underwriting Engine

#### Objective
Evaluate applicant creditworthiness using an objective, explainable, and board-approved risk scorecard.

#### Requirements
- **`PRD-CRD-001` (Priority: P0): Explainable Rule-Based Scorecard**
  - **Action:** Underwriting engine evaluates applicant across 5 risk dimensions:
    1. Bureau Score & Tradeline History (30% weight)
    2. Debt-to-Income / FOIR (Fixed Obligation to Income Ratio $\le 55\%$) (25% weight)
    3. Employment & Income Stability (20% weight)
    4. Banking Health & Cheque Bounce Frequency (15% weight)
    5. Identity & Fraud Anomalies (10% weight)
  - **Output:** Numerical Score (300–900), Risk Tier (`GRADE_A`, `GRADE_B`, `GRADE_C`, `GRADE_D`, `REJECT`), and Approved Loan Amount/Rate.
  - **Acceptance Criteria:** Scorecard output is 100% deterministic and reproducible; logs exact reason codes for rejections.
- **`PRD-CRD-002` (Priority: P0): Adverse Action Reason Codes**
  - **Action:** If an application is rejected or downgraded, system records standardized rejection codes (e.g., `REJ_FOIR_EXCEEDED`, `REJ_BUREAU_DPD_90`, `REJ_INSUFFICIENT_INCOME`).
  - **Acceptance Criteria:** Borrower receives transparent written communication explaining rejection factors without compromising proprietary fraud heuristics.

---

### Module G & H: Matching Engine & Individual Loan Approval

#### Objective
Facilitate non-discriminatory matching of willing lenders to approved borrowers, strictly upholding the November 2025 mandate for explicit, individual lender approval.

#### Requirements
- **`PRD-MAT-001` (Priority: P0): Prohibition of Automatic Pooling / Legacy FMPP**
  - **Rule:** The platform **must not** pool lender funds into blind, discretionary investment buckets promising fixed returns or automated liquidation.
  - **Acceptance Criteria:** All legacy FMPP endpoints and UI widgets are completely deprecated and removed.
- **`PRD-MAT-002` (Priority: P0): Rule-Governed Recommendation & Slicing Engine**
  - **Action:** Lenders define automated diversification criteria (e.g., "Recommend ₹500 slices across Grade A/B loans").
  - **Rule:** The engine generates a proposed allocation basket. Funds are **not** moved until the lender reviews the basket and executes affirmative digital consent.
  - **Acceptance Criteria:** No fund transfer occurs without an explicit, recorded lender authorization transaction.
- **`PRD-APP-001` (Priority: P0): Individual Lender Affirmative Consent**
  - **Action:** For every loan tranche, the lender receives an individual loan approval prompt displaying borrower grade, APR, tenure, and slice amount. Lender clicks "Approve & Allocate".
  - **Acceptance Criteria:** System creates an immutable `lender_approvals` record with `(lender_id, loan_id, slice_amount, approved_at, ip_address)`.

---

### Module I: Contract Generation, KFS & eSign Execution

#### Objective
Generate legally binding loan documentation, Key Fact Statements, and Aadhaar OTP eSignatures prior to fund movement.

#### Requirements
- **`PRD-CON-001` (Priority: P0): Standardized Key Fact Statement (KFS)**
  - **Action:** System compiles a KFS conforming to RBI Digital Lending Directions showing:
    - Loan Amount, Disbursement Amount, All Upfront Fees & Taxes.
    - Periodic Interest Rate, Annual Percentage Rate (APR).
    - Amortization schedule with exact monthly EMI dates and principal/interest split.
    - Cooling-off / look-up period terms (minimum 3 days).
  - **Acceptance Criteria:** Generated as PDF/A; borrower must explicitly accept prior to loan contract execution.
- **`PRD-CON-002` (Priority: P0): Multiparty Digital Loan Contract & Aadhaar eSign**
  - **Action:** System merges the loan agreement between the Borrower, the participating Lenders, and the Regulated Platform.
  - **Integration:** Digio / Leegality eSign API (Aadhaar OTP / ESP).
  - **Acceptance Criteria:** Digitally signed PDF with tamper-evident cryptographic hash stored in encrypted S3-compatible storage; audit log captures signers' IPs, timestamps, and certificate serials.

---

### Module J & K: Trustee Escrow Orchestration & Disbursement

#### Objective
Coordinate fund movement strictly through Bank-Promoted Trustee Escrow accounts, preventing any commingling of customer funds with platform operations.

#### Requirements
- **`PRD-ESC-001` (Priority: P0): Dual-Escrow Architecture Separation**
  - **Rule:**
    - **Escrow 1 (Lender Inflow & Disbursement Escrow):** Holds lender deposits; disburses ONLY to verified borrower bank accounts.
    - **Escrow 2 (Borrower Collection & Distribution Escrow):** Receives EMI repayments; distributes ONLY pro-rata to participating lenders' bank accounts.
    - Platform operating accounts have zero access to Escrow 1 or Escrow 2 capital.
  - **Acceptance Criteria:** Separate virtual account series and ledger asset accounts maintained; zero inter-escrow commingling.
- **`PRD-ESC-002` (Priority: P0): T+1 Bank Working Day Fund Movement Control**
  - **Rule:** Under the 2025 Directions, funds deposited into Escrow 1 cannot sit unallocated indefinitely. Funds must either be disbursed to an approved borrower or refunded to the lender's bank account within the prescribed regulatory aging window.
  - **Acceptance Criteria:** Automated daily aging monitor flags any Escrow 1 balance unallocated $> 1$ bank working day and initiates automated return to source account.
- **`PRD-DIS-001` (Priority: P0): Atomic Disbursement Execution**
  - **Action:** Upon 100% loan contract eSign completion and expiry of the cooling-off window:
  - **Rule:** Platform sends signed API instruction to Bank Trustee:
    `InitiateDisbursement(loan_id, verified_borrower_account, net_disbursement_amount)`.
  - **Acceptance Criteria:** Disbursement executes via NEFT/RTGS; updates loan status to `ACTIVE` only upon bank payment reference number (UTR) confirmation.

---

### Module L & M: Repayment Servicing, Collections & Recovery

#### Objective
Manage post-disbursement lifecycle, automated EMI collection via eNACH/UPI, proportional distribution, and ethical, non-harassing collections.

#### Requirements
- **`PRD-REP-001` (Priority: P0): eNACH / UPI AutoPay Mandate Presentation**
  - **Action:** System presents automated debit instruction against borrower's registered mandate at T-0 (due date).
  - **Acceptance Criteria:** Mandate presentation batched and dispatched through sponsor bank API at 04:00 IST on due date.
- **`PRD-REP-002` (Priority: P0): Proportional Waterfall Distribution**
  - **Action:** Upon realization of EMI funds in Escrow 2:
  - **Rule:** System calculates pro-rata principal and interest owed to each participating lender:
    $$\text{LenderShare}_i = \text{RealizedEMI} \times \left( \frac{\text{LenderInvestment}_i}{\text{TotalLoanPrincipal}} \right)$$
    Integer paise division with deterministic remainder allocation.
  - **Acceptance Criteria:** Sum of lender disbursements equals realized EMI minus statutory TDS and transparent platform facilitation fees.
- **`PRD-COL-001` (Priority: P0): Fair Practices Collections & Anti-Harassment Safeguards**
  - **Rule:** In compliance with the RBI Master Directions on Fair Practices Code:
    - Collection contact permitted ONLY between 08:00 IST and 19:00 IST.
    - Zero verbal abuse, threats, harassment, or contact with borrower's friends/relatives.
    - All collection calls recorded and logged in CRM with staff ID, duration, and disposition.
  - **Acceptance Criteria:** Telephony dialer blocks outbound collection calls outside permitted hours; staff audit log is tamper-evident.
- **`PRD-COL-002` (Priority: P0): Delinquency Bucketing & NPA Categorization**
  - **Rule:** System categorizes overdue loans:
    - 1–30 DPD: `SMA-0`
    - 31–60 DPD: `SMA-1`
    - 61–90 DPD: `SMA-2`
    - $>90$ DPD: `NPA` (Non-Performing Asset)
  - **Acceptance Criteria:** Automated daily classification batch job; logs status transitions and updates lender portfolio dashboards.

---

### Module N & O: Lender & Borrower Account Statements

#### Objective
Provide transparent, downloadable, tax-compliant account statements and annual summaries.

#### Requirements
- **`PRD-STM-001` (Priority: P0): Transparent Lender Portfolio Statement**
  - **Action:** Lender downloads monthly PDF/Excel statement detailing:
    - Total Capital Deployed, Principal Returned, Interest Earned, Platform Fees Paid.
    - Loan-by-loan status breakdown (Active, Closed, DPD bucket).
    - TDS deducted on interest earnings (Form 16A reconciliation).
  - **Acceptance Criteria:** Values match general ledger accounts exactly; zero discrepancies with bank credit records.
- **`PRD-STM-002` (Priority: P0): Borrower Loan Statement & No-Dues Certificate (NDC)**
  - **Action:** Borrower accesses repayment schedule showing past payments, UTR numbers, outstanding principal, and future EMI dates. Upon final repayment, system generates an automated, digitally signed **No-Dues Certificate**.
  - **Acceptance Criteria:** NDC generated within 48 hours of final payment realization; updates CIC bureau status to `CLOSED`.

---

### Module P & Q: Administrative Operations, Finance & Ledger Reconciliation

#### Objective
Equip operations, risk, finance, and internal audit teams with maker-checker controls and automated dual-escrow reconciliation.

#### Requirements
- **`PRD-ADM-001` (Priority: P0): Maker-Checker Workflow for High-Risk Actions**
  - **Rule:** High-risk actions (e.g., manual loan cancellation, manual refund, CA certificate approval, waiver of late fees) require two distinct authorized employees: Maker (initiates) and Checker (approves).
  - **Acceptance Criteria:** Maker cannot check their own request; audit trail captures both employee IDs and timestamps.
- **`PRD-REC-001` (Priority: P0): Automated Three-Way Escrow Reconciliation**
  - **Action:** Daily automated batch job executes three-way matching:
    1. Bank Trustee Escrow Account Statement (MT940 / API feed).
    2. P2P Orchestration Gateway Transaction Journal.
    3. Apache Fineract General Ledger Balances.
  - **Rule:** Any variance $> ₹0.00$ triggers a Critical Alert to Finance Officer and locks automated disbursement until resolved.
  - **Acceptance Criteria:** Reconciliation report generated daily at 06:00 IST; un-reconciled breaks tracked with aging tickets.

---

### Module R: Regulatory Compliance & CIC Reporting

#### Objective
Automate statutory compliance reporting to the Reserve Bank of India and Credit Information Companies.

#### Requirements
- **`PRD-CMP-001` (Priority: P0): Monthly Credit Bureau Export (TUDF Format)**
  - **Action:** System compiles standard TransUnion Data Format (TUDF) flat files for all active and closed borrower loans and transmits securely to CIBIL, Experian, Equifax, and CRIF High Mark.
  - **Acceptance Criteria:** 100% schema validation against TUDF 6.0 specs; zero format rejections by CIC validation engines.
- **`PRD-CMP-002` (Priority: P0): Automated RBI SBR Base-Layer Return Extract**
  - **Action:** System compiles quarterly financial metrics, leverage ratio ($\text{Total Outside Liabilities} / \text{Net Owned Funds}$), default rates, and complaint statistics for direct filing on the RBI COSMOS portal.
  - **Acceptance Criteria:** Extracts match audited general ledger reports; provides export in RBI-mandated XML/Excel formats.

---

### Module S: Grievance Management & Dispute Resolution

#### Objective
Provide structured dispute resolution adhering to the RBI Ombudsman Scheme and Fair Practices Code.

#### Requirements
- **`PRD-GRV-001` (Priority: P0): Ticket Lifecycle & SLA Enforcement**
  - **Action:** Borrowers and Lenders can register grievances via portal, email, or telephone.
  - **Rule:** System assigns unique Ticket ID; mandatory acknowledgement within 24 hours; resolution within 30 days. If unaddressed within 30 days, system displays direct escalation link to the **RBI Integrated Ombudsman**.
  - **Acceptance Criteria:** Ticket status visible in user portal; automated escalation alerts sent to Principal Grievance Officer at Day 7, Day 14, and Day 21.

---

### Module T: Analytics & Operational Intelligence

#### Objective
Deliver real-time operational observability, portfolio health monitoring, and liquidity tracking.

#### Requirements
- **`PRD-ANL-001` (Priority: P1): Real-Time Operational Cockpit**
  - **Action:** Management dashboard displays: Daily Inflow Volume, Disbursement Rate, Average Marketplace Match Time, Escrow Aging Distribution, and System Error Rates.
  - **Acceptance Criteria:** Refreshes within 60 seconds; role-based access restricts view to authorized executive personnel.
