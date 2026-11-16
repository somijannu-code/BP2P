# PHASE 6.1 — AUDIT ISSUE REGISTER

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Audit Baseline:** Commit `80295eb`  
**Classification Standard:**
- **P0:** Critical financial, accounting, or security defect.
- **P1:** Major regulatory, financial integrity, or access-control defect.
- **P2:** Functional, operational, or customer-facing defect.
- **P3:** Visual, copy, or minor usability defect.

---

## Issue Summary Matrix

| Issue ID | Severity | Affected Component | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| **P0-FIN-01** | **P0** | `allocation.ts` | Repayment allocation unconditionally resets `current_dpd = 0` and bucket to `CURRENT` even on partial repayments or when overdue installments remain. | **OPEN** |
| **P0-FIN-02** | **P0** | `api/fmpp/invest` | Residual prototype route `/api/fmpp/invest` permits automated investment pooling ("FMPP"), violating Model A and RBI P2P Directions. | **OPEN** |
| **P0-SEC-01** | **P0** | `api/v1/servicing/*` | Servicing and allocation API routes lack server-side authentication, RBAC, and tenant data isolation; direct API requests can view/alter data. | **OPEN** |
| **P1-FIN-03** | **P1** | `reconciliation.ts` | 5-Way Reconciliation engine omitted General Ledger journals (`journal_lines`) from verification queries and claimed `is_5way_balanced = true`. | **OPEN** |
| **P1-REG-01** | **P1** | Frontend / Copy | Misleading claims asserting live "ICICI Trustee Services Limited", "RBI NBFC-P2P Licensed", and "Fineract GL Synced" without connecting live providers. | **OPEN** |
| **P1-DOC-01** | **P1** | `settlement.ts`, UI | SHA-256 hash in closure certificate described as "Tamper-Proof Cryptographic Signature" and legally executed NOC without PKI infrastructure. | **OPEN** |
| **P2-UX-01** | **P2** | Operations UI | Operations landing page opened on legacy origination console instead of servicing operations, lacking an integrated navigation structure. | **OPEN** |
| **P2-UX-02** | **P2** | Lender UI | Lender marketplace displays a generic "No Matching Loan Opportunities" message for all empty states; static Affirmative Consent badge lacks detail. | **OPEN** |
| **P2-UX-03** | **P2** | Borrower UI | Borrower application wizard promises "immediately reviewed, sanctioned, and listed" and "instant listing" instead of a transparent application journey. | **OPEN** |
| **P2-UX-04** | **P2** | Lender UI | Lender Servicing Dashboard conflates simulated cash flows with verified receipts and lacks explicit disclaimer on absence of capital guarantees. | **OPEN** |
| **P3-SEC-02** | **P3** | Borrower / Lender UI | Bank account numbers displayed without consistent 4-digit masking across all modals and statements. | **OPEN** |

---

## Detailed Issue Registry

### Issue ID: P0-FIN-01
- **Severity:** P0 — Critical Financial Defect
- **Affected Component:** `src/lib/servicing/allocation.ts` (lines 165–175)
- **Evidence:**
  ```typescript
  await client.query(
    `UPDATE loan_servicing_accounts
     SET current_principal_outstanding_paise = $1,
         ...
         current_dpd = 0,
         dpd_bucket = 'CURRENT',
         ...
     WHERE loan_id = $8;`,
  );
  ```
- **Root Cause:** When any repayment allocation is processed, `allocation.ts` unconditionally resets `current_dpd = 0` and `dpd_bucket = 'CURRENT'`. If a borrower has an overdue installment of ₹10,000 and makes a token partial payment of ₹500, or has multiple overdue installments and only clears one, the account is incorrectly marked as cured (`CURRENT`, 0 DPD).
- **Recommended Correction:** Remove hardcoded DPD zeroing from `allocation.ts`. After updating repayment schedule installments, call `DelinquencyService.calculateLoanDelinquency(loanId, new Date(), client)` to dynamically calculate the true remaining DPD from the oldest unpaid overdue installment. Only when all overdue dues are cleared does DPD reset to 0.
- **Test Coverage:** Concurrency & partial payment delinquency test in `tests/phase6-1-remediation.test.ts`.
- **Resolution Status:** OPEN

---

### Issue ID: P0-FIN-02
- **Severity:** P0 — Critical Regulatory / Model A Defect
- **Affected Component:** `src/app/api/fmpp/invest/route.ts` & `src/lib/db.ts`
- **Evidence:** `POST /api/fmpp/invest` imports `createFmppInvestment` and executes auto-invest pooling with target IRR into SQLite.
- **Root Cause:** Residual legacy prototype route from early prototyping was left active in the API routing tree.
- **Recommended Correction:** Decommission `/api/fmpp/invest`. Return HTTP 403 Forbidden with an explicit regulatory error message: `"Model A Compliance Violation: Automated investment pooling (FMPP) is strictly prohibited under RBI Master Directions (August 2024 amendments). All investments require manual selection and explicit affirmative consent."`
- **Test Coverage:** Test verifying `/api/fmpp/invest` is disabled and rejected with 403 in `tests/phase6-1-remediation.test.ts`.
- **Resolution Status:** OPEN

---

### Issue ID: P0-SEC-01
- **Severity:** P0 — Critical Access Control Defect
- **Affected Component:** `src/app/api/v1/servicing/*` (routes for loans, repayments, settlement, close, collections, reconciliation)
- **Evidence:** Endpoints extract parameters directly from the request URL/body and execute database reads/writes without validating `x-user-role`, `x-user-id`, or verifying whether the borrower owns the requested loan.
- **Root Cause:** Rapid prototyping of API routes during Phase 6 omitted an RBAC validation layer and tenant scoping guard.
- **Recommended Correction:** Implement an authorization and tenant guard (`src/lib/auth/rbac.ts`) that verifies caller identity and role. Enforce:
  - `BORROWER`: Can only view their own loan servicing records; cannot view other borrowers or execute manual reversals/reconciliation.
  - `LENDER`: Can only view their own investments; cannot view borrower sensitive identifiers or trigger allocations.
  - `COLLECTIONS`: Can log notes and manage PTP; cannot mutate financial balances.
  - `OPERATIONS` / `FINANCE_ADMIN`: Authorized to run reconciliation, settlement, and allocations.
- **Test Coverage:** RBAC isolation test suite verifying 401/403 on cross-tenant and role violations.
- **Resolution Status:** OPEN

---

### Issue ID: P1-FIN-03
- **Severity:** P1 — Major Financial Integrity Defect
- **Affected Component:** `src/lib/servicing/reconciliation.ts`
- **Evidence:** `run5WayReconciliation` compared collections, allocations, subledger, and outbox, but omitted General Ledger `journal_lines` queries. It then set `is_5way_balanced = true`.
- **Root Cause:** Phase 6 implementation implemented 4 checks and stubbed the 5th check without querying `journal_lines` or checking GL debits/credits balance.
- **Recommended Correction:** Add explicit queries to `journal_entries` and `journal_lines` for `SERVICING_REPAYMENT` and `LOAN_DISBURSEMENT` transaction types. Verify that total GL debits equal total GL credits and match the allocated principal and interest. Introduce a realistic status model: `INTERNAL_RECORDS_MATCHED` (when DB tables balance in sandbox) vs `EXTERNAL_BANK_SETTLED` (only when actual banking UTRs confirm).
- **Test Coverage:** 5-way reconciliation test with simulated GL journal discrepancies.
- **Resolution Status:** OPEN

---

### Issue ID: P1-REG-01
- **Severity:** P1 — Major Regulatory & Consumer Protection Defect
- **Affected Component:** `src/app/page.tsx`, `src/components/lender/LenderDashboard.tsx`, `src/components/admin/IntegrationAdminConsole.tsx`, `src/components/borrower/LoanApplicationWizard.tsx`
- **Evidence:** Frontend UI labels assert `"Dual Trustee Escrow (ICICI Trusteeship)"`, `"ICICI Trustee Services Limited"`, `"Conforms to RBI NBFC-P2P Directions"`, and `"Apache Fineract GL Trial Balance verified 100% balanced!"` even though no live banking or licensed entity is connected.
- **Root Cause:** Product copy copied marketing text from production specifications into development sandbox UI without status qualification.
- **Recommended Correction:** Replace misleading absolute claims with honest sandbox indicators:
  - Replace `"ICICI Trustee Services Limited"` with `"ICICI Trusteeship (Sandbox Simulation Adapter)"`.
  - Replace `"RBI NBFC-P2P Certified"` with `"Architecture Testbed • Sandbox Environment"`.
  - Replace `"Fineract GL Synced"` with `"Fineract Mirror (Internal Simulation)"`.
- **Test Coverage:** Text and badge inspection audit across all frontend views.
- **Resolution Status:** OPEN

---

### Issue ID: P1-DOC-01
- **Severity:** P1 — Legal & Document Integrity Defect
- **Affected Component:** `src/lib/servicing/settlement.ts` & `src/components/borrower/BorrowerRepaymentPortal.tsx`
- **Evidence:** `BorrowerRepaymentPortal.tsx` renders `<span className="text-brand-400 font-bold block mb-1">SHA-256 Tamper-Proof Cryptographic Signature:</span>` and labels the document `"Official No-Objection Certificate (NOC) ... confirming full liquidation under RBI NBFC-P2P Directions"`.
- **Root Cause:** Conflation of an integrity digest (SHA-256 hash) with a legally binding digital signature under Section 10A of the Information Technology Act.
- **Recommended Correction:** Correct document header and metadata to:
  - Label: `"SANDBOX NOC • VERIFIED DOCUMENT INTEGRITY HASH"`.
  - Disclaimer: `"This certificate reflects sandbox loan closure. The SHA-256 hash validates internal document integrity against database records and is not an IT Act digital signature."`.
- **Test Coverage:** Verify closure record attributes and UI render test.
- **Resolution Status:** OPEN

---

### Issue ID: P2-UX-01
- **Severity:** P2 — Operational Workflow Defect
- **Affected Component:** `src/components/admin/OperationsConsole.tsx`, `src/components/admin/OperationsServicingConsole.tsx`, `src/app/page.tsx`
- **Evidence:** The operations dashboard defaulted to the old origination screen displaying review tasks and marketplace publishing, hiding the loan servicing, repayment queues, delinquency monitoring, and reconciliation features.
- **Root Cause:** Two separate console components (`OperationsConsole` and `OperationsServicingConsole`) existed without a unified navigation hierarchy.
- **Recommended Correction:** Build a unified `InstitutionalOperationsLanding` component with cohesive navigation:
  1. Operations Overview (database-backed servicing metrics).
  2. Origination (application reviews, underwriting, maker-checker).
  3. Loan Servicing (active loans, repayment schedules, overdue monitoring).
  4. Collections (cases, officer assignments, PTP tracking).
  5. Financial Operations (5-way reconciliation, ledger exceptions, Fineract outbox).
  6. Documents & NOC (audit certificates, agreements).
  7. Compliance & Safety (regulatory limits, fail-closed integration gates).
- **Test Coverage:** Frontend rendering and tab navigation tests.
- **Resolution Status:** OPEN

---

### Issue ID: P2-UX-02
- **Severity:** P2 — Lender Experience Defect
- **Affected Component:** `src/components/lender/ManualMarketplaceView.tsx`
- **Evidence:** Generic `"No Matching Loan Opportunities"` shown for every empty state; static Affirmative Consent badge provided no educational breakdown.
- **Root Cause:** Monolithic empty state condition that didn't check whether the filter was active or whether zero listings existed in the database.
- **Recommended Correction:** Provide contextual empty states:
  - Case A: Marketplace empty (no loans approved/published yet).
  - Case B: Filter mismatch (no loans match the selected risk grade or tenure).
  - Case C: Sandbox mode pause.
  Add interactive tooltip or modal explaining the 3 mandatory pillars of RBI Affirmative Consent: Manual Selection, Individual KFS Approval, and ₹50k Single-Lender Cap.
- **Test Coverage:** Component test verifying contextual empty states.
- **Resolution Status:** OPEN

---

### Issue ID: P2-UX-03
- **Severity:** P2 — Borrower Experience & Compliance Defect
- **Affected Component:** `src/components/borrower/LoanApplicationWizard.tsx`
- **Evidence:** Wizard stated: `"It will be immediately reviewed, sanctioned, and listed on the live P2P marketplace for fractional funding by lenders."` and `"Apply below for instant listing."`
- **Root Cause:** Aggressive marketing copy inherited from consumer fintech designs.
- **Recommended Correction:** Update copy to honest, transparent text:
  `"Submit your loan application for eligibility assessment and underwriting. Applications are subject to verification, credit evaluation, applicable operational reviews, and completion of required documentation. Marketplace publication and funding are not guaranteed."`
- **Test Coverage:** Text verification in application wizard tests.
- **Resolution Status:** OPEN

---

### Issue ID: P2-UX-04
- **Severity:** P2 — Lender Disclosure Defect
- **Affected Component:** `src/components/lender/LenderServicingDashboard.tsx`
- **Evidence:** Yield cards showed `"Projected Net IRR 13.85%"` alongside realized interest without clearly separating verified bank receipts from hypothetical projections, and lacked an explicit capital loss warning.
- **Root Cause:** Missing distinction between received cash flows and projected yields.
- **Recommended Correction:** Clearly separate `"Verified Realized Receipts"` from `"Hypothetical Portfolio Projections"`. Display prominent statutory warning: `"P2P investments carry credit risk. Past performance does not guarantee future returns. No capital protection or platform guarantee is provided."`
- **Test Coverage:** Verification in lender dashboard test.
- **Resolution Status:** OPEN

---

### Issue ID: P3-SEC-02
- **Severity:** P3 — PII / Privacy Defect
- **Affected Component:** `src/components/borrower/BorrowerDashboard.tsx` & `src/components/StatementModal.tsx`
- **Evidence:** Bank account numbers occasionally shown in full or unmasked format.
- **Root Cause:** Inconsistent masking helper utilization across older modal components.
- **Recommended Correction:** Apply universal account masking `•••• •••• ${account.slice(-4)}` across all components.
- **Test Coverage:** Masking regex assertion tests.
- **Resolution Status:** OPEN
