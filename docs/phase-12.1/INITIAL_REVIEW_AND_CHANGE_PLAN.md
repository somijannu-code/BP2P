# PHASE 12.1 — INITIAL REVIEW AND CHANGE PLAN

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Parent Phase:** Phase 12 — Product Stabilization & Business Readiness  
**Target Branch:** `phase-12.1/final-corrections-evidence-verification`  
**Base Commit:** `83793f7` (`feat(phase-12): complete product stabilization, business analytics, and grievance portal`)  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Regulatory Baseline:** RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Official Reference URL:** https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12934  
**Date:** November 17, 2026  

---

## 1. Baseline & Change Control

### 1.1 Git Working Tree Status
- **Current Branch:** `phase-12.1/final-corrections-evidence-verification`
- **Parent Commit:** `83793f7` (clean HEAD, zero uncommitted modifications)
- **Previous Clean Baseline:** `1d71889` (Phase 11.1.2)
- **Repository Safety:**
  - Preserves all 14 schema migrations intact.
  - Zero schema rollbacks or destructive migrations.
  - Fail-closed financial execution gates remain 100% active.
  - Model A restrictions strictly preserved (no auto-invest, no auto-allocation, no credit enhancements, no pooling).
  - All operations restricted to staging / sandbox simulation.

---

## 2. Core Remediation Scope

Phase 12.1 executes a rigorous correction and evidence verification pass across six specific domains:

### 2.1 Statutory & Regulatory Reference Corrections
1. **Grievance Redressal Legal Baseline:**
   - **Error in Phase 12:** Phase 12 code and reports cited "Paragraph 13" for customer grievance redressal.
   - **Correction:** Under RBI NBFC-P2P Directions 2025 (`RBI/DOR/2025-26/370`), Paragraph 13 governs **Minimum Net Owned Fund (NOF of ₹2 Crore)**, whereas Customer Grievance Redressal is governed by:
     - **Paragraph 51:** Customer Grievance Redressal Policy, designating Grievance Redressal Officer, and mandatory disposal within the prescribed period not exceeding one month (30 calendar days) from receipt.
     - **Paragraph 52:** Mandatory public display on the website of Grievance Redressal Officer's name, designation, address, email, telephone, and escalation procedure to the Reserve Bank.
     - **Paragraph 53:** Application of the Reserve Bank - Integrated Ombudsman Scheme, 2021 (RB-IOS).
   - **SLA Classification:** Explicitly distinguish the 48-hour acknowledgment as an *internal Board-approved policy service target*, not an RBI statutory deadline.
2. **Recovery & Collection Conduct:**
   - Attribute fair practices and recovery conduct to **Paragraph 47** of the 2025 Directions (Code of Conduct for Recovery, no harassment, permitted communication hours 08:00 to 19:00, no intimidation, privacy of borrower).
3. **DPDP & Privacy Rights Presentation:**
   - For `DATA_PRIVACY_DPDP` / `DPDP_ERASURE_REQUEST`:
     - Do not represent provisions of the Digital Personal Data Protection Act, 2023 that have not yet commenced as currently enforceable statutory rights.
     - Permit customers to request data correction, privacy review, or account erasure.
     - Inform customers that data deletion requests are strictly subject to mandatory statutory retention obligations (e.g., 5-year retention of customer identification and transaction records under Section 12 of the Prevention of Money Laundering Act, 2002 (PMLA), RBI NBFC-P2P Master Directions recordkeeping requirements, and Companies Act, 2013).
4. **Escrow & Wallet Terminology:**
   - Avoid asserting that the RBI Directions literally ban the word "wallet".
   - State accurately that **Paragraph 37** mandates fund flows to occur exclusively through dual Trustee Bank Escrow Accounts (Escrow 1 for lender funds, Escrow 2 for borrower repayments) and strictly forbids NBFC-P2Ps from holding customer funds in proprietary closed-loop digital wallets or maintaining platform custody.

---

### 2.2 Traceability Reconciliation for All Eight Original Audit Defects

The Phase 12 Completion Report had an identity swap between DEF-12-01 and DEF-12-02, and omitted the explicit closure of DEF-12-07 (responsive mobile navigation). Phase 12.1 restores exact traceability matching `INITIAL_PRODUCT_STABILIZATION_AUDIT.md`:

| Defect ID | Original Title & Component | Root Cause in Staging Baseline | Remediation & Verification Plan in Phase 12.1 |
|:---|:---|:---|:---|
| **DEF-12-01** | **Customer-Facing Grievance Portal** (`CustomerGrievanceModal.tsx`, `Header.tsx`, `Footer.tsx`) | Borrowers and lenders lacked UI to lodge formal grievances and track resolution under RBI Directions §51–53. | Verify customer modal, submission, status tracking, GRO resolution modal, and statutory 30-day disposal clock. Add public GRO display in `Footer.tsx`. |
| **DEF-12-02** | **In-App Notification Center & API** (`/api/v1/notifications`, `NotificationCenter.tsx`) | Background events written to DB had no consumer endpoint or UI notification bell in `Header.tsx`. | Verify `GET/PATCH/POST /api/v1/notifications` endpoint, unread badge, and mark-as-read tracking. Harden against unauthorized read mutations. |
| **DEF-12-03** | **Application Draft Save & Resume** (`LoanApplicationWizard.tsx`) | Draft applications shown in Borrower Dashboard could not be reloaded into the wizard. | Verify `initialApplicationId` prop in `LoanApplicationWizard.tsx` prefilling amount, tenure, and income from `/api/v1/borrower/applications/[id]`. |
| **DEF-12-04** | **Platform Business Analytics Engine** (`/api/v1/admin/analytics`, `BusinessAnalyticsView.tsx`) | 13 operational indicators were unaggregated from PostgreSQL. | Verify live PostgreSQL queries, zero synthetic metrics, zero-division safeguards, and enforce strict RBAC admin protection. |
| **DEF-12-05** | **Escrow Terminology Alignment** (`Header.tsx`, `LenderDashboard.tsx`) | Prohibited "Wallet" terminology used in lender interface. | Audit all customer interfaces to ensure unallocated funds are labeled "Unallocated Escrow Balance" / "Trustee Escrow 1 Float". |
| **DEF-12-06** | **Live Borrower Marketplace Funding Visibility** (`BorrowerDashboard.tsx`) | Borrowers with active listings saw static text without visual progress of incoming lender slices. | Verify live funding progress card, percentage bar, funded paise, and Model A disclaimer in `BorrowerDashboard.tsx`. |
| **DEF-12-07** | **Small-Screen & Tablet Navigation** (`Header.tsx`, `RoleSidebar.tsx`) | Persona switcher hidden or colliding on mobile; lack of persona selector in mobile drawer; cramped touch targets. | Add responsive persona switching accessible on mobile viewports (<1024px) in Header and mobile drawer; verify touch targets (>=44px). |
| **DEF-12-08** | **Marketplace & Servicing Empty States** (`LenderServicingDashboard.tsx`, `ManualMarketplaceView.tsx`) | Filter results with zero items rendered unstyled blank space or empty rows. | Verify standardized `EmptyState.tsx` rendering across search and filtering tables with filter-reset actions. |

---

### 2.3 API Authorization & Data Isolation Hardening
We will audit and fix three API routes:

1. **`/api/v1/notifications`:**
   - Enforce authentication via `RBACGuard.extractAuth(request)`.
   - `GET`: Customers can only view notifications where `recipient_id = auth.userId`. Query param `recipientId` is ignored unless caller is `ADMIN` or `OPERATIONS`.
   - `PATCH`: Enforce that customers can only mark their own notifications as read (`WHERE id = $1 AND recipient_id = $2`). `markAllRead` must only update the authenticated user's records.
   - `POST`: Non-admin callers cannot create notifications for arbitrary participant IDs.
2. **`/api/v1/compliance/grievances`:**
   - `GET`: Customers can strictly view only their own complaints (`WHERE participant_id = auth.userId`).
   - `POST (action: SUBMIT)`: Derive `participantId` strictly from authenticated session `auth.userId` for customers. Reject any client-supplied body `participantId` mismatch with 403 Forbidden. Add idempotency support.
   - `POST (action: RESOLVE)`: Strictly require `OPERATIONS`, `COMPLIANCE`, or `ADMIN`. Record resolver identity, timestamp, and resolution summary into the immutable audit trail.
3. **`/api/v1/admin/analytics`:**
   - Enforce RBAC authentication: strictly reject unauthenticated or non-admin callers (Borrowers, Lenders, Public) with `403 Forbidden`.
   - Verify safe handling of empty database tables and zero denominators (`0 / 0` returning 0% instead of `NaN` or 500 error).

---

### 2.4 Footer & Public GRO Access (Paragraph 52 & 53)
- Enhance `src/components/layout/Footer.tsx` to include:
  - Designated Grievance Redressal Officer (GRO) contact information (Name, Staging Email, Physical Address, Operating Hours 09:30 - 18:00 IST).
  - Explicit guidance on escalation to the Reserve Bank of India Integrated Ombudsman Scheme (`cms.rbi.org.in`) if grievances remain unresolved beyond 30 calendar days.
  - Accessible "Lodge Customer Grievance" action button opening `CustomerGrievanceModal.tsx`.
- Connect `openGrievance` callback through `AppShell.tsx` into `Footer.tsx`.

---

### 2.5 Analytics Terminology & Metric Dictionary
- In `src/components/admin/BusinessAnalyticsView.tsx`:
  - Rename the delinquency card to **"Internal Delinquency Monitoring"**.
  - Add explicit disclaimer: *Operational delinquency metrics categorized by Days Past Due (DPD). Note: SMA-0/1/2 and NPA Proxy are internal portfolio health indicators and do not represent statutory prudential asset classifications.*
- Author `docs/phase-12.1/ANALYTICS_METRIC_DICTIONARY.md` documenting all 13 metrics:
  1. Total Registered Borrowers
  2. Total Registered Lenders
  3. Total Loan Applications Received
  4. Applications Approved for Listing
  5. Active Marketplace Listings
  6. Funding Conversion Ratio (%)
  7. Average Requested Loan Ticket Size
  8. Average Funding Velocity
  9. Active Principal Outstanding
  10. Repayment Collection Efficiency (%)
  11. Internal Delinquency Distribution (Current, SMA-0, SMA-1, SMA-2, NPA Proxy)
  12. Closed Loans Count
  13. Customer Grievance Status Breakdown

---

## 3. Implementation & Verification Plan

```mermaid
flowchart TD
    A["Baseline Inspection & Plan"] --> B["Statutory References Remediation"]
    B --> C["Footer & Public GRO Access"]
    C --> D["Responsive Mobile Nav (DEF-12-07)"]
    D --> E["API Authorization Hardening"]
    E --> F["Analytics Delinquency Re-labeling"]
    F --> G["Automated Integration Tests (tests/phase-12.1/)"]
    G --> H["Browser Verification & Screenshots"]
    H --> I["Metric Dictionary & Completion Report"]
    I --> J["Final Git Verification & Commit"]
```

---

## 4. Execution Checkpoints

1. [x] Baseline confirmed on `phase-12.1/final-corrections-evidence-verification` (`83793f7`).
2. [x] `docs/phase-12.1/INITIAL_REVIEW_AND_CHANGE_PLAN.md` created.
3. [ ] Correct RBI Paragraph 13 references to Paragraphs 51–53 in `BusinessAnalyticsView.tsx`, `ComplianceAmlWorkspace.tsx`, and `CustomerGrievanceModal.tsx`.
4. [ ] Correct Fair Practices Code / Recovery harassment references to Paragraph 47.
5. [ ] Refine DPDP wording and inform of PMLA/RBI statutory retention constraints.
6. [ ] Enhance `Footer.tsx` with GRO details and direct grievance modal trigger.
7. [ ] Enhance `Header.tsx` and `RoleSidebar.tsx` for responsive mobile persona switching (DEF-12-07).
8. [ ] Harden authorization in `/api/v1/notifications`, `/api/v1/compliance/grievances`, and `/api/v1/admin/analytics`.
9. [ ] Author automated security and isolation test suite: `tests/phase-12.1/authorization-isolation.test.ts`.
10. [ ] Create `docs/phase-12.1/ANALYTICS_METRIC_DICTIONARY.md`.
11. [ ] Run full automated test suite (`npx tsx tests/run-all-tests.ts`).
12. [ ] Run build (`npm run build`).
13. [ ] Perform browser verification, capture screenshots, and author `docs/phase-12.1/SCREENSHOT_INDEX.md`.
14. [ ] Author `docs/phase-12.1/PHASE_12.1_COMPLETION_REPORT.md`.
15. [ ] Commit cleanly and report exact Git status.
