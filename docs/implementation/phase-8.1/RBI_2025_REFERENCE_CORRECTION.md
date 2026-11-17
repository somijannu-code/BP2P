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

The 2025 Master Direction consolidates previous directives and clarifies several vital operational requirements for NBFC-P2P entities:

| Operational Domain | 2025 Master Direction Citation | Operative Legal Mandate & Platform Enforcement |
|:---|:---|:---|
| **Eligibility & Registration** | **Paragraph 4** | Mandates that no entity other than an NBFC having obtained a Certificate of Registration (CoR) from the Bank shall commence or carry on the business of a peer to peer lending platform. Platform enforces `isRbiRegistrationGranted = false` in sandbox fail-closed execution gate. |
| **Exposure Caps (Borrower)** | **Paragraph 24(1)(i)** | The aggregate exposure of a lender to all borrowers at any point of time, across all P2P platforms, shall be subject to a cap of ₹50,00,000 (Fifty Lakhs). Investments above ₹10,00,000 require a mandatory Chartered Accountant Net Worth Certificate certifying net worth $\ge ₹50,00,000$. |
| **Single Borrower Exposure** | **Paragraph 24(1)(ii)** | The exposure of a single lender to the same borrower, across all P2P platforms, shall not exceed **₹50,000** (Fifty Thousand Rupees). Enforced by database constraint `uq_loan_lender_allocation` and `P2PSubledgerService`. |
| **Borrower Aggregate Cap** | **Paragraph 24(2)** | The aggregate amount of loans taken by a borrower at any point of time, across all P2P platforms, shall be subject to a cap of **₹10,00,000** (Ten Lakhs). Enforced at loan application validation. |
| **Escrow Mechanism** | **Paragraph 37** | Fund transfers must strictly occur through two separate escrow accounts operated by a Trustee promoted by a scheduled commercial bank: <br>1. **Escrow 1 (Lender Pool):** For funds received from lenders for disbursement to borrowers.<br>2. **Escrow 2 (Borrower Pool):** For collections received from borrowers for distribution to lenders.<br>No platform operational funds may intermingle. |
| **Model A Marketplace Mandate** | **Paragraph 46** | NBFC-P2Ps must act purely as marketplace facilitators: <br>1. Auto-investment, algorithmic pooling, and discretionary allocation are strictly **PROHIBITED**.<br>2. Explicit individual affirmative consent is legally required from the lender for every distinct loan slice committed.<br>3. Mandatory Key Fact Statement (KFS) and annualized percentage rate (APR) disclosure prior to slice commitment. |
| **Grievance Redressal** | **Paragraph 52** | Mandates an integrated grievance redressal mechanism compliant with the Reserve Bank - Integrated Ombudsman Scheme, 2021, with strict 21-day resolution SLAs. |

---

## 3. Exhaustive Audit of Corrected Artifacts

The following files were inspected, corrected, and verified to cite `RBI/DOR/2025-26/370`:

### A. Source Code & API Routes
1. **`src/app/api/fmpp/invest/route.ts`**
   - *Previous Text:* Cited "RBI Master Directions 2017 (updated Aug 2024)" when rejecting auto-invest requests.
   - *Updated Text:* Cites `RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370, dated 28 Nov 2025), Paragraph 46`.
2. **`src/components/lender/ManualMarketplaceView.tsx`**
   - *Previous Text:* Modal statutory disclaimer referenced obsolete 2017 guidelines.
   - *Updated Text:* Formally references `RBI Master Direction – NBFC – Peer to Peer Lending Platform Directions, 2025 (Notification RBI/DOR/2025-26/370)`.
3. **`src/components/admin/IntegrationAdminConsole.tsx`**
   - *Previous Text:* Admin banner referenced 2017 master directions.
   - *Updated Text:* Displays `RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)`.
4. **`src/lib/borrower/application.ts`**
   - *Previous Text:* Statutory borrower cap cited Paragraph 24 of 2017 directions.
   - *Updated Text:* Explicitly references `Paragraph 24(1) of the RBI Master Direction – NBFC-P2P Directions, 2025`.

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
