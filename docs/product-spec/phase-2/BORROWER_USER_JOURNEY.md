# End-to-End Borrower User Journey & Lifecycle Specification

**Document Reference:** `docs/product-spec/phase-2/BORROWER_USER_JOURNEY.md`  
**Classification:** UX, Credit Risk & Borrower Servicing Lifecycle  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`) & RBI Guidelines on Digital Lending  
**Design Mandate:** Fair Practices Code; Upfront KFS & APR Transparency; Zero Dark Patterns or Guaranteed Approval Claims

---

## 1. Architectural Guardrails for Borrower Experience

1. **No Misleading Guarantees:** The platform strictly prohibits phrases like "Instant Approval in 2 Minutes" or "Guaranteed Loans". All approvals are subject to objective credit underwriting, fraud verification, and marketplace investor participation.
2. **Standardized Key Fact Statement (KFS):** Before any contract is signed, the borrower is presented with a standard KFS detailing the all-inclusive APR, monthly repayment schedule, late payment fees, and cooling-off terms.
3. **Cooling-Off / Look-Up Period:** In accordance with the RBI Digital Lending Directions, borrowers have an explicit statutory window (minimum 3 days for loans $\ge 7$ days tenure) to exit the loan without incurring any pre-payment penalty or interest charges.

---

## 2. Step-by-Step 30-Stage Borrower Lifecycle

```mermaid
flowchart TD
    subgraph "Phase 1: Verification & KYC (Steps 1-8)"
        B1["1. Registration & Loan Intent"] --> B2["2. Mobile OTP Authentication"]
        B2 --> B3["3. Aadhaar eKYC via Digilocker"]
        B3 --> B4["4. NSDL PAN Validation"]
        B4 --> B5["5. Residential Address Check"]
        B5 --> B6["6. Employment & Employer Verification"]
        B6 --> B7["7. Income Document / AA Consent"]
        B7 --> B8["8. Penny-Drop Bank Validation"]
    end

    subgraph "Phase 2: Underwriting & Assessment (Steps 9-13)"
        B8 --> B9["9. Explicit Credit Bureau Consent"]
        B9 --> B10["10. Automated Bureau Scorecard"]
        B10 --> B11["11. Cash-Flow & Bank Statement Analysis"]
        B11 --> B12["12. Aggregate P2P Debt Tally (Max ₹10L)"]
        B12 --> B13["13. Affordability & FOIR Calculation"]
    end

    subgraph "Phase 3: Offer, KFS & Contract (Steps 14-20)"
        B13 --> B14["14. Loan Amount & Purpose Submission"]
        B14 --> B15["15. Tenure Selection (Max 36M)"]
        B15 --> B16["16. Dynamic Loan Offer Generation"]
        B16 --> B17["17. APR & Transparent Fee Breakdown"]
        B17 --> B18["18. Key Fact Statement (KFS) Acceptance"]
        B18 --> B19["19. Marketplace Listing & Lender Mapping"]
        B19 --> B20["20. Multiparty Contract eSign (Aadhaar OTP)"]
    end

    subgraph "Phase 4: Servicing & Closure (Steps 21-30)"
        B20 --> B21["21. Escrow 1 Disbursement to Bank"]
        B21 --> B22["22. Repayment Schedule Issuance"]
        B22 --> B23["23. eNACH / UPI AutoPay Mandate Setup"]
        B23 --> B24["24. Automated Monthly EMI Debits"]
        B24 --> B25["25. Partial Repayment Handling"]
        B25 --> B26["26. Full Foreclosure / Prepayment"]
        B26 --> B27["27. Late Payment & Fair Collections"]
        B27 --> B28["28. Final Loan Closure"]
        B28 --> B29["29. Digitally Signed No-Dues Certificate"]
        B29 --> B30["30. Grievance Redressal & Support"]
    end
```

---

### Detailed Stage Breakdown

#### Step 1: Registration & Loan Intent
- **Action:** User accesses `/borrow` and inputs requested loan purpose and approximate amount.
- **Notice:** Mandatory Fair Practices disclosure: *"Loan approvals depend on credit assessment and lender matching. Interest rates and APR are personalized."*

#### Step 2: Mobile OTP Authentication
- **Action:** 10-digit mobile number authenticated via 6-digit SMS OTP (DLT compliant).

#### Step 3: Aadhaar eKYC via Digilocker
- **Action:** User authenticates via Digilocker.
- **Data Extracted:** Name, Gender, DOB, Address, Masked Aadhaar (`XXXX-XXXX-1234`).
- **Security Control:** Full 12 digits are discarded immediately; only UIDAI reference token is retained.

#### Step 4: NSDL PAN Validation
- **Action:** Instant query against NSDL. Verifies PAN validity; matches legal name against Aadhaar records ($\ge 85\%$ match score required).

#### Step 5: Residential Address Verification
- **Action:** Matches Digilocker address; allows borrower to submit utility bill or rental agreement if current residence differs from permanent Aadhaar address.

#### Step 6: Employment & Employer Verification
- **Action:** Captures Employer Name, Official Email, Designation, and Office Address.
- **Verification:** Verification email sent to official company email domain (or EPFO UAN verification API).

#### Step 7: Income Documentation & Account Aggregator (AA) Consent
- **Action:** Borrower provides digital consent to share 6 months of bank statements via the RBI-regulated Account Aggregator (AA) framework (or uploads tamper-checked e-PDF statements).

#### Step 8: Penny-Drop Bank Account Validation
- **Action:** ₹1 penny-drop executes against borrower's designated bank account.
- **Enforcement:** Account name must match verified PAN. This verified account is the **Sole Permitted Target** for loan disbursement and auto-debit registration.

#### Step 9: Explicit Credit Bureau Consent
- **Action:** Borrower checks non-preselected consent checkbox authorizing the platform to query CIBIL, Experian, Equifax, and CRIF High Mark.
- **Audit:** Records timestamp, IP address, and cryptographic signature of the consent payload.

#### Step 10: Automated Credit Assessment & Bureau Pull
- **System Action:** Queries CIC API; ingests bureau score, active tradeline count, recent enquiries, and 36-month delinquency history.

#### Step 11: Cash-Flow & Bank Statement Analysis
- **System Action:** Parser extracts average monthly salary, recurring EMI debits, cheque returns, and average bank balance (ABB).

#### Step 12: Aggregate P2P Debt Tally (Statutory Check)
- **Regulatory Gate:** System calculates total outstanding debt across all P2P platforms.
- **Rule:** If $\text{ExistingP2PDebt} + \text{RequestedLoan} > ₹10,00,000$, application is automatically capped or rejected (`ERR_MAX_BORROWER_P2P_LIMIT`).

#### Step 13: Affordability & FOIR Calculation
- **Rule:** Fixed Obligation to Income Ratio (FOIR) must not exceed 55%:
  $$\text{FOIR} = \frac{\text{ExistingMonthlyEMIs} + \text{NewProposedEMI}}{\text{VerifiedNetMonthlyIncome}} \le 0.55$$
- **Exception:** If $\text{FOIR} > 0.55$, requested loan amount is automatically adjusted downwards to eligible limit.

#### Step 14: Final Loan Amount Submission
- **Action:** Borrower reviews eligible amount bracket and confirms requested principal.

#### Step 15: Tenure Selection (Statutory Cap Check)
- **Action:** Borrower chooses tenure between 3 and 36 months (maximum statutory cap under 2025 Directions).

#### Step 16: Dynamic Loan Offer Generation
- **Display:** System presents approved loan amount, monthly EMI, interest rate, and assigned risk grade (`Grade A` to `Grade D`).

#### Step 17: APR & Transparent Fee Breakdown
- **Display:** Comprehensive table detailing:
  - Principal Loan Amount (e.g., ₹1,00,000)
  - Upfront Platform Facilitation Fee (e.g., ₹2,000 + 18% GST = ₹2,360)
  - Net Disbursement Amount (₹97,640)
  - Annual Percentage Rate (APR) (e.g., 18.4% reducing balance)

#### Step 18: Key Fact Statement (KFS) Acceptance
- **Action:** Borrower reviews standardized KFS document. Must check: *"I have read and understood the repayment terms, APR, and cooling-off policy."*

#### Step 19: Marketplace Listing & Lender Mapping
- **System Action:** Loan listing goes live in the marketplace as an anonymized card. Matching engine alerts eligible lenders based on risk criteria.

#### Step 20: Multiparty Contract Acceptance & Aadhaar eSign
- **Action:** Once loan reaches 100% lender commitment, borrower signs the loan agreement via Aadhaar OTP eSign (Digio / Leegality).

#### Step 21: Disbursement via Escrow 1
- **Action:** Upon signature verification and expiry of cooling-off window, Bank Trustee releases funds from **Trustee Escrow 1** directly to borrower's verified bank account via NEFT/RTGS.

#### Step 22: Repayment Schedule Issuance
- **Display:** Borrower dashboard displays interactive calendar with exact payment dates, principal component, interest component, and UTR tracking.

#### Step 23: Auto-Debit Mandate Registration (eNACH / UPI AutoPay)
- **Action:** Borrower registers automated mandate using NetBanking or Debit Card OTP.

#### Step 24: Monthly Repayment Execution
- **System Action:** Mandate debited on due date; funds land in **Trustee Escrow 2**. Reconciled and distributed pro-rata to lenders.

#### Step 25: Partial Repayment Handling
- **Action:** Borrower can submit partial payments.
- **Rule:** Applied in regulatory waterfall: (1) Applicable statutory taxes $\rightarrow$ (2) Penal interest $\rightarrow$ (3) Overdue interest $\rightarrow$ (4) Principal.

#### Step 26: Prepayment / Foreclosure
- **Rule:** Zero foreclosure penalty on floating-rate / retail unsecured loans under RBI Fair Practices Code. System recalculates interest up to the exact day of foreclosure.

#### Step 27: Late Payments & Ethical Collections
- **System Action:** If EMI fails:
  - Automated SMS/WhatsApp reminder sent at T+1.
  - Telephonic contact strictly between 08:00 IST and 19:00 IST by trained, certified recovery agents.
  - Late fee applied strictly as disclosed in KFS. Zero harassment, zero public shaming.

#### Step 28: Final Loan Closure
- **System Action:** Upon receipt of final installment, loan status updates to `CLOSED` in Fineract ledger.

#### Step 29: No-Dues Certificate (NDC) Generation
- **Action:** Borrower downloads digitally signed NDC within 48 hours of final payment realization. System pushes updated `CLOSED` status to CIBIL/Experian in next batch cycle.

#### Step 30: Complaints & Grievance Redressal
- **Action:** Borrower can register dispute regarding fees or repayment records; escalates to Principal Grievance Officer within 24 hours.

---

## 3. Alternative Paths & Exception Scenarios

| Scenario | Trigger / Root Cause | System Response & User Communication |
|:---|:---|:---|
| **E-01: Low Credit Score** | Bureau score $< 650$ or active 90+ DPD write-offs | Instant polite decline: *"We are unable to approve your application based on current credit policy criteria. Standard adverse action reasons provided."* |
| **E-02: Name Mismatch on Bank Account** | Penny-drop name does not match PAN | Flags `KYC_NAME_MISMATCH`. User prompted to upload cancelled cheque or bank statement for manual review. |
| **E-03: Mandate Registration Failure** | Borrower's bank rejects eNACH auth | Prompts user to retry with alternate authentication method (Debit Card vs NetBanking) or UPI AutoPay. |
| **E-04: Incomplete Marketplace Funding** | Loan fails to reach 100% funding within 15 days | Borrower notified; offered option to accept partially funded amount (if $> 75\%$) with adjusted EMI, or cancel application with zero fee liability. |
| **E-05: Borrower Exercising Cooling-Off** | Borrower requests cancellation within 3 days | Platform cancels loan; borrower returns disbursed principal with zero penalty or interest; loan closed cleanly. |
