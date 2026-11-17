# LENDER END-TO-END WORKFLOW (STEPS 1–17)

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Regulatory Mandate:** RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370), Para 46 Risk Disclosure, Model A Invariants

---

## 1. Executive Summary & Model A Core Mandate

The Lender lifecycle is governed strictly by **Model A (Manual Marketplace & Explicit Individual Lender Selection)**.

The platform architecture strictly prevents:
1. **Zero Auto-Investment:** Any API request attempting automatic investment, algorithmic basket allocation, or rule-based auto-deployment returns HTTP 403 Forbidden.
2. **Zero Auto-Pooling:** Lender funds are held individually in trustee escrow and cannot be merged into an unsegregated investment pool.
3. **Single-Borrower Exposure Cap:** Across all active loans, a single lender cannot allocate more than ₹50,000 to the same individual borrower.
4. **Mandatory Individual Affirmative Consent:** Every investment slice requires an explicit affirmative user confirmation containing a signed acknowledgment of borrower risk, KFS parameters, and cap compliance.

```mermaid
flowchart TD
    subgraph Onboarding_Stage ["Lender Onboarding & Accreditation (Steps 1–6)"]
        L1["Step 1: Registration & KYC"] --> L2["Step 2: Profile & Self-Declaration"]
        L2 --> L3["Step 3: CA Net Worth Certificate Check"]
        L3 --> L4["Step 4: Para 46 Risk Declaration"]
        L4 --> L5["Step 5: Penny-Drop Bank Match"]
        L5 --> L6["Step 6: Escrow Funding"]
    end

    subgraph Selection_Stage ["Model A Marketplace & Selection (Steps 7–12)"]
        L6 --> L7["Step 7: Manual Marketplace Access"]
        L7 --> L8["Step 8: Filter & Risk Evaluation"]
        L8 --> L9["Step 9: Anonymized Loan Inspection"]
        L9 --> L10["Step 10: Slice Selection (<= ₹50k Cap)"]
        L10 --> L11["Step 11: Explicit Affirmative Consent"]
        L11 --> L12["Step 12: Slice Commitment"]
    end

    subgraph Servicing_Stage ["Syndication, Servicing & Returns (Steps 13–17)"]
        L12 --> L13["Step 13: Full Funding Lock"]
        L13 --> L14["Step 14: Disbursement Ingestion"]
        L14 --> L15["Step 15: Repayment Waterfall Share"]
        L15 --> L16["Step 16: Delinquency Visibility"]
        L16 --> L17["Step 17: Closure & Capital Return"]
    end
```

---

## 2. Detailed Step-by-Step Execution Journey

### Step 1: Lender Registration & Identity Verification
- **User Action:** Investor registers on platform via mobile and email.
- **Backend Action:** Inserts into `participants` (`role = 'LENDER'`, `status = 'ACTIVE'`). Assigns `lender_id` (e.g., `LDC-88419`).
- **KYC Requirement:** Submits PAN and Aadhaar. Passes CKYC verification and name matching.

### Step 2: Profile & Accredited Investor Self-Declaration
- **User Action:** Completes investor profile declaring investment experience, source of wealth, and annual income.
- **Accreditation Tiers:**
  - Standard Individual Lender: Aggregate platform lending capacity capped at ₹10,00,000 (10 Lakhs).
  - High Net Worth Individual (HNI): Aggregate platform lending capacity eligible up to ₹50,00,000 (50 Lakhs) subject to statutory CA certification.

### Step 3: Chartered Accountant (CA) Net Worth Certificate Verification
- **Regulatory Rule:** Under RBI NBFC-P2P Directions, any lender seeking to invest in excess of ₹10,00,000 across P2P platforms must produce a certificate from a practicing Chartered Accountant certifying a minimum net worth of ₹50,00,000.
- **Verification Workflow:** If declared investment capacity > ₹10 Lakhs, the platform requires upload of CA certificate with UDIN (Unique Document Identification Number).
- **Enforcement:** Until verified by Operations Checker, maximum investable capacity is clamped to ₹10,00,000.

### Step 4: Statutory Paragraph 46 Risk Declaration & Affirmative Acknowledgment
- **Mandatory RBI Disclosure:** Under Paragraph 46 of the Master Directions, the lender must affirmatively acknowledge:
  1. P2P lending is unsecured and carries risk of total loss of principal.
  2. The Reserve Bank of India does not accept any responsibility or guarantee about the platform’s financial soundness or the veracity of borrower statements.
  3. Returns are not guaranteed and there is no secondary market liquidity assurance.
- **Audit Record:** Lender cannot view marketplace listings until this declaration is affirmatively checked and digitally timestamped.

### Step 5: Bank Account & Penny-Drop Verification
- **User Action:** Submits lender bank account details for escrow withdrawals and interest credits.
- **Backend Action:** Initiates NPCI penny-drop verification via `BankVerificationService`.
- **Database Record:** Inserts into `bank_verification_requests` with `penny_drop_status = 'MATCHED'`.

### Step 6: Escrow Funding & Deposit to ICICI Trustee Collection Escrow
- **User Action:** Funds lender escrow wallet via simulated net banking / NEFT.
- **Accounting Posting:** Dual-entry journal entry:
  - Debit: `Trustee Collection Escrow Account (Asset)`
  - Credit: `Lender Available Escrow Balance (Liability)`
- **Safety Invariant:** Funds remain in trustee custody under ICICI Bank stewardship; platform has zero balance ownership.

### Step 7: Manual Marketplace Exploration (Model A Enforcement)
- **User Action:** Navigates to Manual P2P Marketplace (`?role=LENDER&tab=marketplace`).
- **Model A Verification:**
  - No auto-invest toggle or automated pooling option exists.
  - The UI explicitly highlights: *"Model A Manual Selection Mandate: You must personally inspect and select each individual loan."*
- **UI Evidence:** Verified in screenshot `06_lender_marketplace.png`.

### Step 8: Filter & Risk Grade Evaluation
- **User Action:** Filters loans by Risk Grade (A+, A, B, C), Tenure (Short: <=6m, Medium: 7-12m, Long: >12m), and Interest Rate.
- **Card Presentation:** Cards display Anonymized Borrower ID (`BOR-33102`), Risk Grade, FOIR, Tenor, Monthly Income Band, and Funding Progress bar.

### Step 9: Individual Loan Inspection
- **User Action:** Clicks "Inspect Loan" on a listing card.
- **Modal View:** Opens detailed Loan Inspection Modal displaying:
  - Underwriting Decision Factors (Bureau score: 780, Verified Income, FOIR: 17.91%).
  - Borrowing Purpose and Employment Profile.
  - Full Key Fact Statement (KFS) terms.
- **UI Evidence:** Verified in screenshot `07_loan_details.png`.

### Step 10: Loan Slice Selection & Single-Borrower ₹50,000 Cap Enforcement
- **User Action:** Enters desired investment slice amount (e.g., ₹25,000 / 2,500,000 paise).
- **Cap Enforcement Rule:** The platform checks the sum of all existing commitments from this lender to this borrower ID:
  $$\text{Existing Commitments} + \text{Proposed Slice} \le 50,000\text{ INR}$$
- **Rejection on Overflow:** If proposed amount exceeds ₹50,000, the system rejects the transaction with a clear error: `Single-borrower exposure limit of ₹50,000 exceeded`.

### Step 11: Explicit Affirmative Consent & KFS Acceptance
- **User Action:** Clicks "Proceed to Affirmative Consent".
- **Consent Modal:** Presents three mandatory individual checkboxes:
  1. *"I have reviewed the Key Fact Statement (KFS) and annualized percentage rate."*
  2. *"I affirmatively confirm my selection of this specific individual borrower slice under Model A."*
  3. *"I confirm my aggregate exposure to this borrower does not exceed ₹50,000."*
- **UI Evidence:** Verified in screenshot `08_explicit_lender_investment_confirmation.png`.

### Step 12: Slice Commitment & Escrow Ledger Reservation
- **User Action:** Clicks "Confirm & Commit Investment".
- **Backend Action:** Calls `InvestmentCommitService.commitSlice`:
  1. Validates lender available escrow balance.
  2. Reserves slice amount in escrow ledger.
  3. Inserts row in `loan_allocations` (`slice_amount_paise = 2500000`, `allocation_status = 'COMMITTED'`).
  4. Generates SHA-256 affirmative consent audit digest.

### Step 13: Full Funding Event & Syndication Lock
- **Syndication State:** When total committed slices equal `funding_target_paise`:
  - Listing status changes to `FULLY_FUNDED`.
  - Marketplace closes further commitments.
  - Loan advances to Origination Maker-Checker queue.

### Step 14: Disbursement Execution & Active Portfolio Ingestion
- **Disbursement:** Following independent checker approval and execution gate evaluation, loan disburses to borrower.
- **Portfolio Update:** Loan appears in Lender Portfolio Workspace (`?role=LENDER&tab=dashboard`).
- **UI Evidence:** Verified in screenshot `09_lender_portfolio.png`.

### Step 15: Monthly Repayment Waterfall Ingestion & Pro-Rata Share Credit
- **Repayment Event:** When borrower makes monthly EMI payment:
  - Repayment Allocation Service allocates Leg 2/3 (Interest) and Leg 4 (Principal).
  - Pro-rata share calculated based on lender's percentage ownership of the loan:
    $$\text{Lender Share} = \text{Total Repayment Leg} \times \left( \frac{\text{Lender Slice Paise}}{\text{Total Loan Principal Paise}} \right)$$
  - Lender escrow balance credited with pro-rata principal and net interest.

### Step 16: Delinquency Visibility & Collections Communication
- **Monitoring Portal:** Lender can view real-time servicing status (Current, SMA-0, SMA-1, SMA-2, NPA).
- **Fair Practices Code Invariant:** Lenders receive anonymized status reports but are strictly prohibited from contacting the borrower directly or initiating independent recovery actions.

### Step 17: Loan Closure, Final Return of Capital & Withdrawal
- **Full Payoff:** Upon final installment or early payoff, full invested principal and accrued interest are returned to lender escrow balance.
- **Withdrawal:** Lender can withdraw available escrow balance to their verified bank account via automated payment gateway payout rail.
