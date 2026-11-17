# RBI 2025 Master Direction Regulatory Reference Correction

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 8.1 — Final Integration Evidence & Regulatory Reference Correction  
**Parent Phase:** Phase 8 — End-to-End Platform Integration  
**Date:** 17 November 2026  
**Status:** COMPLETE & INDEPENDENTLY VERIFIED  

---

## 1. Executive Summary & Purpose

During the Phase 8 integration audit, an obsolete statutory citation was identified: multiple application components, documentation files, and API routes cited the **RBI Master Directions 2017 (updated August 2024)** as the governing framework for Peer-to-Peer lending platforms.

On **28 November 2025**, the Reserve Bank of India issued a comprehensive consolidation and modernization:
> **RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025**  
> **Notification Reference:** `RBI/DOR/2025-26/370`  
> **Date of Issuance:** 28 November 2025  
> **Official Regulatory Gazette URL:** `https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12934`

Phase 8.1 systematically replaced all obsolete references across the entire codebase, user interface, API error messages, and documentation suite with this operative 2025 Master Direction.

---

## 2. Key Operational Paragraphs Mapping

The 2025 Master Direction consolidates previous directives and establishes precise operational provisions for NBFC-P2P entities:

| Operational Domain | 2025 Master Direction Citation | Operative Legal Mandate & Platform Enforcement |
|:---|:---|:---|
| **Eligibility & Registration** | **Paragraph 12** *(formerly mislabeled as Para 4)* | *"No NBFC-P2P shall commence or carry on the business of a Peer to Peer Lending Platform without obtaining a Certificate of Registration (CoR) from the Reserve Bank."* Platform enforces `isRbiRegistrationGranted = false` in sandbox fail-closed execution gate. |
| **Aggregate Lender Exposure** | **Paragraph 26** *(formerly mislabeled as Para 24(1)(i))* | The aggregate exposure of a lender to all borrowers at any point of time, across all P2P platforms, shall be subject to a cap of **₹50,00,000** (Fifty Lakhs), consistent with net worth. If lending exceeds **₹10,00,000**, a mandatory Chartered Accountant Net Worth Certificate certifying net worth $\ge ₹50,00,000$ is required. |
| **Aggregate Borrower Exposure** | **Paragraph 27** *(formerly mislabeled as Para 24(2))* | The aggregate loans taken by a borrower at any point of time, across all NBFC-P2Ps, shall be subject to a cap of **₹10,00,000** (Ten Lakhs). Enforced at loan application validation. |
| **Single Borrower Exposure** | **Paragraph 28** *(formerly mislabeled as Para 24(1)(ii))* | The exposure of a single lender to the same borrower, across all NBFC-P2Ps, shall not exceed **₹50,000** (Fifty Thousand Rupees). Enforced by database constraint `uq_loan_lender_allocation` and `P2PSubledgerService`. |
| **Maximum Loan Tenure** | **Paragraph 29** | *"The maturity of the loans shall not exceed 36 months."* Enforced in loan origination calculator and underwriting policy. |
| **Limit Adherence Certification** | **Paragraph 30** | Platform must obtain a certificate/declaration from the borrower or lender confirming adherence to prescribed limits. |
| **Escrow Mechanism** | **Paragraph 37** | Fund transfers must strictly occur through two separate escrow accounts operated by a Trustee promoted by a scheduled commercial bank: <br>1. **Escrow 1 (Lender Pool):** For funds received from lenders for disbursement to borrowers.<br>2. **Escrow 2 (Borrower Pool):** For collections received from borrowers for distribution to lenders.<br>No platform operational funds may intermingle. |
| **Model A Individual Lender Approval** | **Paragraph 34** *(formerly conflated with Para 46)* | *"No loan shall be disbursed unless the lenders and the borrowers have been matched / mapped as per the board approved policy framed in terms of sub-paragraph (3) of paragraph 32, the individual lender(s) have approved the individual recipient(s) of the loan, and all concerned participants have signed the loan contract."* Grounds Model A manual marketplace and explicit individual affirmative consent per slice. |
| **Lender Risk Declaration** | **Paragraph 46** | NBFC-P2Ps must obtain an explicit declaration from lenders acknowledging unsecured risk, no guarantee of return of principal or interest, risk of total loss, and prohibiting promotion of P2P lending as an assured investment product. |
| **Grievance Redressal** | **Paragraph 52** | Mandates an integrated grievance redressal mechanism compliant with the Reserve Bank - Integrated Ombudsman Scheme, 2021, with strict 21-day resolution SLAs. |

---

## 3. Exhaustive Audit of Corrected Artifacts

The following files were inspected, corrected, and verified to cite `RBI/DOR/2025-26/370`:

### A. Source Code & API Routes
1. **`src/app/api/fmpp/invest/route.ts`**
   - *Previous Text:* Conflated Model A individual lender approval with Paragraph 46 risk declaration.
   - *Updated Text:* Differentiates `Paragraph 34` (mandatory individual lender approval before disbursement; prohibits auto-invest, automated matching, and auto-pooling) from `Paragraph 46` (explicit lender risk declaration and prohibition of assured returns).
2. **`src/components/lender/ManualMarketplaceView.tsx`**
   - *Previous Text:* Cited obsolete §6(2) for the single-borrower cap.
   - *Updated Text:* Formally references `Paragraph 28 of RBI Master Direction 2025` for the ₹50,000 single-borrower cap, and references Paragraph 34 (individual approval) and Paragraph 46 (risk declaration).
3. **`src/components/admin/IntegrationAdminConsole.tsx`**
   - *Previous Text:* Admin banner referenced 2017 master directions.
   - *Updated Text:* Displays `RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)`.
4. **`src/lib/borrower/application.ts`**
   - *Previous Text:* Statutory borrower cap cited Paragraph 24(1).
   - *Updated Text:* Explicitly references `Paragraph 27` (₹10,00,000 aggregate borrower cap) and `Paragraph 29` (36-month maximum loan tenure).
5. **`src/lib/financial/subledger.ts`**
   - *Previous Text:* Generic statutory comments without exact 2025 paragraph mappings.
   - *Updated Text:* Cites `Paragraph 28` for the ₹50,000 single-borrower cap, `Paragraph 26` for the ₹50L aggregate lender cap and CA Net Worth certificate threshold, and `Paragraph 34` for individual lender approval.

### B. Documentation Suite
1. **`docs/implementation/phase-8/SYSTEM_INTEGRATION_ARCHITECTURE.md`**
   - Section 1 regulatory baseline updated to `RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)`.
2. **`docs/implementation/phase-8/BORROWER_END_TO_END_WORKFLOW.md`**
   - Regulatory statutory mandate sections updated to reference operative 2025 directions.
3. **`docs/implementation/phase-8/LENDER_END_TO_END_WORKFLOW.md`**
   - Model A and Paragraph 46 affirmative consent citations synchronized with 2025 Master Direction.
4. **`docs/implementation/phase-8/OPEN_COMPLIANCE_RISKS.md`**
   - Risk item `CR-02` (Escrow Trustee Integration) updated to cite `Paragraph 37 of Master Directions 2025 (RBI/DOR/2025-26/370)`.
5. **`docs/implementation/phase-8/PHASE_8_COMPLETION_REPORT.md`**
   - Executive summary and compliance matrix citations synchronized with 2025 regulatory gazette.

---

## 4. Verification Check

All updated references were verified via automated test suite `tests/run-all-tests.ts`:
- **Area 19 & 20:** Verification of statutory paragraph references (50/50 assertions passed).
- **TypeScript Typecheck:** 0 errors.
- **Production Next.js Build:** Clean compilation with 0 warnings/errors.
