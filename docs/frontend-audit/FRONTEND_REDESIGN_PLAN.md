# Frontend Redesign & UI Alignment Plan

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 8.2 — Complete Frontend Design Audit, Design System & Platform-wide UI Alignment  
**Date:** 17 November 2026  
**Auditor:** Senior Product Design & Frontend Engineering Team  
**Status:** APPROVED ARCHITECTURAL PLAN  

---

## 1. Architectural Strategy & Mission

The objective of Phase 8.2 is to transform the existing developer-prototype frontend into a unified, institutional-grade, premium financial platform. The redesign establishes a disciplined design language inspired by modern institutional banking, Swiss minimalist structure, and fintech clarity (such as Stripe, Mercury, and Bloomberg).

### Key Architectural Rules:
1. **Zero Backend / API Regressions:** All existing API contracts (`/api/state`, `/api/v1/...`), payload schemas, and response formats remain completely untouched.
2. **Preserve Model A & Statutory Invariants:** Manual marketplace selection, explicit individual lender approval (RBI Paragraph 34), and explicit risk declarations (RBI Paragraph 46) remain strictly mandatory.
3. **Preserve Sandbox Safety Gates:** All financial controls (`FINANCIAL_ENVIRONMENT = 'sandbox'`, `isRbiRegistrationGranted = false`, `LIVE_ESCROW_ENABLED = false`) remain fail-closed.
4. **No Gamified Elements:** Canvas-confetti and consumer-style animations are eliminated.
5. **Component Reusability:** Build an atomic library of clean, accessible UI components (`Button`, `Input`, `Badge`, `Card`, `Modal`, `DataTable`, `EmptyState`, `Skeleton`, `AppShell`) that replace ad-hoc classes.

---

## 2. Controlled Implementation Batches

```
+-------------------------------------------------------------------------------------------------------------+
|                                        PHASE 8.2 IMPLEMENTATION ROADMAP                                      |
+-------------------+----------------------------------------------------+------------------------------------+
| Batch             | Scope                                              | Deliverables                       |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 1**       | Design Tokens & Core Reusable UI Component Library | `tokens.ts`, `Button`, `Input`,    |
|                   |                                                    | `Badge`, `Card`, `Modal`, `Table`, |
|                   |                                                    | `Skeleton`, `EmptyState`           |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 2**       | Unified Application Shell & Navigation             | `AppShell.tsx`, `Header.tsx`,      |
|                   |                                                    | `RoleSidebar.tsx`, Breadcrumbs     |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 3**       | Public Discovery & Institutional Landing           | `PublicLandingView.tsx`,           |
|                   |                                                    | How It Works, Fees, FAQs, Gate     |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 4**       | Borrower Experience Overhaul                       | Redesigned Borrower Dashboard,     |
|                   |                                                    | Onboarding, Application & Repayment|
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 5**       | Lender Experience & Model A Marketplace Overhaul   | Redesigned Lender Dashboard,       |
|                   |                                                    | Manual Marketplace, Consent Modal  |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 6**       | Internal Operations Console Overhaul               | Redesigned Ops Hub, Origination,   |
|                   |                                                    | Servicing, Collections, Reconcile  |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 7**       | Internal Compliance Workspace Overhaul             | Redesigned Compliance Cockpit,     |
|                   |                                                    | KYC/AML, PEP, Consents, Gate Logs  |
+-------------------+----------------------------------------------------+------------------------------------+
| **Batch 8**       | Responsive Polish, Accessibility & Browser Testing | Viewport audits (375-1440px),      |
|                   |                                                    | Automated screenshots, Test runner |
+-------------------+----------------------------------------------------+------------------------------------+
```

---

## 3. Batch Details & Verification Gates

### Batch 1: Shared Design Tokens & Core Reusable Components
* **Scope:**
  - Create `src/components/ui/` containing:
    - `Button.tsx`: Variants (`primary`, `secondary`, `outline`, `destructive`, `ghost`), sizes (`sm`, `md`, `lg`), loading spinner, focus-visible outline.
    - `Badge.tsx`: Semantic statuses (`neutral`, `success`, `warning`, `danger`, `info`), dot indicator option.
    - `Input.tsx` & `Select.tsx`: Accessible form controls with label, helper text, error message, and `aria-describedby` linkage.
    - `Card.tsx`: Standardized card container with `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
    - `Modal.tsx`: Accessible dialog with focus trap, escape key listener, backdrop blur, and body scroll lock.
    - `DataTable.tsx`: Standardized data grid with column headers, sorting/pagination hooks, and empty state support.
    - `MoneyDisplay.tsx`: Standardized INR formatting with Indian comma notation and tabular monospace numbers (`₹1,50,000.00`).
    - `Skeleton.tsx`: Content-matched shimmer loaders for cards, tables, and metrics.
    - `EmptyState.tsx`: Authoritative empty state with icon, title, description, and action button.
* **Verification Gate:** TypeScript compile (`npx tsc --noEmit`) passes with 0 errors.

---

### Batch 2: Application Shell, Headers & Role-Specific Sidebar
* **Scope:**
  - Create `src/components/layout/AppShell.tsx`:
    - Responsive layout with collapsible sidebar for desktop (`md:w-64`) and slide-over drawer for mobile.
    - Top header displaying: LenDenClub institutional brand mark, sandbox testbed badge, role indicator, quick wallet balance, notifications, and security lock.
    - Role-specific sidebar navigation links:
      - **Public Visitor:** Overview, How It Works, Regulatory Status, Product Disclosures, Login / Access.
      - **Borrower:** Overview, My Loans, Repayments, Apply for Loan, Onboarding Status, Documents.
      - **Lender:** Overview, Manual Marketplace, Portfolio Servicing, Statements, Onboarding & CA Cert.
      - **Operations:** Overview & KPIs, Origination Underwriting, Loan Servicing, Delinquency & Collections, Settlement & NOC, 5-Way Reconciliation, Integrations.
      - **Compliance:** Compliance Cockpit, KYC/AML Queue, PEP & Sanctions, Verification Matrix, DPDP Consent Ledger, Grievance Ombudsman, Regulatory Gates.
* **Verification Gate:** Next.js build passes; route transitions occur seamlessly.

---

### Batch 3: Public Discovery & Institutional Landing
* **Scope:**
  - Create `src/components/public/PublicLandingView.tsx`:
    - Clean institutional hero section introducing LenDenClub as an RBI-regulated P2P platform operating under Model A.
    - "How P2P Lending Works" dual-track diagram (Borrower Journey vs Lender Journey).
    - Regulatory Disclosures: Explicit warnings on unsecured risk, no guaranteed principal or interest (RBI Paragraph 46), and dual Escrow accounts under Trustee supervision.
    - Transparent Fee & Charges schedule for borrowers and lenders.
    - Frequently Asked Questions (FAQ) accordion.
    - Direct persona launchpad for sandbox evaluation.
* **Verification Gate:** Browser screenshot captured; links and modals work smoothly.

---

### Batch 4: Borrower Experience Overhaul
* **Scope:**
  - Align `BorrowerDashboard.tsx`: Clean KPI metric cards, active loan schedule, CIBIL score card, and next repayment due alert. Remove confetti.
  - Align `LoanApplicationWizard.tsx`: Accessible sliders with real-time EMI recalculation, underwriting rule evaluation display, and statutory limits helper text.
  - Align `BorrowerRepaymentPortal.tsx`: Tabular amortization schedule, waterfall allocation breakdown (fees -> penal -> interest -> principal), pay installment modal, and OTS settlement quote request.
  - Align `BorrowerOnboardingWizard.tsx`: Accessible 4-step wizard with verified badges.
* **Verification Gate:** Test suite `tests/run-all-tests.ts` passes; browser validation on borrower journey.

---

### Batch 5: Lender Experience & Model A Marketplace Overhaul
* **Scope:**
  - Align `LenderDashboard.tsx`: Clean portfolio summary cards, returns chart/breakdown, Escrow 1 wallet actions (Deposit/Withdraw), recent transactions. Remove confetti.
  - Align `ManualMarketplaceView.tsx`:
    - Filter bar with search, risk grade (A/B/C/D), tenure, and funding status.
    - Clean listing cards displaying loan amount, remaining funding, CIBIL score, interest rate, and anonymized borrower profile.
    - Listing details modal with full financial indicators and risk disclosures.
    - Explicit investment consent modal strictly enforcing:
      1. Individual recipient approval under Paragraph 34.
      2. Explicit risk declaration under Paragraph 46.
      3. Statutory ₹50,000 single-borrower cap under Paragraph 28.
* **Verification Gate:** Model A assertions and 403 auto-invest prohibition test pass.

---

### Batch 6: Internal Operations Console Overhaul
* **Scope:**
  - Align `InstitutionalOperationsLanding.tsx` into a clean dashboard overview.
  - Refactor operations sections into modular views:
    - Origination review console (`OperationsConsole.tsx`): Two-column layout with underwriting rule evaluation, applicant profile, and maker-checker approval buttons.
    - Loan servicing console: Active loans table, installment status, payment verification.
    - Delinquency management console: Aging buckets (1-30, 31-60, 61-90, 90+ DPD), collection cases, recovery notes.
    - Settlement & NOC console: Dual-control maker-checker approval for settlement waivers and digitally signed NOC generation.
    - 5-Way Escrow Reconciliation console: Core Ledger vs Escrow 1 vs Escrow 2 vs Bank vs PG with discrepancy breakdown and re-run trigger.
    - Integrations admin console: Simulator controls and health pings.
* **Verification Gate:** Operations test suite passes; reconciliation table renders cleanly.

---

### Batch 7: Internal Compliance Workspace Overhaul
* **Scope:**
  - Align `ComplianceAmlWorkspace.tsx` into the unified application shell.
  - Sub-queues presented with clean tab headers and accessible badge counters:
    - KYC/AML Review: Discrepancy flagging, document preview, maker-checker decisioning.
    - PEP & Sanctions Screening: Risk score badges, adverse media summary, determination notes.
    - Customer Verifications: Multi-provider verification log with ISO timestamps.
    - DPDP Consent Register: Purpose codes, notice version, timestamp, withdrawal status.
    - Grievance Ombudsman Queue: 30-day statutory SLA countdown, escalation triggers.
    - Regulatory Execution Gates: Visual audit log of RBI CoR, Escrow, and live disbursement gates.
* **Verification Gate:** Compliance test suites pass.

---

### Batch 8: Responsive Polish, Accessibility & Browser Testing
* **Scope:**
  - Test all screens at 375px (iPhone SE), 768px (iPad Mini), 1024px (iPad Pro / Desktop), and 1440px (MacBook Pro).
  - Verify zero horizontal scrolling on all viewports.
  - Run headless Chrome screenshot automation across all 25 screens.
  - Run accessibility audit and verify focus states, labels, and contrast.
  - Produce before-and-after screenshot evidence and completion documentation.
* **Verification Gate:** All 33 platform test suites pass; production Next.js build passes.
