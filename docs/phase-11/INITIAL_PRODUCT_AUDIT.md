# Phase 11 — Initial Retail P2P Marketplace Product Audit
**Project:** LenDenClub Institutional P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Parent Phase:** Phase 10.1 (Release Blocker Reconciliation & Staging Finalization)  
**Target Phase:** Phase 11 — Core Retail P2P Marketplace Product Completion  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Regulatory Baseline:** Reserve Bank of India NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Date:** 17 November 2026  
**Auditor:** Principal Fintech Architect, QA/UAT Lead, DevSecOps & Financial Systems Auditor  

---

## 1. Executive Summary & Audit Baseline

Phase 11 shifts the engineering focus from staging infrastructure and compliance gate verification to **core retail product usability and transparent financial execution** for individual borrowers and individual lenders.

### 1.1 Baseline System State
- **Git Branch:** `phase-11/retail-p2p-marketplace-product` (branched from clean `phase-10.1/release-blocker-reconciliation` @ `9e65e44`).
- **Working Tree:** Clean, uncommitted changes preserved.
- **Staging Server:** Active and healthy on `http://localhost:3000` (Next.js 14 / PGlite WASM / Node.js 22.23.4). Health check returns `UP` with `sandboxMode: true`.
- **Existing Test Coverage:** 1,092 automated test assertions passing cleanly (100% pass rate across Phases 3 to 10.1).
- **Core Banking Ledger:** Dual-escrow double-entry journal (Apache Fineract 1.10 GL architecture) with 64-bit integer BigInt paise arithmetic.

---

## 2. Comprehensive Inventory of Frontend Components & APIs

| Component / File Path | Target Persona | Functional Purpose | Audit Classification |
|---|---|---|---|
| `src/components/borrower/BorrowerDashboard.tsx` | Borrower | Overview, CIBIL score, active loan status, loan calculator | **Partially Working** (Static fallback data, needs dynamic listing integration) |
| `src/components/borrower/LoanApplicationWizard.tsx` | Borrower | 4-step origination, FOIR calculation, draft saving, KFS preview | **Fully Working** (Connects to `/api/v1/borrower/applications`) |
| `src/components/borrower/BorrowerRepaymentPortal.tsx` | Borrower | Amortization schedule, repayment simulation, settlement quotes | **Fully Working** (Connects to `/api/v1/servicing/loans`) |
| `src/components/onboarding/BorrowerOnboardingWizard.tsx` | Borrower | DigiLocker KYC, PAN verification, bank penny-drop | **Fully Working** (Connects to onboarding APIs) |
| `src/components/lender/LenderDashboard.tsx` | Lender | Escrow 1 float, deployed principal, returns, monthly cycle | **Working with Defects** (Contains residual FMPP references) |
| `src/components/lender/ManualMarketplaceView.tsx` | Lender | Opportunity browsing, KFS modal, affirmative consent commit | **Working with Contract Bug** (Consent param mismatch in commit API) |
| `src/components/lender/LenderServicingDashboard.tsx` | Lender | Portfolio slices, interest credits, amortization tracking | **Fully Working** |
| `src/components/onboarding/LenderOnboardingWizard.tsx` | Lender | KYC, CA Net Worth cert upload, bank verification | **Fully Working** |
| `src/components/admin/OperationsConsole.tsx` | Operations | Underwriting review, maker-checker task approval, listing toggle | **Fully Working** (Connects to `/api/v1/admin/tasks`) |
| `src/components/admin/OperationsServicingConsole.tsx` | Operations | Delinquency tracking, waterfall payments, settlements, NOC | **Fully Working** (Connects to servicing APIs) |
| `src/components/admin/ComplianceAmlWorkspace.tsx` | Compliance | AML screening, suspicious activity review, STR filing | **Fully Working** |
| `src/components/admin/IntegrationAdminConsole.tsx` | DevSecOps | Provider simulator toggles, release blocker gates | **Fully Working** |

---

## 3. Discovered Defects & Gaps (Detailed Root Cause Analysis)

### Defect 1: Critical Contract Mismatch in Lender Investment Commitment
- **Location:** `src/components/lender/ManualMarketplaceView.tsx` (Lines 157–164) vs `src/app/api/v1/lender/investments/commit/route.ts` (Line 13).
- **Observation:** `ManualMarketplaceView.tsx` submits:
  ```json
  {
    "listingId": "...",
    "amountPaise": 500000,
    "consentGiven": true,
    "statutoryConsentAcknowledged": true,
    "previewId": "..."
  }
  ```
  However, `commit/route.ts` strictly parses:
  ```ts
  const explicitAffirmativeConsent = Boolean(body.explicitAffirmativeConsent);
  ```
- **Consequence:** `explicitAffirmativeConsent` evaluates to `false`, causing `commitInvestmentWithConsent` to immediately abort with:
  `Statutory Breach: Explicit affirmative lender consent is strictly required for every P2P investment commitment.`
- **Remediation Plan:** Update `commit/route.ts` to accept `body.explicitAffirmativeConsent ?? body.consentGiven ?? body.statutoryConsentAcknowledged` AND update `ManualMarketplaceView.tsx` to explicitly pass `explicitAffirmativeConsent: true` alongside `previewUuid`.

### Defect 2: Missing Cumulative Single-Borrower Cap Verification in Subledger
- **Location:** `src/lib/financial/subledger.ts` (Lines 53–62).
- **Observation:** `P2PSubledgerService.allocateLenderSlice` validates:
  ```ts
  if (sliceAmountPaise > MAX_SINGLE_BORROWER_PAISE) throw Error(...);
  ```
  This only validates that a *single slice* is $\le$ ₹50,000. It does NOT inspect existing active allocations from the *same lender* to the *same loan/borrower*.
- **Consequence:** If a lender commits ₹30,000 in slice 1, and subsequently commits ₹30,000 in slice 2 to the same loan, the cumulative exposure becomes ₹60,000, violating RBI NBFC-P2P Directions, 2025, Paragraph 28.
- **Remediation Plan:** Within the atomic `BEGIN ... COMMIT` block with `FOR UPDATE` lock, query:
  ```sql
  SELECT COALESCE(SUM(slice_amount_paise), 0) AS total_allocated
  FROM loan_allocations
  WHERE loan_id = $1 AND lender_id = $2 AND allocation_status != 'CANCELLED';
  ```
  Reject if `total_allocated + sliceAmountPaise > MAX_SINGLE_BORROWER_PAISE`.

### Defect 3: Residual Auto-Invest / FMPP Terminology in Lender Views
- **Location:** `src/components/lender/LenderDashboard.tsx` and `P2PContext.tsx`.
- **Observation:** Traces of `fmppInvestments` and auto-allocation terminology remain from legacy code.
- **Consequence:** In Model A (Manual Marketplace only), all references to automated portfolio matching, auto-invest sweeps, or pooled baskets must be removed to avoid user confusion and ensure strict alignment with RBI Master Directions.
- **Remediation Plan:** Refactor terminology to "Manual Slices / Direct Marketplace Commitments" and verify zero auto-allocation controls exist.

### Defect 4: Dynamic Loan Progress Synchronization in Borrower Dashboard
- **Location:** `src/components/borrower/BorrowerDashboard.tsx`.
- **Observation:** Borrower dashboard currently looks up loans via static state (`marketplaceLoans.find(...)`). Newly created loans through the wizard are not immediately reflected on the borrower's dashboard without a page reload or context refresh.
- **Remediation Plan:** Fetch active borrower applications and loans directly from `/api/v1/borrower/applications` or sync with real-time state.

---

## 4. Model A Compliance Verification Checklist

| Regulatory Requirement | RBI Paragraph Reference | Current Status | Required Phase 11 Hardening |
|---|---|---|---|
| Manual Marketplace Listing | Paragraph 34 | Implemented | Disclose credit grade, bureau score, loan purpose, tenure, ROI |
| Masked Borrower Identity (PII Protection) | Paragraph 34 / DPDP Act 2023 | Implemented | Ensure names, phone, PAN, Aadhaar masked as `BL-100X` |
| Explicit Affirmative Consent Click | Paragraph 34 | Implemented (Route bug) | Fix parameter mapping; record IP, timestamp, KFS hash |
| Single Borrower Cap (₹50,000) | Paragraph 28 | Partial | Harden cumulative multi-slice allocation check server-side |
| Aggregate Lender Exposure (₹10L / ₹50L) | Paragraph 26 | Implemented | Enforce CA Net Worth cert requirement above ₹10L |
| Zero Auto-Investment / Sweeps | Paragraph 34 | Implemented | Remove residual FMPP references; no auto-allocation engine |
| Zero Platform Funding / Guarantees | Paragraph 16 / 46 | Implemented | Fail-closed execution gates verify zero balance sheet lending |
| Statutory Risk Disclosure | Paragraph 46 | Implemented | Prominently display risk of total loss on all commitment dialogs |

---

## 5. Phase 11 Implementation & Test Strategy

1. **Backend Subledger Hardening:**
   - Update `src/lib/financial/subledger.ts` to enforce cumulative single-borrower ₹50,000 limit.
   - Update `src/app/api/v1/lender/investments/commit/route.ts` to accept all valid consent fields.
2. **Frontend Marketplace Refinement:**
   - Fix `src/components/lender/ManualMarketplaceView.tsx` to send exact consent payload.
   - Polish `BorrowerDashboard.tsx` and `LoanApplicationWizard.tsx` for seamless origination.
   - Polish `BorrowerRepaymentPortal.tsx` with clear waterfall breakdowns.
   - Clean up `LenderDashboard.tsx` to eliminate any FMPP references.
3. **Automated Verification:**
   - Create `tests/phase11-retail-marketplace.test.ts` covering all Model A business logic, cumulative caps, multi-lender funding, overfunding prevention, and ledger balance.
4. **Browser UAT Evidence:**
   - Run headless Chrome and generate verified PNG screenshots for all key user journeys in `docs/phase-11/evidence/`.
5. **Phase 11 Completion Report:**
   - Publish `docs/phase-11/PHASE_11_COMPLETION_REPORT.md` documenting all audit findings, code fixes, test runs, and staging evidence.
