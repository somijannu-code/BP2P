# End-to-End Lender User Journey & Lifecycle Specification

**Document Reference:** `docs/product-spec/phase-2/LENDER_USER_JOURNEY.md`  
**Classification:** UX, Process Engineering & Regulatory Lifecycle  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** Strict Fiduciary Transparency; Zero Misleading "Spendable Wallets"; Explicit Individual Borrower Approvals

---

## 1. Architectural Guardrails for Lender Experience

1. **No "Spendable Wallet" Balance:** Under the 2025 Directions, platforms must never depict a generic customer wallet that mimics a prepaid payment instrument (PPI) or bank deposit. Unallocated funds residing in **Escrow 1** are clearly designated as *"Unallocated Funds in Trustee Escrow Account"* with bank transaction references.
2. **Affirmative Individual Consent:** Lenders must affirmatively review and approve each individual loan recipient; automated, opaque pooling or unilateral investment allocation by platform bots is strictly prohibited.
3. **Transparent Risk Disclosure:** The absence of DICGC insurance and the non-guaranteed nature of debt recovery is highlighted at onboarding and during each loan commitment.

---

## 2. Step-by-Step 28-Stage Lender Lifecycle

```mermaid
flowchart TD
    subgraph "Phase 1: Discovery & Onboarding (Steps 1-10)"
        S1["1. Landing Page & Risk Warning"] --> S2["2. Mobile Registration"]
        S2 --> S3["3. OTP Verification"]
        S3 --> S4["4. Identity & Digilocker eKYC"]
        S4 --> S5["5. NSDL PAN Verification"]
        S5 --> S6["6. Bank Penny-Drop Validation"]
        S6 --> S7["7. Nominee Registration"]
        S7 --> S8["8. Financial Suitability Assessment"]
        S8 --> S9["9. Exposure Declarations & CA Check"]
        S9 --> S10["10. Statutory Risk Acceptance"]
    end

    subgraph "Phase 2: Discovery & Selection (Steps 11-16)"
        S10 --> S11["11. Lender Dashboard Access"]
        S11 --> S12["12. Marketplace Discovery"]
        S12 --> S13["13. Anonymized Borrower View"]
        S13 --> S14["14. Credit Profile & Scorecard"]
        S14 --> S15["15. Loan Terms & Schedule"]
        S15 --> S16["16. APR & Fee Schedule Review"]
    end

    subgraph "Phase 3: Execution & Funding (Steps 17-20)"
        S16 --> S17["17. Individual Loan Approval"]
        S17 --> S18["18. Multiparty Contract eSign"]
        S18 --> S19["19. Escrow 1 Fund Transfer"]
        S19 --> S20["20. Disbursement Confirmation"]
    end

    subgraph "Phase 4: Servicing & Portfolio (Steps 21-28)"
        S20 --> S21["21. Outstanding Principal Tracking"]
        S21 --> S22["22. Monthly EMI Realization"]
        S22 --> S23["23. Late Payment Alerts"]
        S23 --> S24["24. Recovery & Legal Updates"]
        S24 --> S25["25. Reconciled Statements"]
        S25 --> S26["26. Tax (TDS/Form 16A) Reports"]
        S26 --> S27["27. Grievance Management"]
        S27 --> S28["28. Account Deactivation/Closure"]
    end
```

---

### Phase 1: Registration, Verification & Suitability (Steps 1 to 10)

#### Step 1: Landing Page & Statutory Risk Notice
- **Action:** User lands on `/lender`.
- **System Presentation:** Overview of P2P lending as an alternative asset class. Non-dismissible statutory warning: *"P2P investments are unsecured and carry default risk. No guaranteed return. Not a bank deposit."*

#### Step 2: Mobile Registration
- **Action:** User enters 10-digit Indian mobile number.
- **Validation:** Must match Indian telecom regex (`^[6-9]\d{9}$`).

#### Step 3: OTP Verification
- **Action:** User receives 6-digit SMS OTP via regulated DLT route; enters OTP within 120 seconds.
- **Fail Closed:** 5 consecutive failures triggers a 60-minute account lockout.

#### Step 4: Identity & Digilocker eKYC
- **Action:** User authenticates via Digilocker OAuth flow.
- **System Extraction:** Full legal name, date of birth, gender, and address.
- **Security Control:** System computes SHA-256 hash of Aadhaar XML and stores only the last 4 digits (`XXXX-XXXX-1234`) and UIDAI reference token. Raw 12-digit Aadhaar is purged immediately.

#### Step 5: NSDL PAN Verification
- **Action:** User inputs PAN.
- **System Check:** Automated API query against NSDL. Checks status (`VALID`), verifies name match against Aadhaar record using Levenshtein distance ($\ge 85\%$).
- **Exception:** Mismatched name routes application to `MANUAL_KYC_QUEUE`.

#### Step 6: Bank Account Verification (Penny Drop)
- **Action:** User provides Account Number and IFSC.
- **System Check:** ₹1 Penny-Drop API executed via NPCI partner. Returns registered account holder name.
- **Enforcement:** The validated account is designated as the **Registered Escrow Return Account**. All future distributions and refunds must return exclusively to this verified account.

#### Step 7: Nominee Registration
- **Action:** User designates a primary nominee (Name, Relationship, DOB, Contact). Mandatory under RBI Fair Practices Code for retail investor protection.

#### Step 8: Financial Suitability Assessment
- **Action:** User completes brief investor profile (Annual Income, Investment Horizon, Risk Tolerance, Prior Asset Allocation).
- **Control:** Flags aggressive investment profiles for retail investors with low risk tolerance; delivers targeted educational material.

#### Step 9: Aggregate P2P Exposure Declarations & Net Worth Check
- **Action:** User declares existing P2P exposure across all other platforms.
- **Regulatory Gate:**
  - If proposed platform investment + outside exposure $\le ₹10,00,000$: Accepts self-declaration.
  - If proposed platform investment + outside exposure $> ₹10,00,000$: System requires upload of a Chartered Accountant Net Worth Certificate verifying net worth $\ge ₹50,00,000$. Account cannot invest until verified by Compliance Officer.
  - If total exposure $> ₹50,00,000$: System hard-blocks further allocation.

#### Step 10: Statutory Risk Acceptance & Terms Execution
- **Action:** User reviews and digitally signs the Platform Master Terms of Service, Fair Practices Code, and Non-Guaranteed Risk Disclosure.

---

### Phase 2: Marketplace Discovery & Selection (Steps 11 to 16)

#### Step 11: Lender Dashboard Access
- **Display:** Clean, un-sloped dashboard showing: Active Invested Capital, Monthly Realized Returns, Overall Portfolio DPD Distribution, and Unallocated Escrow 1 Balance.
- **Strict UI Control:** Labeled clearly as *"Funds in Trustee Escrow (Escrow 1)"*, never as "Platform Cash Wallet".

#### Step 12: Marketplace Discovery
- **Action:** User filters available loans by Risk Tier (`Grade A` to `Grade E`), Tenure (3 to 36 months), APR (12% to 28%), and Purpose (Education, Medical, Business).

#### Step 13: Anonymized Borrower Detail Viewing
- **Display:** Anonymized Profile (e.g., `Borrower #BL-9042`, Age 32, City Tier-1, Software Engineer, Monthly Net Salary ₹95,000). Zero PII or employer contact info exposed.

#### Step 14: Credit Risk Profile & Scorecard
- **Display:** Detailed risk scorecard breakdown: Bureau Score Category, Debt-to-Income / FOIR ratio, Historical Cheque Bounce count, and Platform Assigned Rating.

#### Step 15: Loan Terms & Amortization Schedule
- **Display:** Total loan amount requested, funding progress percentage, monthly EMI date, and full month-by-month principal/interest breakdown.

#### Step 16: APR & Transparent Platform Fees
- **Display:** Exact Annualized Percentage Rate (APR), gross expected yield, platform facilitation fee (fixed percentage or rupee amount), and estimated net yield.

---

### Phase 3: Loan Approval, Funding & Disbursement (Steps 17 to 20)

#### Step 17: Individual Borrower Approval
- **Action:** Lender selects investment slice (minimum ₹500, maximum ₹50,000 per borrower cap). Clicks "Review & Approve Loan".
- **System Record:** Immutable ledger records affirmative lender intent:
  `RecordLenderApproval(lender_id, loan_id, slice_amount_paise)`.

#### Step 18: Multiparty Loan Contract Digital Signing
- **Action:** Lender reviews auto-generated loan agreement PDF (specifying Borrower, Lender, Trustee, and Platform); signs via electronic click-wrap OTP.

#### Step 19: Fund Transfer to Escrow 1
- **Action:** Lender transfers funds directly from registered bank account to **Trustee Escrow 1 Virtual Account** via UPI / NetBanking / NEFT.
- **Rule:** Direct deposit only; zero third-party credit card or PPI funding allowed.

#### Step 20: Disbursement Confirmation
- **Action:** Once loan reaches 100% funding and borrower cooling-off window expires:
- **System Action:** Platform sends instruction to Bank Trustee:
  `ExecuteDisbursement(loan_id, verified_borrower_account)`.
- **Lender Alert:** Lender receives UTR reference, loan activation date, and first EMI due date.

---

### Phase 4: Servicing, Collections & Account Management (Steps 21 to 28)

#### Step 21: Outstanding Principal Tracking
- **Display:** Real-time amortization tracker reflecting actual reducing principal balance updated after each realized repayment.

#### Step 22: Monthly Repayment Realization
- **Action:** When borrower's EMI clears into **Trustee Escrow 2**:
- **System Action:** System calculates lender's exact pro-rata share down to the paisa. Instructs Trustee to transfer realized funds directly to Lender's verified bank account (or retain in Escrow 1 if lender has opted into automated reinvestment).

#### Step 23: Late Repayment Alerts
- **Notification:** If an EMI is overdue at T+1, lender receives status alert: *"Loan #BL-9042 payment delayed; borrower contacted under Fair Practices Code."*

#### Step 24: Default & Recovery Status Updates
- **Display:** If loan transitions to `SMA-1`, `SMA-2`, or `NPA`, lender views transparent recovery updates (e.g., Telephonic contact made, NACH re-presented, legal notice issued under Section 138 / Section 25).

#### Step 25: Account Statements & Reconciliation
- **Action:** Lender downloads monthly and annual reconciled statements detailing gross interest, fees deducted, principal returned, and closing outstanding balances.

#### Step 26: Tax Reporting & TDS Certificates
- **Action:** System aggregates annual interest earnings and TDS deducted by corporate/institutional borrowers; exports Form 16A data.

#### Step 27: Complaint & Grievance Registration
- **Action:** Lender can lodge formal grievance via portal. Ticket is assigned an SLA; escalates to Grievance Redressal Officer if unaddressed.

#### Step 28: Account Deactivation & Closure
- **Action:** Lender requests account closure.
- **Rule:** Permitted only when all active loan tranches are closed (principal fully repaid or formally written off) and Escrow 1 unallocated balance is ₹0.
