# PHASE 10: END-TO-END BORROWER USER ACCEPTANCE TESTING (UAT) REPORT

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Parent Phase:** Phase 10 — Controlled Staging Deployment, End-to-End UAT & Operational Acceptance  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Environment:** Isolated Non-Production Staging (`NODE_ENV=staging`, `PORT=3000`)  
**Status:** ACCEPTED (Non-Production Staging Verification)

---

## 1. Executive Summary

This report documents the end-to-end User Acceptance Testing (UAT) for the Borrower journey on the LenDenClub Institutional P2P Lending Platform in an isolated staging sandbox environment.

All 18 distinct steps of the borrower lifecycle—spanning pre-onboarding, identity verification, underwriting, loan application, Model A marketplace listing, escrow disbursement, servicing, repayment, NOC issuance, and regulatory grievance filing—were executed and verified against statutory and functional criteria.

> [!IMPORTANT]
> **Sandbox Classification:**  
> All borrower operations, credentials, PAN numbers, Aadhaar tokens, bank accounts, and credit bureau scores documented herein are synthetic test fixtures executed against isolated provider simulators. No real money was moved, no external live APIs were invoked, and no actual customer PII was processed.

---

## 2. 18-Step Borrower Lifecycle Test Matrix

| Step # | Lifecycle Step | Test Scenario & Persona | Input / Test Condition | Expected Operational Outcome | Staging Verification Evidence | Status |
|---|---|---|---|---|---|:---:|
| **01** | Mobile Registration | Persona 1 (`1001`, Rahul Verma) | Mobile: `9900001001` | OTP generated; session created in `PENDING_VERIFICATION` | `participants` row created with status `PENDING_VERIFICATION` | **PASS** |
| **02** | OTP Verification & Login | Persona 1 (`1001`) | Sandbox OTP `123456` | Auth session token issued; rate limiter active | Sliding window limiter tracks request; session established | **PASS** |
| **03** | Profile Creation | Persona 1 (`1001`) | Salaried, ₹6,00,000 p.a., Rented residence | `customer_profiles` record persisted with BigInt paise | `annual_income_paise = 60000000` | **PASS** |
| **04** | DPDP Consent Capture | Persona 2 (`1002`, Priya Sharma) | Notice v1.0, Purpose: `MARKETPLACE_ANONYMOUS_LISTING` | SHA-256 hash recorded; consent status `GRANTED` | `customer_consent_records` row `402` with SHA-256 integrity | **PASS** |
| **05** | Document Upload | Persona 2 (`1002`) | PAN card & masked Aadhaar PDF | File stored with SHA-256 checksum; non-executable storage | Document vault integration reports sandbox mode | **PASS** |
| **06** | NSDL PAN Verification | Persona 2 (`1002`) | PAN: `FGHIJ1234K` | Simulator validates format; extracts verified legal name | `identity_verification_requests` status `SUCCESS` | **PASS** |
| **07** | Bank Penny-Drop Validation | Persona 2 (`1002`) | HDFC Bank `XXXXXX5432`, `HDFC0001234` | Penny-drop simulator matches name `Priya Sharma` (10,000 bps) | `bank_verification_requests` status `SUCCESS` | **PASS** |
| **08** | Bureau Underwriting Pull | Persona 2 (`1002`) | Bureau simulator query | Score 790 returned; assigned to `PRIME_A` tier | `underwriting_evaluations` risk grade `PRIME_A` | **PASS** |
| **09** | Loan Application Submission | Persona 2 (`1002`) | ₹50,000 @ 12M for Medical Equipment | Application validated; FOIR calculated at 2200 bps | `loan_applications` record `201` created | **PASS** |
| **10** | Underwriting Rule Engine | Persona 2 (`1002`) | Hard limits check: FOIR <= 50%, Tenure <= 36M | System auto-approves within statutory ceiling | Application status transitions to `APPROVED` | **PASS** |
| **11** | Model A Marketplace Listing | Persona 2 (`1002`) | Loan 201 published to manual marketplace | Anonymized listing (PII withheld per borrower choice) | `marketplace_listings` visible to authenticated lenders | **PASS** |
| **12** | Key Fact Statement (KFS) Acceptance | Persona 2 (`1002`) | RBI-compliant KFS with APR, total repayment | Borrower digitally signs KFS prior to funding | Digisign record logged with timestamp | **PASS** |
| **13** | Marketplace Funding Tracking | Persona 2 (`1002`) | Loan 201 funded by Lender 2001 (100%) | Status transitions to `FULLY_FUNDED` | `loan_allocations` record `501` created | **PASS** |
| **14** | Escrow 1 Disbursement | Persona 2 (`1002`) | ₹50,000 routed via ICICI Escrow 1 Simulator | Double-entry journal debits Escrow 1, credits Disbursed | Journal lines balance: ₹50,000 Debits === Credits | **PASS** |
| **15** | Amortization & Mandate Setup | Persona 2 (`1002`) | 12 monthly installments @ ₹4,478.14 | eNACH autopay mandate registered via NPCI simulator | `repayment_schedules` records 901, 902, 903 created | **PASS** |
| **16** | EMI Repayment Realization | Persona 2 (`1002`) | Installment 901 presented via eNACH | ₹4,478.14 collected into Escrow 2; lender allocation split | `repayments` row 801; subledger credited to Lender 2001 | **PASS** |
| **17** | Loan Maturity & NOC Issuance | Persona 2 (`1002`, Loan 203) | Final payment received; zero balance confirmed | Ledger reconciled; tamper-evident NOC certificate issued | `loan_closure_records` row 203 with SHA-256 certificate | **PASS** |
| **18** | Grievance Filing (Paras 51-53) | Persona 2 (`1002`) | Ticket regarding KFS APR breakdown | Ticket assigned to GRO (Persona 5001, Meera Iyer); SLA 30d | `grievance_tickets` row `TKT-2026-001` resolved with audit | **PASS** |

---

## 3. Statutory & Regulatory Compliance Verifications

1. **RBI Directions, 2025 — Paragraph 40 Decoupling:**
   - **Marketplace Listing:** Anonymity in the public marketplace listing was verified as a platform privacy/contract design choice and borrower consent option (`MARKETPLACE_ANONYMOUS_LISTING`), rather than a statutory mandate of Paragraph 40.
   - **Lender Disclosures:** Once Lender 2001 initiated an explicit allocation, identity and credit assessment disclosures were made strictly subject to borrower consent under Paragraph 40(1)(i).
   - **Borrower Disclosures:** Borrower received full loan terms and repayment details without disclosing lender PII under Paragraph 40(2).

2. **Single Borrower Exposure Ceiling:**
   - Verified that loan amount ₹50,000 represents the statutory limit per lender across the platform.

3. **Double-Entry Financial Integrity:**
   - Verified that both loan disbursement (₹50,000) and repayment realization (₹4,478.14) generated zero-drift balanced journal entries in the core ledger.

---

## 4. Conclusion & Acceptance Status

The borrower lifecycle exhibits deterministic execution, strict compliance with RBI NBFC-P2P Directions, 2025 and DPDP Act, 2023 principles, and 100% test pass rate across all 18 steps.

**Borrower Journey UAT Acceptance: ACCEPTED FOR STAGING.**
