# BORROWER END-TO-END WORKFLOW (STEPS 1–20)

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Compliance Mandate:** RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370), DPDP Act 2023, PMLA 2002

---

## 1. Executive Summary

This document details the complete 20-step lifecycle of a borrower on the LenDenClub platform. It validates the integrated user experience, underlying API contracts, database state transitions, risk controls, and regulatory audit artifacts from initial customer registration through to loan repayment, settlement, and cryptographic No Objection Certificate (NOC) issuance.

```mermaid
flowchart TD
    subgraph Onboarding_And_KYC ["Stage 1: Identity, KYC & Verification (Steps 1–8)"]
        S1["Step 1: Account Creation"] --> S2["Step 2: Profile & Employment"]
        S2 --> S3["Step 3: DPDP Consents"]
        S3 --> S4["Step 4: PAN Verification"]
        S4 --> S5["Step 5: Penny-Drop Bank Match"]
        S5 --> S6["Step 6: CKYC / Digilocker Verification"]
        S6 --> S7["Step 7: AML & PEP Screening"]
        S7 --> S8["Step 8: Profile Activation"]
    end

    subgraph Origination_And_UW ["Stage 2: Application & Underwriting (Steps 9–15)"]
        S8 --> S9["Step 9: Loan Wizard Launch"]
        S9 --> S10["Step 10: Amount & Tenure"]
        S10 --> S11["Step 11: Debt & Bureau Ingestion"]
        S11 --> S12["Step 12: Underwriting Engine (FOIR)"]
        S12 --> S13["Step 13: Offer Generation"]
        S13 --> S14["Step 14: KFS Disclosure"]
        S14 --> S15["Step 15: Marketplace Listing"]
    end

    subgraph Funding_And_Servicing ["Stage 3: Funding, Servicing & Settlement (Steps 16–20)"]
        S15 --> S16["Step 16: Slice Funding (Model A)"]
        S16 --> S17["Step 17: Pre-Disbursement Gate"]
        S17 --> S18["Step 18: Escrow Disbursement"]
        S18 --> S19["Step 19: Repayment Waterfall"]
        S19 --> S20["Step 20: Payoff & SHA-256 NOC"]
    end
```

---

## 2. Detailed Step-by-Step Execution Journey

### Step 1: Registration / Account Creation
- **User Action:** Borrower registers using mobile number `9876543210` and email.
- **API Endpoint:** `POST /api/v1/onboarding/borrower`
- **Database Mutation:** Inserts row into `participants` with `role = 'BORROWER'`, `status = 'ACTIVE'`, and generates `borrower_id` (e.g., `BOR-33102`).
- **Audit Proof:** Audit record created with participant UUID and registration timestamp.

### Step 2: Profile & Employment Details
- **User Action:** Enters personal demographics (Rahul Sharma, DOB 1992-04-18) and employment details (Salaried, Employer: Tech Mahindra, Monthly Income: ₹75,000 / 7,500,000 paise).
- **API Endpoint:** `POST /api/v1/onboarding/borrower/profile`
- **Database Mutation:** Inserts into `borrower_profiles` (`employment_type = 'SALARIED'`, `verified_monthly_income_paise = 7500000`, `residential_status = 'RENTED'`).

### Step 3: Statutory DPDP Purpose-Specific Consents
- **User Action:** Reviews and grants individual, unbundled consents under the Digital Personal Data Protection (DPDP) Act, 2023.
- **Contract & Verification:** Purposes include `IDENTITY_VERIFICATION`, `CREDIT_BUREAU_PULL`, `BANK_ACCOUNT_VERIFICATION`, and `MARKETPLACE_LISTING`.
- **Database Mutation:** Inserts into `customer_consent_records` with purpose code, version (`1.0`), IP address, user agent, and a SHA-256 hash of the exact consent legal text.

### Step 4: PAN Verification & Checksum Validation
- **User Action:** Submits PAN `ABCDE1234F`.
- **Backend Action:** `CustomerOnboardingService` validates PAN syntax, checks fourth character (`P` for individual), runs ITD sandbox check, and verifies Name Match Score (98%).
- **Database Mutation:** `kyc_documents` updated with status `VERIFIED`, masked PAN stored.

### Step 5: Bank Account & Penny-Drop Verification
- **User Action:** Enters ICICI Bank Account `10987654321` and IFSC `ICIC0000011`.
- **Backend Action:** Triggers NPCI sandbox penny-drop service (`BankVerificationService`). Reconciles 100 paise credit and verifies registered account holder matches KYC name.
- **Database Mutation:** Inserts into `bank_verification_requests` with `penny_drop_status = 'MATCHED'`, `name_match_score = 96%`.

### Step 6: CKYC / Aadhaar XML / Digilocker Verification
- **User Action:** Completes digital KYC via CKYC registry lookup.
- **Backend Action:** Pulls 14-digit CKYC identifier, downloads verified demographic XML, verifies biometric/OTP proof in sandbox mode.
- **Database Mutation:** `kyc_verifications` updated to `STATUS = 'COMPLETED'`, `verified_by = 'CKYC_REGISTRY_SIMULATOR'`.

### Step 7: Sanctions & PEP AML Screening
- **Backend Action:** Automated execution of fuzzy name matching against UN Sanctions, OFAC, and domestic Ministry of Home Affairs (MHA) designated lists.
- **Result:** Match score: `0.0%`, Sanctions status: `CLEAR`, PEP status: `NON_PEP`.
- **Database Mutation:** Inserts into `aml_screening_cases` (`screening_outcome = 'CLEAR'`).

### Step 8: KYC Approval & Borrower Profile Activation
- **Backend Action:** `CustomerOnboardingService` evaluates stage gates. All 6 identity gates passed.
- **State Transition:** `customer_onboarding_applications.current_stage` transitions to `COMPLETED`, status `APPROVED`. Borrower dashboard unlocks.

### Step 9: Loan Application Initiation (Wizard)
- **User Action:** Navigates to Loan Application Wizard (`?role=BORROWER&tab=apply_loan`).
- **UI View:** Verified in screenshot `04_loan_application.png`.

### Step 10: Purpose, Amount & Tenure Selection
- **User Action:** Selects Loan Purpose (`Personal Emergency / Medical`), Principal Requested (`₹1,50,000` / `15,000,000 paise`), and Tenure (`12 Months`).
- **Front-End Validation:** Real-time EMI calculator computes ₹13,434/month at 13.5% APR.

### Step 11: Declared Outside P2P Debt & Credit Bureau Ingestion
- **User Action:** Declares existing outside P2P platform borrowing (`₹0`).
- **Backend Action:** Triggers CIBIL/Experian credit bureau pull simulator. Ingests simulated credit score of `780` (Risk Grade A+), active tradelines, and payment history.
- **Database Mutation:** Updates `borrower_profiles.bureau_score = 780`, `declared_outside_p2p_debt_paise = 0`.

### Step 12: Automated Underwriting Engine Evaluation (FOIR)
- **Engine Execution:** `UnderwritingEngine.evaluateApplication(BigInt(appId), db)`.
- **Rule Verification:**
  - Net Monthly Income: ₹75,000.
  - Proposed EMI: ₹13,434.
  - Calculated FOIR (Fixed Obligation to Income Ratio): $17.91\%$ ($1791\text{ bps}$).
  - Regulatory Gate: FOIR <= 60% requirement satisfied.
  - Credit Score: 780 >= 650 threshold satisfied.
- **Decision:** Decision: `APPROVED`, Maximum Eligible Amount: ₹2,00,000, Approved Interest Rate: 13.50% p.a.

### Step 13: Underwriting Decision & Offer Generation
- **State Transition:** `loan_applications.status` transitions from `SUBMITTED` to `UNDERWRITTEN`.
- **Database Record:** Inserts row into `underwriting_evaluations` with risk score, decision rules evaluated, and timestamps.

### Step 14: Key Fact Statement (KFS) & Agreement Issuance
- **Backend Action:** System compiles mandatory RBI Key Fact Statement (KFS) disclosing:
  - Annualized Percentage Rate (APR): 13.50%.
  - Total interest payable: ₹11,213.
  - Processing fee: ₹1,500 (1% + GST).
  - Net disbursed amount: ₹1,48,500.
  - Recovery mechanism and Grievance Redressal Officer contact details.
- **Borrower Consent:** Borrower clicks "Accept KFS & Sign Agreement". Cryptographic hash of KFS stored.

### Step 15: Borrower Acceptance & Marketplace Listing
- **Backend Action:** `MarketplaceService` creates loan listing.
- **Anonymization Invariant:** Listing displays `BOR-33102`, Risk Grade `A+`, Purpose `Medical Emergency`, monthly income band `₹70,000 - ₹80,000`. Full name, phone number, and physical address are strictly suppressed.
- **Database Mutation:** Inserts into `marketplace_listings` (`status = 'ACTIVE'`, `funding_target_paise = 15000000`, `funded_amount_paise = 0`).

### Step 16: P2P Slice Funding & Lender Commitment Accumulation
- **Marketplace Dynamics:** Individual lenders inspect listing and commit discrete slices (e.g., Lender A commits ₹25,000, Lender B commits ₹25,000, Lender C commits ₹50,000, etc.).
- **Cap Enforcement:** No single lender can exceed ₹50,000 on this borrower.
- **Completion:** Listing reaches 100% funding (`funded_amount_paise == funding_target_paise`).

### Step 17: Pre-Disbursement Execution Gate Check
- **Gate Evaluation:** `RegulatoryExecutionGate.assertDisbursementAllowed()`.
- **Fail-Closed Gate:** Confirms `isRbiRegistrationGranted == false`. Platform prevents live bank API call, routes to Sandbox Escrow Simulator.

### Step 18: Disbursement to Borrower Bank Account via Escrow
- **Financial Posting:**
  - Dual Escrow transfer simulated: ICICI Disbursement Escrow -> Borrower Bank Account `10987654321`.
  - Double-entry journal posted: Debit `Borrower Loan Asset`, Credit `Disbursement Escrow Liability`.
- **State Transition:** `loan_applications.status = 'DISBURSED'`.
- **Servicing Activation:** Initializes `loan_servicing_accounts` and inserts 12 itemized monthly amortisation rows in `repayment_schedules`.

### Step 19: Amortisation Schedule & Monthly Repayment Waterfall
- **User Action:** Borrower views monthly amortisation schedule in Repayment Portal (`?role=BORROWER&tab=repayments`).
- **Repayment Event:** Borrower executes payment of ₹13,434 (1,343,400 paise) via sandbox UPI.
- **Waterfall Allocation:**
  1. Unpaid charges: ₹0.
  2. Overdue interest: ₹0.
  3. Current interest: ₹1,688 (168,800 paise).
  4. Principal amortization: ₹11,746 (1,174,600 paise).
- **Lender Pro-Rata Distribution:** Principal and interest distributed to co-lenders proportional to their slice share.

### Step 20: Full Settlement / Payoff & SHA-256 Cryptographic NOC Issuance
- **Payoff Request:** Borrower requests early foreclosure quote.
- **Quote Calculation:** `LoanSettlementService.generatePayoffQuote` computes remaining principal + accrued interest, waiving future interest.
- **Payment & Closure:** Payoff amount received. Loan status transitions to `CLOSED`.
- **Cryptographic NOC:** System generates SHA-256 certificate digest. Verified in screenshot `11_repayment_history.png` and dedicated test Suite 32.
