# Phase 4 Implementation Plan: Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

**Document Reference:** `docs/implementation/phase-4/PHASE_4_IMPLEMENTATION_PLAN.md`  
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace  
**Selected Operating Model:** Model A — Manual Marketplace Listing & Explicit Selection  
**Branch:** `phase-4/manual-marketplace-origination`  
**Baseline Git Commit:** `6f6e11b`  
**Status:** AUTHORISED & IN PROGRESS  

---

## 1. Executive Summary & Goals

Phase 4 bridges the core financial database foundation built in Phase 3 with end-to-end borrower loan origination, explainable credit underwriting, and an institutional manual marketplace for peer lenders.

Under **Model A (Manual Marketplace Listing & Explicit Selection)**:
1. Borrowers submit comprehensive, multi-step loan applications with income, employment, and debt profile data.
2. The server-side Underwriting Engine runs a deterministic, 1,000-point explainable scorecard and hard knock-out checks.
3. Operations analysts and credit managers review borderline cases and approve eligible applications for marketplace listing.
4. Lenders discover anonymized loan opportunities, inspect transparent pricing and risk grades, and manually enter investment amounts.
5. Every single investment commitment requires **explicit, affirmative lender consent**; blind auto-investing, background pooling, and platform wallets are strictly prohibited.
6. The existing Phase 3 dedicated P2P subledger atomically commits allocations with concurrency protection, preventing over-allocation and enforcing RBI statutory limits.

---

## 2. Technical Stack & Governance Alignment

- **Frontend & Gateway:** Next.js 14 App Router with React Server/Client Components, Tailwind CSS, Lucide icons, and modern institutional fintech design principles (applying UI/UX Pro Max and Unslop guidelines).
- **Application Database:** PostgreSQL 16 (executed via `@electric-sql/pglite` for isolated zero-dependency local testing and `pg.Pool` for Docker Compose / production).
- **Financial Arithmetic:** 64-bit signed integer paise (`BIGINT`) with zero IEEE 754 floating-point usage.
- **Core Banking Engine:** Apache Fineract 1.10+ client for upstream synchronization.
- **Distributed Coordination:** Redis 7.2 (with in-process mock fallback) for Redlock distributed mutexes and token bucket rate limits.
- **Security & Privacy:** UIDAI Section 29 Aadhaar masking (`XXXX-XXXX-1234`), PAN HMAC-SHA256 blind indexing (`BNZPR****K`), AES-256-GCM envelope encryption.

---

## 3. Detailed Stage Breakdown

### Stage 1: Discovery & Planning
- Inspect codebase, existing routes, types, and schemas.
- Reconcile Phase 2 specifications with Phase 3 implementations.
- Author `PHASE_4_IMPLEMENTATION_PLAN.md` (this document) and initialize `docs/implementation/phase-4/`.

### Stage 2: Database Schema & Forward-Only Migration
- Create migration `src/db/migrations/004_marketplace_and_underwriting.sql`:
  - `underwriting_rule_sets`: Versioned underwriting rule catalog.
  - `underwriting_evaluations`: Evaluated scorecard dimensions ($S_1$ to $S_5$), FOIR, risk grades (Grade A to D), and knock-out decisions.
  - `underwriting_decision_history`: Immutable decision trail.
  - `manual_review_tasks`: Operations credit review queues.
  - `marketplace_listings`: Published loan listings with anonymized borrower metadata and funding progress.
  - `listing_state_history`: Audit trail for listing transitions.
  - `lender_investment_previews`: Short-lived preview calculations.
  - `lender_investment_commitments`: Investment commitments bound to subledger allocations.
  - `lender_consent_records`: Immutable affirmative consent audit trail.
  - `in_app_notifications`: Notification event log.

### Stage 3: Borrower Loan Origination Service
- Create `src/lib/borrower/application.ts`:
  - Draft creation, multi-step updates, field-level validations.
  - Income and FOIR pre-validation.
  - Idempotent final submission transitioning application to `SUBMITTED` / `IN_UNDERWRITING`.

### Stage 4: Explainable Credit Underwriting Engine
- Create `src/lib/underwriting/engine.ts`:
  - 1,000-point scorecard: Bureau Track Record (30%), Leverage & FOIR (25%), Cash Flow (20%), Employment (15%), Identity/Fraud (10%).
  - Hard Knock-Out Triggers (`KO-REG-001`, `KO-REG-002`, `KO-BUR-001`, `KO-LEV-001`, `KO-FRD-001`).
  - Output decisions: `APPROVED`, `REJECTED`, `MANUAL_REVIEW`, `INCOMPLETE`, `ON_HOLD`.
  - Operations maker-checker review action handler.

### Stage 5: Loan Pricing & Disclosures Module
- Create `src/lib/pricing/pricing.ts`:
  - Risk-graded reducing-balance interest rates (12.0% to 28.0% p.a.).
  - Standard APR calculations including platform facilitation fees.
  - Reducing-balance monthly EMI calculation.
  - Key Fact Statement (KFS) builder.
  - Statutory non-dismissible risk disclosure generation (loss of principal, no guaranteed return).

### Stage 6 & 7: Manual Marketplace & Explicit Lender Commitment (Model A)
- Create `src/lib/marketplace/service.ts`:
  - Operations listing management: Publish, pause, resume, cancel.
  - Marketplace search, filter, and sort (anonymized borrower ID `BL-XXXX`, city tier, risk grade).
  - Two-step investment flow:
    1. `previewInvestment()`: Validates limits and calculates exact proposed slice.
    2. `commitInvestmentWithConsent()`: Enforces affirmative consent, captures IP/timestamp, acquires distributed mutex, calls `P2PSubledgerService.allocateLenderSlice()`, and updates listing funding progress.
  - Statutory caps: ₹50,000 single borrower, ₹10L/₹50L aggregate lender.
  - Zero over-funding guarantee.

### Stage 8: Versioned REST API (`/api/v1/...`)
- Implement Next.js App Router route handlers:
  - `/api/v1/borrower/...`: Applications, draft saves, submission, dashboard.
  - `/api/v1/underwriting/...`: Evaluations, decision logs, manual review.
  - `/api/v1/admin/...`: Review queues, approvals, marketplace publish/pause.
  - `/api/v1/marketplace/...`: Listing discovery, listing details.
  - `/api/v1/lender/...`: Investment preview, affirmative commitment, portfolio.
- Security middleware: Server-side RBAC, ownership checks, rate limiting, idempotency interceptors.

### Stage 9: Institutional Frontend Experience
- Create polished, professional UI components:
  - Borrower Dashboard & Multi-Step Loan Application Wizard.
  - Operations Underwriting Review & Marketplace Publishing Console.
  - Lender Marketplace & Loan Opportunity Details with Explicit Confirmation Modal.

### Stage 10: Automated Testing & Verification
- Unit, integration, concurrency, security, and full synthetic end-to-end tests.
- Verify 100% test pass rate across all suites.
- Complete all 16 Phase 4 documentation deliverables.

---

## 4. Phase 4 Acceptance Criteria Matrix

| Criteria | Verification Target |
|---|---|
| Complete Borrower Application Wizard | Drafts save, resume, validate, submit with integer paise |
| Deterministic Underwriting Engine | 1,000-point scorecard + knock-out triggers + explainable adverse action codes |
| Operations Maker-Checker Console | Credit analyst review, approval, rejection with immutable reasons |
| Marketplace Listing Workflow | Only approved loans can be published by authorized staff |
| Model A Explicit Lender Consent | No auto-invest; explicit modal review and affirmative checkbox for each slice |
| Concurrency & Over-Funding Guard | Redlock / DB row lock ensures concurrent lenders cannot over-allocate |
| Statutory Exposure Caps | ₹50k single borrower cap, ₹10L/₹50L aggregate lender cap enforced |
| Zero Live Money Movement | Commitments recorded in subledger; zero live bank/escrow transfers |
| Comprehensive Test Pass | 100% pass across all unit, integration, and E2E suites |
| Complete Documentation | All 16 documents delivered in `docs/implementation/phase-4/` |
