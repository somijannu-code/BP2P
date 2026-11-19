# BANKSCART — PHASE 14: COMPLETE CUSTOMER PORTAL, ONBOARDING & BRAND AUDIT
**Project:** Bankscart Retail P2P Lending Platform  
**Target Public Website:** `www.bankscart.com`  
**Target Application:** `app.bankscart.com`  
**Repository:** `lendenclub-p2p-platform`  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Regulatory Baseline:** Reserve Bank of India NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Audit Environment:** Local Development / Sandbox (`localhost:3000`, PostgreSQL 16, Redis 7, Apache Fineract)  
**Execution Boundary:** **STRICTLY AUDIT & PLANNING ONLY** (Zero code modified, Zero migrations run, Zero schema edits)

---

## TABLE OF CONTENTS
1. [Section A: Executive Summary](#section-a-executive-summary)
2. [Section B: Portal Inventory](#section-b-portal-inventory)
3. [Section C: Branding Inventory](#section-c-branding-inventory)
4. [Section D: Domain and Environment Configuration Inventory](#section-d-domain-and-environment-configuration-inventory)
5. [Section E: Onboarding Flow Assessment](#section-e-onboarding-flow-assessment)
6. [Section F: Lender Portal Defect Register](#section-f-lender-portal-defect-register)
7. [Section G: Borrower Portal Defect Register](#section-g-borrower-portal-defect-register)
8. [Section H: Admin and Compliance Defect Register](#section-h-admin-and-compliance-defect-register)
9. [Section I: Functional Button & Interactive Element Inventory](#section-i-functional-button--interactive-element-inventory)
10. [Section J: Security and Financial Workflow Findings](#section-j-security-and-financial-workflow-findings)
11. [Section K: UI/UX Quality Findings](#section-k-uiux-quality-findings)
12. [Section L: Recommended Bankscart Architecture](#section-l-recommended-bankscart-architecture)
13. [Section M: Implementation Roadmap (Phases 15–21)](#section-m-implementation-roadmap-phases-1521)
14. [Section N: Risk Assessment & Non-Negotiable Invariants](#section-n-risk-assessment--non-negotiable-invariants)
15. [Section O: Comprehensive Testing Plan](#section-o-comprehensive-testing-plan)

---

## SECTION A: EXECUTIVE SUMMARY

### 1. Audit Context & Objectives
This audit was conducted under Phase 14 to inspect the existing retail peer-to-peer lending platform in preparation for rebranding and transitioning to **Bankscart** (`www.bankscart.com` for public marketing and discovery, `app.bankscart.com` for the authenticated application).

The audit was executed under a strict **fail-closed, read-only directive**: zero production or application code was altered, zero database migrations were executed, no schemas were modified, and existing authentication and financial ledger operations remain intact.

### 2. High-Level System Verdict
The underlying backend financial infrastructure—developed across Phases 1 through 13.2—demonstrates institutional-grade rigor:
- **Double-Entry Financial Subledger:** Backed by PostgreSQL 16 with immutable journal entries, explicit transaction isolation (`SERIALIZABLE` on commitments), and strict dual escrow account segregation (Escrow 1 for lender funding, Escrow 2 for borrower repayments).
- **Model A Compliance Engine:** Strictly enforces manual marketplace matching, prohibiting algorithmic auto-investment sweeps, portfolio pooling, and assured returns under RBI NBFC-P2P Directions 2025.
- **Prudential Limits:** Programmatically enforces statutory exposure ceilings (₹50,000 per lender to a single borrower under Paragraph 28; ₹10,00,000 aggregate borrower debt cap under Paragraph 27; ₹50,00,000 lender ceiling with CA Net Worth verification under Paragraph 26).

However, the **customer-facing portals and onboarding journeys exhibit significant product, branding, and architectural gaps** that must be resolved prior to public staging and external deployment:
1. **Pervasive Legacy Branding:** 64 distinct occurrences of `LenDenClub`, `LDC`, and `ldc_` identifiers are scattered across 27 source files in `src/`, spanning page titles, logos, cookies (`ldc_session`, `ldc_csrf`), themes (`ldc-theme`), input labels, disclaimer copy, and error messages.
2. **Architecture Bifurcation (SQLite Mock vs PostgreSQL Engine):** The React frontend state (`P2PContext`) is still partially coupled to a legacy SQLite prototype (`lendenclub_p2p.db` via `/api/state` and `/api/role/switch`), while production API routes (`/api/v1/*`) interact with authoritative PostgreSQL 16 tables. This causes state desynchronization between simulated UI buttons and real backend records.
3. **Missing Customer Entry Flow:** There is no dedicated initial screen asking *"How would you like to use Bankscart? [I WANT TO LEND] [I WANT TO BORROW]"*. Instead, the app relies on an administrative sandbox persona switcher embedded in the top navigation bar, exposing unauthenticated role toggles.
4. **Onboarding Journey Gaps:** The implemented onboarding wizards (5-step borrower, 4-step lender) omit Email OTP authentication, lack integrated document uploads (relying on separate modals), bundle personal data before PAN verification, and accept client-supplied `participantId` fields.
5. **Critical Security Findings:** While the core investment commitment engine (`/api/v1/lender/investments/commit`) strictly derives lender identity from session cookies, several onboarding and servicing endpoints (`/api/v1/onboarding/borrower`, `/api/v1/onboarding/lender`, `/api/v1/onboarding/consents`, `/api/v1/servicing/loans/[id]/repayments`) accept client-supplied participant or actor IDs.
6. **UI/UX Overload:** The global navigation header is overcrowded with 10 interactive widgets; simulator actions ("Simulate Monthly Cycle") are visible on the investor dashboard; and data tables lack mobile pagination and responsive collapse.

---

## SECTION B: PORTAL INVENTORY

The platform comprises 6 functional portals and customer workspaces across Next.js App Router components and 44 REST/JSON API routes.

### 1. Visual & Workflow Portals

| Portal / View | Component File | Route / Tab | Target Bankscart Domain | Primary Audience & Functionality |
| :--- | :--- | :--- | :--- | :--- |
| **Public Discovery Portal** | `src/components/public/PublicLandingView.tsx` | `/?role=PUBLIC&tab=public_overview` | `www.bankscart.com` | Institutional marketing, Model A architecture overview, RBI compliance pillars, comparison table, fee schedule, and FAQs. |
| **Customer Role Selection** | *Missing (Target Phase 15)* | `/entry` or `/onboarding/select-role` | `app.bankscart.com` | Clean entry screen: *"How would you like to use Bankscart?"* with two prominent cards: `I WANT TO LEND` and `I WANT TO BORROW`. |
| **Retail Lender Portal** | `src/components/lender/LenderDashboard.tsx`<br>`src/components/lender/ManualMarketplaceView.tsx`<br>`src/components/lender/LenderServicingDashboard.tsx` | `/?role=LENDER`<br>`tab=dashboard`<br>`tab=marketplace`<br>`tab=servicing` | `app.bankscart.com/lender/*` | Portfolio balance, unallocated Escrow 1 float, manual loan listing inspection, affirmative commitment with KFS review, and repayment returns ledger. |
| **Retail Borrower Portal** | `src/components/borrower/BorrowerDashboard.tsx`<br>`src/components/borrower/LoanApplicationWizard.tsx`<br>`src/components/borrower/BorrowerRepaymentPortal.tsx` | `/?role=BORROWER`<br>`tab=borrower_overview`<br>`tab=apply_loan`<br>`tab=repayments` | `app.bankscart.com/borrower/*` | Active loan status, multi-step loan origination wizard, repayment schedules, payoff quote generation, and collection PTP logging. |
| **Customer Onboarding** | `src/components/onboarding/BorrowerOnboardingWizard.tsx`<br>`src/components/onboarding/LenderOnboardingWizard.tsx`<br>`src/components/onboarding/CustomerVerificationTracker.tsx` | `tab=borrower_onboarding`<br>`tab=lender_onboarding` | `app.bankscart.com/onboarding/*` | Step-by-step KYC collection, PAN verification, bank account details (penny-drop), CA Net Worth inputs, and statutory DPDP consents. |
| **Institutional Operations & Servicing** | `src/components/admin/InstitutionalOperationsLanding.tsx`<br>`src/components/admin/OperationsConsole.tsx`<br>`src/components/admin/OperationsServicingConsole.tsx` | `/?role=ADMIN`<br>`tab=operations`<br>`tab=origination`<br>`tab=servicing_ops` | `app.bankscart.com/ops/*` | Maker-checker loan underwriting, disbursement authorization, delinquency monitoring, loan restructuring, and dual-control settlement approval. |
| **Governance, Compliance & AML** | `src/components/admin/ComplianceAmlWorkspace.tsx`<br>`src/components/compliance/CustomerGrievanceModal.tsx`<br>`src/components/admin/IntegrationAdminConsole.tsx`<br>`src/components/admin/BusinessAnalyticsView.tsx` | `tab=compliance`<br>`tab=integrations`<br>`tab=analytics` | `app.bankscart.com/admin/*` | Sanctions/PEP screening, STR/CTR transaction monitoring, RBI Grievance Redressal (GRO), core ledger reconciliation, and safety execution gates. |

### 2. Backend API Endpoint Catalog

```
src/app/api/
├── health/route.ts                                    [GET] System health & component readiness
├── ready/route.ts                                     [GET] DB migration & execution gate verification
├── state/route.ts                                     [GET] Legacy SQLite prototype state (P2PContext)
├── role/switch/route.ts                               [POST] Dev sandbox persona switcher & session issuer
├── pin/route.ts                                       [POST] Screen lock session verification (PIN 1234)
├── escrow/deposit/route.ts                            [POST] Legacy Escrow 1 deposit simulation
├── escrow/withdraw/route.ts                           [POST] Legacy Escrow 1 withdrawal simulation
└── v1/
    ├── auth/
    │   ├── login/route.ts                             [POST] Password + TOTP authentication
    │   ├── logout/route.ts                            [POST] Session cookie termination & audit log
    │   ├── register/route.ts                          [POST] Staging user registration
    │   ├── session/route.ts                           [GET] Authoritative session state validation
    │   ├── recovery/route.ts                          [POST] Password recovery token generation
    │   ├── revoke/route.ts                            [POST] Administrative session termination
    │   ├── admin/assign-role/route.ts                 [POST] Administrative RBAC assignment
    │   └── oidc/{login,callback,logout}/route.ts      [GET/POST] OIDC enterprise SSO integrations
    ├── marketplace/
    │   ├── listings/route.ts                          [GET] Public active loan listings (anonymized)
    │   ├── listings/[id]/route.ts                     [GET] Specific loan listing details & KFS
    │   └── listings/[id]/borrower-identity/route.ts   [POST] Borrower identity disclosure with audit
    ├── lender/investments/
    │   ├── preview/route.ts                           [POST] Investment slice preview & KFS generation
    │   └── commit/route.ts                            [POST] Strict Model A investment commitment
    ├── borrower/applications/
    │   ├── route.ts                                   [GET/POST] Borrower loan draft save & listing
    │   ├── [id]/route.ts                              [GET/PUT] Specific loan application details
    │   └── [id]/submit/route.ts                       [POST] Final loan submission for underwriting
    ├── onboarding/
    │   ├── borrower/route.ts                          [POST] Borrower profile & KYC data ingestion
    │   ├── lender/route.ts                            [POST] Lender suitability & exposure certification
    │   ├── kyc/verify/route.ts                        [POST] PAN verification & penny-drop trigger
    │   ├── consents/route.ts                          [GET/POST] DPDP purpose-specific consent manager
    │   └── applications/route.ts                      [GET] Onboarding status review
    ├── servicing/
    │   ├── loans/route.ts                             [GET] Servicing accounts with tenant isolation
    │   ├── loans/[id]/route.ts                        [GET] Comprehensive servicing ledger details
    │   ├── loans/[id]/repayments/route.ts             [POST] Repayment allocation & Fineract posting
    │   ├── loans/[id]/settlement/route.ts             [POST] Payoff quote & settlement execution
    │   ├── loans/[id]/close/route.ts                  [POST] Full loan closure & NOC certificate
    │   ├── collections/route.ts                       [GET/POST] Delinquency cases, call logs & PTP
    │   └── reconciliation/route.ts                    [POST] 5-way escrow ledger reconciliation
    ├── admin/
    │   ├── operations/stats/route.ts                  [GET] Platform operational metrics
    │   ├── tasks/route.ts                             [GET] Maker-checker task queues
    │   ├── tasks/[id]/route.ts                        [POST] Task approve/reject execution
    │   ├── compliance/metrics/route.ts                [GET] AML/KYC compliance health indicators
    │   ├── compliance/cases/route.ts                  [GET] PEP & AML flagged participant cases
    │   ├── compliance/cases/[id]/decision/route.ts    [POST] Compliance clearance or freeze action
    │   ├── integrations/route.ts                      [GET] Fineract, Redis, DB & provider telemetry
    │   └── analytics/route.ts                         [GET] Business volume, NPA & IRR analytics
    └── notifications/
        ├── route.ts                                   [GET] In-app notification center feed
        └── webhook/route.ts                           [POST] HMAC-verified external provider webhook
```

---

## SECTION C: BRANDING INVENTORY

An automated code scan identified **64 occurrences across 27 source files** referencing `LenDenClub`, `LDC`, or `ldc_`.

### 1. Customer-Facing Copy to Replace with Bankscart

| File Path | Line | Current Code / Copy | Target Bankscart Replacement |
| :--- | :--- | :--- | :--- |
| `src/app/layout.tsx` | 6 | `title: 'LenDenClub \| Peer-to-Peer Lending Platform'` | `title: 'Bankscart \| Peer-to-Peer Lending Platform'` |
| `src/app/page.tsx` | 93 | `<span ...>LDC</span>` (Loading Screen Badge) | `<span ...>BS</span>` or Bankscart Logo Mark |
| `src/components/layout/Header.tsx` | 79 | `<div ...>LDC</div>` | Bankscart geometric emblem / logo |
| `src/components/layout/Header.tsx` | 84 | `LenDen<span className="...">Club</span>` | `Banks<span className="...">cart</span>` |
| `src/components/Navbar.tsx` | 24 | `<span ...>LDC</span>` | `Bankscart` |
| `src/components/layout/Footer.tsx` | 16 | `<div ...>LDC</div>` | Bankscart Icon |
| `src/components/layout/Footer.tsx` | 20 | `LenDenClub Institutional P2P Lending Platform` | `Bankscart Institutional P2P Lending Platform` |
| `src/components/layout/Footer.tsx` | 53 | `LenDenClub Operations Hub, Unit 401...` | Bankscart Registered Office Address |
| `src/components/layout/Footer.tsx` | 54 | `grievance@lendenclub.staging.local` | `grievance@bankscart.com` |
| `src/components/layout/Footer.tsx` | 101 | `© 2026 LenDenClub Technologies Pvt. Ltd.` | `© 2026 Bankscart Technologies Pvt. Ltd. (or NBFC Entity)` |
| `src/components/public/PublicLandingView.tsx` | 82 | `LenDenClub provides institutional digital lending...` | `Bankscart provides institutional digital lending...` |
| `src/components/public/PublicLandingView.tsx` | 138 | `LenDenClub (Model A Enforced)` | `Bankscart (Model A Enforced)` |
| `src/components/onboarding/LenderOnboardingWizard.tsx` | 250 | `label="Planned Investment on LenDenClub (₹)"` | `label="Planned Investment on Bankscart (₹)"` |
| `src/components/onboarding/LenderOnboardingWizard.tsx` | 384 | `LenDenClub does not assure the return of principal...` | `Bankscart does not assure the return of principal...` |
| `src/components/compliance/CustomerGrievanceModal.tsx` | 232 | `LenDenClub enforces strict compliance with Paragraph 47...` | `Bankscart enforces strict compliance with Paragraph 47...` |
| `src/lib/compliance/grievance.ts` | 104 | `officeAddress: 'LenDenClub Compliance Office...'` | Bankscart Grievance Office Address |
| `src/lib/compliance/grievance.ts` | 106 | `email: 'grievance.designate@lendenclub.internal'` | `gro@bankscart.com` |
| `src/lib/auth/totp.ts` | 53 | `issuer = 'LenDenClub-Staging'` | `issuer = 'Bankscart'` |
| `tailwind.config.js` | 14 | `// LenDenClub Emerald Green` | `// Bankscart Theme Palette` |

### 2. Technical & Cookie Identifiers (Gradual Migration Plan)

The following identifiers do not face the customer directly but represent technical debt and naming inconsistencies:

| Identifier | Current Occurrence | File Locations | Recommended Action |
| :--- | :--- | :--- | :--- |
| `ldc_session` | Session Auth Cookie | `src/middleware.ts`<br>`src/lib/auth/session.ts`<br>`src/lib/security/env-validator.ts` | Migrate to `bankscart_session` in Phase 15. Provide backward compatibility fallback during transition. |
| `ldc_csrf` | CSRF Double-Submit Cookie | `src/middleware.ts`<br>`src/lib/auth/session.ts`<br>`src/lib/auth/csrf.ts`<br>`src/components/admin/IntegrationAdminConsole.tsx` | Migrate to `bankscart_csrf`. |
| `ldc-theme` | Dark Theme LocalStorage Key | `src/app/layout.tsx`<br>`src/components/layout/Header.tsx` | Migrate to `bankscart-theme`. Read `ldc-theme` if `bankscart-theme` is null. |
| `lendenclub-p2p-platform` | Service / App Name | `package.json`<br>`src/app/api/health/route.ts`<br>`src/lib/infra/structured-logger.ts` | Rename to `bankscart-p2p-platform`. |
| `lendenclub/staging/pg16` | S3 Backup Prefix | `src/lib/infra/cloud-backup.ts`<br>`.env.staging.example` | Update env default to `bankscart/staging/pg16`. |
| `lendenclub_p2p.db` | Legacy SQLite File | `src/lib/db.ts`<br>`src/app/api/escrow/*` | Decommission SQLite dependencies in Phase 16 in favor of PostgreSQL. |

### 3. Legal, Contractual & Technical Terms to Preserve

Do **not** perform bulk string replacement on the following terms:
1. **Regulatory Citations:** References to Reserve Bank of India Master Directions (`RBI/DOR/2025-26/370`), Information Utility (NeSL), Central KYC Registry (CKYCR), and Credit Information Companies (CICRA 2005) must remain legally accurate.
2. **Escrow Trustee Partner:** References to `ICICI Trustee Services Limited` and `ICICI Bank Limited` represent authentic institutional dual escrow arrangements and must be retained until formal trustee agreements change.
3. **Core Banking System (CBS):** References to `Apache Fineract` represent the open-source banking ledger and subledger integration.
4. **Corporate NBFC-P2P Entity:** Where legal loan agreements reference the underlying NBFC Certificate of Registration (CoR) holder (e.g., `Innofin Solutions Private Limited`), these must be parameterized in `src/config/brand.config.ts` so the appropriate legal entity and license number are rendered.

### 4. Reusable Branding Architecture Recommendation

Currently, branding strings are hardcoded in individual JSX elements. In Phase 15, all customer-facing branding must be centralized in a dedicated configuration file:

```typescript
// Proposed: src/config/brand.config.ts
export const BRAND_CONFIG = {
  name: 'Bankscart',
  legalEntityName: process.env.NEXT_PUBLIC_LEGAL_ENTITY_NAME || 'Bankscart Financial Services Private Limited',
  nbfcP2pLicenseRef: process.env.NEXT_PUBLIC_NBFC_P2P_LICENSE || 'RBI NBFC-P2P CoR Pending/Staging',
  domains: {
    marketing: process.env.NEXT_PUBLIC_MARKETING_URL || 'https://www.bankscart.com',
    app: process.env.NEXT_PUBLIC_APP_URL || 'https://app.bankscart.com',
    support: 'https://www.bankscart.com/support',
  },
  support: {
    email: 'support@bankscart.com',
    groEmail: 'gro@bankscart.com',
    phone: '+91 22 4000 0000',
    address: 'Bankscart Operations Hub, Financial District, Mumbai, MH 400051',
  },
  theme: {
    storageKey: 'bankscart-theme',
    cookieSession: 'bankscart_session',
    cookieCsrf: 'bankscart_csrf',
  },
};
```

---

## SECTION D: DOMAIN AND ENVIRONMENT CONFIGURATION INVENTORY

### 1. Active Ports and Local Service Allocation

The audit confirmed the following active local infrastructure configuration:

| Service | Protocol | Local Binding | Configuration Source | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Next.js Web / API Server** | HTTP / HTTPS | `::3000` (Dual-Stack) | `npx next start -H :: -p 3000` | **Running** (Daemon `task-10220`) |
| **PostgreSQL 16 Database** | TCP / SSL | `127.0.0.1:5432` / `5433` | `DATABASE_URL` in `.env` | **Running** (17 migrations applied) |
| **Redis 7 In-Memory Cache** | TCP | `127.0.0.1:6379` / `6380` | `REDIS_URL` in `.env` | **Running** (Session revocation store) |
| **Apache Fineract 1.9** | HTTP | `127.0.0.1:8080` | `FINERACT_API_URL` | Configured via client adapter |
| **Nginx Reverse Proxy / TLS** | HTTPS | `0.0.0.0:8443` | `nginx.conf` | Staging TLS termination proxy |

### 2. Hardcoded URL & Endpoint Analysis

A comprehensive scan across `src/` identified 12 files with URL or IP references:
- **Client IP Fallbacks (`127.0.0.1`):** In `src/middleware.ts` (line 56), `src/app/api/v1/auth/login/route.ts` (line 15), `src/app/api/v1/lender/investments/commit/route.ts` (line 35), and `src/app/api/v1/onboarding/consents/route.ts` (line 38), `127.0.0.1` is used as a fallback when `x-forwarded-for` or `x-real-ip` headers are absent.
- **Fineract Default Endpoint:** `src/lib/fineract/client.ts` (line 51) contains fallback: `'http://127.0.0.1:8080/fineract-provider/api/v1'`.
- **Sandbox E-Sign URL:** `src/lib/esign/sandbox-provider.ts` (lines 86, 242) contains `'https://sandbox-esign.lendenclub.internal/sign/...'`.
- **RBI Online Portal Link:** `src/components/layout/Footer.tsx` (line 82) links to authentic RBI portal: `'https://cms.rbi.org.in'`.

### 3. Future Domain & Environment Configuration

The production architecture will split the platform across two subdomains:
- `www.bankscart.com`: Public marketing, compliance standing, calculator, educational content.
- `app.bankscart.com`: Customer role selection, onboarding, lender portal, borrower portal, and admin consoles.

#### Cross-Subdomain CORS & Cookie Strategy:
1. **CORS Origins:** `src/middleware.ts` must allow both `https://www.bankscart.com` and `https://app.bankscart.com` via `CORS_ALLOWED_ORIGINS`.
2. **Cookie Domain Scope:** `src/lib/auth/session.ts` currently sets cookies with no domain attribute (defaulting to the exact host). In production, setting `domain: '.bankscart.com'` enables seamless session sharing between `app.bankscart.com` and public micro-frontends on `www.bankscart.com`, while `domain: undefined` (or explicit `app.bankscart.com`) keeps cookies strictly isolated to the application subdomain.
3. **Double-Submit CSRF Check:** In `src/middleware.ts` (lines 167–186), the middleware verifies `new URL(origin).host === host`. If a form on `www.bankscart.com` posts to `app.bankscart.com/api/*`, this origin check will reject the mutation with `CSRF_ORIGIN_MISMATCH`. The middleware must be updated to validate origins against `getAllowedCorsOrigins()` rather than strictly requiring `origin.host === host`.

---

## SECTION E: ONBOARDING FLOW ASSESSMENT

The planned Bankscart onboarding experience was compared against the current codebase:

```
TARGET BANKSCART ONBOARDING JOURNEY:
[Step 1: Role Selection] -> [Step 2: Email Entry] -> [Step 3: Email OTP] -> [Step 4: PAN Verification] -> 
[Step 5: Basic Info] -> [Step 6: KYC & Docs] -> [Step 7: Bank Verification] -> [Step 8: Declarations/Consents] -> 
[Step 9: Progress Tracker] -> [Step 10: Portal Routing]
```

### Detailed Step-by-Step Evaluation

| Planned Step | Current Implementation Status | Code Location | Implemented vs Target Gaps |
| :--- | :--- | :--- | :--- |
| **Step 1: Role Selection**<br>(*"I want to lend"* vs *"I want to borrow"*)| **Partially Working (Sandbox Only)** | `src/app/page.tsx`<br>`src/components/layout/Header.tsx` | **Missing dedicated entry screen.** Currently toggled via Header buttons or URL query params (`?role=LENDER`). No standalone card selection screen for first-time visitors. |
| **Step 2: Email Address Entry** | **Backend Working, Frontend Missing** | `src/app/api/v1/auth/register/route.ts` | The API supports email registration, but the onboarding wizards (`BorrowerOnboardingWizard`, `LenderOnboardingWizard`) omit email collection entirely, starting directly at personal names. |
| **Step 3: Email OTP Verification** | **Missing** | `src/lib/notifications/provider.ts` | `NotificationProviderService` supports `OTP_EMAIL` dispatch, but there are **no customer-facing OTP generation or verification API endpoints** (`/api/v1/auth/otp/*`). Auth uses passwords and TOTP apps. |
| **Step 4: PAN Info & Verification** | **Functional** | `src/lib/kyc/service.ts`<br>`src/app/api/v1/onboarding/kyc/verify/route.ts` | Validates PAN regex and queries simulated NSDL verification. However, in the borrower wizard it is bundled in Step 3 after personal info, instead of being Step 4 upfront. |
| **Step 5: Basic Personal Information** | **Functional** | `BorrowerOnboardingWizard.tsx`<br>`LenderOnboardingWizard.tsx` | Collects name, DOB, gender, address, occupation, income. **Defect:** Form is pre-filled with demo values (`Rahul Sharma`, `Priya Patel`) that bypass clean user input. |
| **Step 6: KYC & Document Collection** | **Partially Working (Separated)** | `src/components/KycModal.tsx`<br>`src/lib/security/document-vault.ts` | Document upload is absent from the onboarding wizards. Users must trigger a separate `KycModal` popup. AES-256 encrypted vault exists on backend. |
| **Step 7: Bank Account Verification**<br>*(STRICTLY NO PASSWORDS/PINS)* | **Functional (Safe IMPS Mock)** | `src/app/api/v1/onboarding/kyc/verify/route.ts`<br>`src/lib/kyc/service.ts` | Collects Account Number & IFSC. Verifies via simulated IMPS penny-drop. **Confirmed:** Zero queries for ATM PIN, UPI PIN, or bank passwords. |
| **Step 8: Declarations, Consents & Limits** | **Functional** | `src/lib/consent/manager.ts`<br>`src/app/api/v1/onboarding/consents/route.ts` | Enforces DPDP purpose-specific consent records and Model A statutory risk warnings. Lender wizard checks ₹10L CA Net Worth threshold and ₹50L aggregate limit. |
| **Step 9: Progress & Verification Tracker** | **Partially Working** | `src/components/onboarding/CustomerVerificationTracker.tsx` | Component renders verification status badges (PAN, IMPS, Aadhaar, AML). Currently embedded only inside dashboards, not as a dedicated full-page waiting screen. |
| **Step 10: Intelligent Portal Routing** | **Broken / Missing** | `src/components/onboarding/*.tsx` | Upon wizard completion, the UI simply renders an inline success card. It does not automatically redirect the verified user to `app.bankscart.com/lender/marketplace` or `app.bankscart.com/borrower/dashboard`. |

---

## SECTION F: LENDER PORTAL DEFECT REGISTER

| Defect ID | Severity | File Location | Defect Description | Root Cause | Recommended Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DEF-LEN-01` | **High** | `src/components/lender/LenderDashboard.tsx:103` | **Simulation button exposed in investor header:** "Simulate Monthly Cycle" button appears directly on the investor dashboard, generating confusion between staging simulation and real lending. | Dev simulation helper was placed directly in primary user navigation. | Remove button from customer dashboard. Restrict simulation triggers to `IntegrationAdminConsole` or dev tooling. |
| `DEF-LEN-02` | **Medium** | `src/components/lender/FmppView.tsx`<br>`src/components/lender/MarketplaceView.tsx` | **Dead legacy code in repository:** `FmppView.tsx` describes prohibited pooling and auto-invest algorithms ("LenDenClub's flagship algorithm that distributes your deposit into hundreds of ₹200 micro-loans"). Neither file is imported in `page.tsx`. | Deprecated components from Phase 9/10 were left uncleaned in the folder. | Safely archive or delete dead files to avoid developer confusion and prevent compliance audit red flags. |
| `DEF-LEN-03` | **High** | `src/components/lender/LenderDashboard.tsx:21`<br>`src/context/P2PContext.tsx` | **Wallet balance desynchronized from core ledger:** The dashboard displays `wallet.balance` from `P2PContext`, which reads from SQLite `lendenclub_p2p.db` rather than the authoritative PostgreSQL subledger (`loan_allocations` / `journal_entries`). | Incomplete migration of frontend state from prototype SQLite to PostgreSQL API. | Refactor `LenderDashboard` to fetch authoritative Escrow 1 balances from `/api/v1/servicing/loans` or a dedicated `/api/v1/lender/wallet` endpoint. |
| `DEF-LEN-04` | **Critical** | `src/components/onboarding/LenderOnboardingWizard.tsx:74` | **Client-controlled participant ID:** Wizard submits hardcoded `participantId: 201` in POST request body to `/api/v1/onboarding/lender`. | Wizard was implemented for mock user 201 without deriving ID from auth session. | Derive `participantId` strictly from server-side session token in `auth.userId`. Reject client-supplied IDs. |
| `DEF-LEN-05` | **Medium** | `src/components/onboarding/LenderOnboardingWizard.tsx:59` | **Client-only exposure cap validation:** Aggregate limit (> ₹50L) and CA Net Worth threshold (> ₹10L) are checked in frontend state, but if a malicious client bypasses the wizard, backend validation relies on declared inputs. | Trusting client-side form calculation for `totalDeclaredExposure`. | Enforce strict backend validation in `LenderOnboardingService` before creating investor profile. |
| `DEF-LEN-06` | **Low** | `src/components/onboarding/LenderOnboardingWizard.tsx:37` | **CA Certificate UDIN lacks document upload:** Wizard accepts a plain text UDIN (`caUdin`) but does not allow uploading the certified CA Net Worth PDF document. | Document upload vault was not integrated into wizard form. | Add file upload field connected to `DocumentVaultService` (`/api/v1/documents/upload`). |
| `DEF-LEN-07` | **Medium** | `src/components/lender/LenderDashboard.tsx:36` | **Deposit & withdrawal modals trigger local SQLite mocks:** Clicking "Deposit" or "Withdraw" calls `addMoney` / `withdrawMoney` in `P2PContext`, modifying `lendenclub_p2p.db` without executing real escrow instructions. | Modals reuse Phase 9 mock wallet methods. | Wire modals to real bank transfer / virtual account payment instructions. |
| `DEF-LEN-08` | **Low** | `src/components/lender/ManualMarketplaceView.tsx:50` | **Listing borrower code normalization logic:** Frontend manually maps `anonymizedBorrowerCode || anonymizedBorrowerId || Loan #id`. | Inconsistent property naming in backend API responses. | Normalize listing response DTO in `/api/v1/marketplace/listings` to consistently return `anonymizedBorrowerCode`. |

---

## SECTION G: BORROWER PORTAL DEFECT REGISTER

| Defect ID | Severity | File Location | Defect Description | Root Cause | Recommended Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DEF-BOR-01` | **High** | `src/components/borrower/BorrowerDashboard.tsx:60`<br>`src/components/borrower/LoanApplicationWizard.tsx` | **Confusing duplicate loan application paths:** Borrower dashboard has an inline quick application form that calls `applyLoan` (saving to SQLite), while the "Apply for Loan" button launches `LoanApplicationWizard` (saving to PostgreSQL). | Two generations of application forms coexisting on the same screen. | Remove the inline quick application form. Make `LoanApplicationWizard` the sole, canonical origination path. |
| `DEF-BOR-02` | **Critical** | `src/components/onboarding/BorrowerOnboardingWizard.tsx:102` | **Client-controlled participant ID:** Borrower onboarding submits hardcoded `participantId: 101` in POST request body to `/api/v1/onboarding/borrower`. | Wizard relies on prototype persona ID. | Derive `participantId` strictly from authenticated server-side session. |
| `DEF-BOR-03` | **Medium** | `src/components/onboarding/BorrowerOnboardingWizard.tsx:26` | **Pre-filled dummy data in onboarding wizard:** Form fields default to `'Rahul'`, `'Sharma'`, `'ABCDE1234F'`, `'10987654321'`, which bypasses authentic form validation and misleads users. | Sandbox test fixtures hardcoded as React initial state. | Initialize form fields to empty strings. Populate only from verified session or NSDL PAN inquiry. |
| `DEF-BOR-04` | **Low** | `src/components/borrower/BorrowerDashboard.tsx:116` | **Hardcoded demo credit metrics:** CIBIL Score card displays `[DEMO DATA]` and defaults to 765 Grade A; eNACH card displays static active mandate. | Prototype cards were never wired to real credit bureau pull API. | Connect cards to `/api/v1/borrower/credit-profile` and display real bureau inquiry status. |
| `DEF-BOR-05` | **High** | `src/components/borrower/BorrowerRepaymentPortal.tsx:18` | **Insecure fallback to first servicing loan:** If `loanId` is not provided, the component fetches `/api/v1/servicing/loans` and selects `listJson.data[0].loan_id`. | Frontend attempt to handle missing query params without proper tenant scoping. | Require explicit `loanId`. Rely strictly on tenant-isolated API response where borrower only sees their own loans. |
| `DEF-BOR-06` | **High** | `src/components/borrower/BorrowerRepaymentPortal.tsx:28` | **Client-supplied actor ID in repayments:** Repayment submission passes `{ actorId: 'BORROWER_PORTAL' }` in the POST body. | Servicing API accepted client-provided audit actor. | Override `actorId` on the server using `auth.userId` and `auth.role`. |
| `DEF-BOR-07` | **Critical** | `src/app/api/v1/servicing/loans/[id]/settlement/route.ts:22` | **Borrower can generate settlement quote with self-specified waiver:** The route allows `BORROWER` role to call `GENERATE_QUOTE` with arbitrary `waiverPaise` and then execute it via `EXECUTE_SETTLEMENT`. | Lack of dual-control authorization check on `waiverPaise`. | Prohibit `BORROWER` from passing `waiverPaise > 0`. Require Operations Maker-Checker dual control for all loan waivers. |
| `DEF-BOR-08` | **Medium** | `src/components/onboarding/BorrowerOnboardingWizard.tsx` | **Missing document upload step:** The borrower wizard has no file upload interface for salary slips, bank statements, or address proof. | Document vault upload was decoupled from the 5-step wizard. | Add Step 6 (Document Upload) directly into the wizard. |

---

## SECTION H: ADMIN AND COMPLIANCE DEFECT REGISTER

| Defect ID | Severity | File Location | Defect Description | Root Cause | Recommended Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DEF-ADM-01` | **Critical** | `src/components/layout/Header.tsx:102`<br>`src/app/api/role/switch/route.ts` | **Client-side persona switcher allows immediate ADMIN escalation:** Clicking "Operations & Compliance" immediately switches session to `ADMIN` with full access to underwriting, maker-checker queues, and compliance. | Dev persona switcher is enabled in local environment and embedded in header. | Restrict persona switching strictly to `NODE_ENV === 'development'` behind explicit feature flag. In staging/production, require authentic login at `/api/v1/auth/login`. |
| `DEF-ADM-02` | **Medium** | `src/components/layout/Footer.tsx:53` | **Hardcoded LenDenClub staging contact info:** Footer displays `LenDenClub Operations Hub, Unit 401...` and `grievance@lendenclub.staging.local`. | Staging footer copy from Phase 11 was not parameterized. | Replace with Bankscart contact details and link to official Grievance Redressal Officer. |
| `DEF-ADM-03` | **Low** | `src/components/admin/IntegrationAdminConsole.tsx:82` | **Hardcoded cookie regex targeting `ldc_csrf`:** Console parses document cookies using `/(?:^|;\s*)ldc_csrf=([^;]+)/`. | Direct DOM cookie parsing instead of shared auth utility. | Replace with centralized CSRF helper or update regex to support `bankscart_csrf`. |
| `DEF-ADM-04` | **Medium** | `src/components/admin/OperationsConsole.tsx` | **Maker-checker dual control lacks separate visual identities:** Underwriting approval uses maker/checker tabs within the same screen without enforcing distinct authenticated employee sessions. | Local development convenience allowed single user to act as both maker and checker. | In staging, enforce that Maker and Checker must have distinct `auth.userId` records. |
| `DEF-ADM-05` | **High** | `src/app/page.tsx:135` | **Hardcoded participant ID passed to Grievance Modal:** `<CustomerGrievanceModal participantId={effectiveRole === 'LENDER' ? 2 : 101} />`. | Parent page hardcoded mock participant IDs when rendering the global modal. | Derive `participantId` from `user.id` or session context. |
| `DEF-ADM-06` | **Low** | `src/components/admin/BusinessAnalyticsView.tsx` | **Analytics terminology references legacy concepts:** Metrics mention historical FMPP allocations alongside Model A numbers. | Old analytics calculation labels remained unchanged. | Update analytics descriptions to strictly reflect Model A retail marketplace metrics. |

---

## SECTION I: FUNCTIONAL BUTTON & INTERACTIVE ELEMENT INVENTORY

The audit inventoried **62 visible interactive elements** across all portals to verify their actual implementation status:

```
Status Legend:
- Working: Fully functional, connected to backend API/DB, validated.
- Partially Working: UI functions but relies on fallback, mock, or incomplete wiring.
- Broken: Throws error, produces unexpected result, or fails execution.
- Mocked: Purely visual response (modifies React/SQLite state only, no real backend action).
- No Action: Button has empty onClick or unhandled handler.
```

### 1. Global Layout & Public Discovery Elements

| # | Element Label | Portal / Location | File & Line | Backend Action / API Endpoint | Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Explore Marketplace (Lender)** | Public Landing | `PublicLandingView.tsx:88` | Switches role to `LENDER`, navigates to `marketplace` tab | **Working** |
| 2 | **Borrower Portal** | Public Landing | `PublicLandingView.tsx:100` | Switches role to `BORROWER`, navigates to `borrower_overview` tab | **Working** |
| 3 | **Operations Hub** | Public Landing | `PublicLandingView.tsx:110` | Switches role to `ADMIN`, navigates to `operations` tab | **Working** |
| 4 | **FAQ Accordion Toggles** | Public Landing | `PublicLandingView.tsx:39` | Toggles local state `openFaq` (0 to 4) | **Working** |
| 5 | **Theme Toggle (Sun/Moon)** | Global Header | `Header.tsx:220` | Toggles `.dark` class, updates `localStorage['ldc-theme']` | **Working** |
| 6 | **Persona Switcher (4 Buttons)** | Global Header | `Header.tsx:102` | Calls `onSelectRole`, triggers `/api/role/switch` | **Working (Dev Only)** |
| 7 | **Escrow Float Pill** | Global Header | `Header.tsx:168` | Navigates to `dashboard` tab | **Working** |
| 8 | **Notification Bell** | Global Header | `Header.tsx:178` | Opens popover, fetches `/api/v1/notifications` | **Working** |
| 9 | **KYC Shield Button** | Global Header | `Header.tsx:181` | Opens `KycModal` popup | **Working** |
| 10 | **Support / Grievance Icon** | Global Header | `Header.tsx:196` | Opens `CustomerGrievanceModal` | **Working** |
| 11 | **Statement Button** | Global Header | `Header.tsx:208` | Opens `StatementModal` popup | **Partially Working** (Mock Data) |
| 12 | **Session Lock Button** | Global Header | `Header.tsx:230` | Calls `lockSession()`, displays `LockScreen` overlay | **Working** |
| 13 | **Mobile Nav Drawer Toggle** | Global Header | `Header.tsx:59` | Toggles mobile sidebar drawer | **Working** |

### 2. Lender Portal Elements

| # | Element Label | Portal / Location | File & Line | Backend Action / API Endpoint | Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 14 | **Manual Marketplace Tab** | Lender Dashboard | `LenderDashboard.tsx:88` | Tab navigation to `marketplace` | **Working** |
| 15 | **Simulate Monthly Cycle** | Lender Dashboard | `LenderDashboard.tsx:96` | Calls `simulateMonthlyCycle()` in `P2PContext` (SQLite) | **Mocked** |
| 16 | **Deposit (Escrow 1)** | Lender Dashboard | `LenderDashboard.tsx:138` | Opens `showAddMoney` modal | **Partially Working** |
| 17 | **Confirm Deposit Modal Submit** | Lender Dashboard | `LenderDashboard.tsx:36` | Calls `addMoney()` in `P2PContext` (SQLite `/api/escrow/deposit`) | **Mocked** |
| 18 | **Withdraw (Escrow 1)** | Lender Dashboard | `LenderDashboard.tsx:146` | Opens `showWithdraw` modal | **Partially Working** |
| 19 | **Confirm Withdraw Submit** | Lender Dashboard | `LenderDashboard.tsx:48` | Calls `withdrawMoney()` in `P2PContext` (SQLite `/api/escrow/withdraw`) | **Mocked** |
| 20 | **Servicing Ledger Link** | Lender Dashboard | `LenderDashboard.tsx:212` | Tab navigation to `servicing` | **Working** |
| 21 | **Search Listings Input** | Marketplace View | `ManualMarketplaceView.tsx:21` | Filters in-memory listing state by borrower code / purpose | **Working** |
| 22 | **Risk Grade Filter Dropdown** | Marketplace View | `ManualMarketplaceView.tsx:22` | Filters listings by grade (`ALL`, `A+`, `A`, `B`, `C`) | **Working** |
| 23 | **Tenure Filter Dropdown** | Marketplace View | `ManualMarketplaceView.tsx:23` | Filters listings by tenure (`3m`, `6m`, `12m`, `24m`, `36m`) | **Working** |
| 24 | **Active / Funded Status Tabs** | Marketplace View | `ManualMarketplaceView.tsx:24` | Triggers `/api/v1/marketplace/listings?status=...` | **Working** |
| 25 | **Inspect & Commit Button** | Marketplace View | `ManualMarketplaceView.tsx:28` | Opens Investment modal in `DETAILS` step | **Working** |
| 26 | **Borrower Identity Toggle** | Marketplace Modal | `ManualMarketplaceView.tsx:16` | Calls `/api/v1/marketplace/listings/[id]/borrower-identity` | **Working** (RBAC audited) |
| 27 | **Proceed to Affirmative Consent**| Marketplace Modal | `ManualMarketplaceView.tsx:28` | Calls `/api/v1/lender/investments/preview` to generate KFS | **Working** |
| 28 | **Para 34 Affirmative Approval** | Marketplace Modal | `ManualMarketplaceView.tsx:38` | Toggles consent checkbox | **Working** |
| 29 | **Para 46 Risk Declaration** | Marketplace Modal | `ManualMarketplaceView.tsx:37` | Toggles consent checkbox | **Working** |
| 30 | **Para 28 Exposure Cap Check** | Marketplace Modal | `ManualMarketplaceView.tsx:39` | Toggles consent checkbox | **Working** |
| 31 | **Confirm & Commit Allocation** | Marketplace Modal | `ManualMarketplaceView.tsx:216` | Calls `POST /api/v1/lender/investments/commit` | **Working** (Strict PG16) |
| 32 | **Refresh Servicing Ledger** | Lender Servicing | `LenderServicingDashboard.tsx:24` | Fetches `/api/v1/servicing/loans` with lender tenant isolation | **Working** |

### 3. Borrower Portal Elements

| # | Element Label | Portal / Location | File & Line | Backend Action / API Endpoint | Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 33 | **Apply for Loan (Header)** | Borrower Dashboard | `BorrowerDashboard.tsx:98` | Tab navigation to `apply_loan` (`LoanApplicationWizard`) | **Working** |
| 34 | **Support & Grievances** | Borrower Dashboard | `BorrowerDashboard.tsx:89` | Opens `CustomerGrievanceModal` | **Working** |
| 35 | **View Amortization Schedule** | Borrower Dashboard | `BorrowerDashboard.tsx:176` | Tab navigation to `repayments` | **Working** |
| 36 | **Quick Apply Loan Submit** | Borrower Dashboard | `BorrowerDashboard.tsx:60` | Calls `applyLoan()` in `P2PContext` (SQLite mock) | **Mocked** |
| 37 | **Resume Draft Application** | Borrower Dashboard | `BorrowerDashboard.tsx:440` | Calls `onResumeDraft`, opens wizard with `initialApplicationId` | **Working** |
| 38 | **Save Draft (Wizard)** | Loan Wizard | `LoanApplicationWizard.tsx:14` | Calls `POST /api/v1/borrower/applications` (status: `DRAFT`) | **Working** |
| 39 | **Submit Application (Wizard)** | Loan Wizard | `LoanApplicationWizard.tsx:20` | Calls `POST /api/v1/borrower/applications/[id]/submit` | **Working** |
| 40 | **Pay Installment** | Repayment Portal | `BorrowerRepaymentPortal.tsx:1` | Opens `showPayModal` | **Working** |
| 41 | **Confirm Payment (Repay)** | Repayment Portal | `BorrowerRepaymentPortal.tsx:20` | Calls `POST /api/v1/servicing/loans/[id]/repayments` | **Working** |
| 42 | **Payoff Quote** | Repayment Portal | `BorrowerRepaymentPortal.tsx:10` | Calls `POST /api/v1/servicing/loans/[id]/settlement` (quote) | **Working** |
| 43 | **Execute Full Payoff** | Repayment Portal | `BorrowerRepaymentPortal.tsx:25` | Calls `POST /api/v1/servicing/loans/[id]/settlement` (execute) | **Working** |
| 44 | **Promise to Pay (PTP)** | Repayment Portal | `BorrowerRepaymentPortal.tsx:15` | Calls `POST /api/v1/servicing/collections` (`RECORD_PTP`) | **Working** |

### 4. Admin, Operations & Compliance Elements

| # | Element Label | Portal / Location | File & Line | Backend Action / API Endpoint | Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 45 | **Refresh Operations Stats** | Ops Master Landing | `InstitutionalOperationsLanding.tsx:1` | Fetches `/api/v1/admin/operations/stats` | **Working** |
| 46 | **Servicing Tab Switch** | Ops Master Landing | `InstitutionalOperationsLanding.tsx:5` | Toggles view to servicing console | **Working** |
| 47 | **Collections Tab Switch** | Ops Master Landing | `InstitutionalOperationsLanding.tsx:7` | Toggles view to collections cockpit | **Working** |
| 48 | **Financial Ops Tab Switch** | Ops Master Landing | `InstitutionalOperationsLanding.tsx:9` | Toggles view to financial ledger ops | **Working** |
| 49 | **Run 5-Way Reconciliation** | Integration Console | `IntegrationAdminConsole.tsx:10` | Calls `POST /api/v1/servicing/reconciliation` | **Working** |
| 50 | **Compare Trial Balance** | Integration Console | `IntegrationAdminConsole.tsx:15` | Compares subledger against Apache Fineract GL accounts | **Working** |
| 51 | **Trigger Cloud DR Backup** | Integration Console | `IntegrationAdminConsole.tsx:20` | Triggers PostgreSQL encrypted S3 backup | **Working** |
| 52 | **Maker Underwriting Submit** | Operations Console | `OperationsConsole.tsx:40` | Calls `/api/v1/admin/tasks` to create approval task | **Working** |
| 53 | **Checker Task Approve** | Operations Console | `OperationsConsole.tsx:60` | Calls `POST /api/v1/admin/tasks/[id]` (`action: APPROVE`) | **Working** |
| 54 | **Checker Task Reject** | Operations Console | `OperationsConsole.tsx:70` | Calls `POST /api/v1/admin/tasks/[id]` (`action: REJECT`) | **Working** |
| 55 | **Compliance Case Decision** | Compliance Cockpit | `ComplianceAmlWorkspace.tsx:30` | Calls `POST /api/v1/admin/compliance/cases/[id]/decision` | **Working** |
| 56 | **File STR/CTR Report** | Compliance Cockpit | `ComplianceAmlWorkspace.tsx:50` | Submits AML regulatory filing report | **Working** |
| 57 | **Resolve Grievance** | Grievance Modal | `CustomerGrievanceModal.tsx:45` | Submits GRO resolution under RBI Para 51–53 | **Working** |

### 5. Onboarding Wizard Elements

| # | Element Label | Portal / Location | File & Line | Backend Action / API Endpoint | Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 58 | **Next Step (Borrower)** | Borrower Wizard | `BorrowerOnboardingWizard.tsx:80` | Advances wizard step (1 to 5) | **Working** |
| 59 | **Back Step (Borrower)** | Borrower Wizard | `BorrowerOnboardingWizard.tsx:85` | Recedes wizard step | **Working** |
| 60 | **Submit Borrower Onboard** | Borrower Wizard | `BorrowerOnboardingWizard.tsx:90` | Calls `POST /api/v1/onboarding/borrower` | **Partially Working** (Hardcoded ID) |
| 61 | **Submit Lender Onboard** | Lender Wizard | `LenderOnboardingWizard.tsx:54` | Calls `POST /api/v1/onboarding/lender` | **Partially Working** (Hardcoded ID) |
| 62 | **Save & Update KYC** | KYC Modal | `KycModal.tsx:25` | Calls `updateKycData()` in `P2PContext` (client state only) | **Mocked** |

---

## SECTION J: SECURITY AND FINANCIAL WORKFLOW FINDINGS

### 1. Critical Severity Findings

#### `SEC-01`: Client-Supplied Participant ID in Borrower Onboarding
- **Location:** `src/app/api/v1/onboarding/borrower/route.ts:10`
- **Vulnerability:** `const participantId = Number(body.participantId) || Number(auth.userId) || 1;`
- **Impact:** An attacker can submit an arbitrary `participantId` in the JSON request body. The server prioritizes the request body over the verified session token (`auth.userId`), allowing account takeover or creating borrower records under unauthorized identities.
- **Evidence:** Verified by source inspection. Client POST request in `BorrowerOnboardingWizard.tsx:102` explicitly sends `{ participantId: 101 }`.

#### `SEC-02`: Client-Supplied Participant ID in Lender Onboarding
- **Location:** `src/app/api/v1/onboarding/lender/route.ts:10`
- **Vulnerability:** `const participantId = Number(body.participantId) || Number(auth.userId) || 1;`
- **Impact:** Identical IDOR vulnerability in lender onboarding. Allows submitting exposure declarations and CA Net Worth certifications for any participant ID.
- **Evidence:** Verified in `LenderOnboardingWizard.tsx:74` sending `{ participantId: 201 }`.

#### `SEC-03`: Client-Supplied Participant ID in Consent Management
- **Location:** `src/app/api/v1/onboarding/consents/route.ts:24`
- **Vulnerability:** `const participantId = Number(body.participantId) || Number(auth.userId) || 1;`
- **Impact:** Allows granting or withdrawing DPDP consents (e.g., credit bureau inquiries or borrower identity disclosure) on behalf of any user in the database without authorization checks.

#### `SEC-04`: Unrestricted Settlement Waiver Exploitation
- **Location:** `src/app/api/v1/servicing/loans/[id]/settlement/route.ts:22,38`
- **Vulnerability:** When `action === 'GENERATE_QUOTE'`, the endpoint accepts `waiverPaise` from the request body without checking if the caller is an authorized Operations Maker. Subsequently, when `action === 'EXECUTE_SETTLEMENT'`, `RBACGuard.assertFinancialMutationAllowed(auth)` permits the `BORROWER` role.
- **Impact:** A borrower can generate a payoff quote with an arbitrary waiver (e.g., waiving ₹50,000 in interest/principal) and immediately execute the final settlement, wiping out loan balances without management approval.

### 2. High Severity Findings

#### `SEC-05`: Missing Loan Ownership Check on Repayments
- **Location:** `src/app/api/v1/servicing/loans/[id]/repayments/route.ts:17`
- **Vulnerability:** `assertFinancialMutationAllowed(auth)` only verifies that the caller is not `COLLECTIONS` or `LENDER`. If a logged-in `BORROWER` calls the endpoint, the code does not verify that `loan.borrower_id === auth.userId`.
- **Impact:** Cross-tenant loan mutation and transaction confusion.

#### `SEC-06`: Sandbox Persona Switch Allows Session Creation in Dev
- **Location:** `src/app/api/role/switch/route.ts:39`
- **Vulnerability:** The route issues signed `ldc_session` cookies for hardcoded IDs (`userId = '101'` for Borrower, `'201'` for Lender, `'1'` for Admin) without requiring passwords or MFA.
- **Impact:** While guarded by `isDevPersonaSwitchAllowed()` (which checks `NODE_ENV === 'development'`), if environment variables are misconfigured in staging (`NODE_ENV=development`), anyone can escalate to `ADMIN`.

#### `SEC-07`: Missing Customer-Facing Email OTP Endpoints
- **Location:** `src/app/api/v1/auth/`
- **Vulnerability:** No `/api/v1/auth/otp/send` or `/api/v1/auth/otp/verify` endpoints exist. Users are forced to register with passwords and configure TOTP apps, violating Bankscart Step 2/3 requirements.

### 3. Medium Severity Findings

#### `SEC-08`: Cross-Subdomain CSRF Protection Rejection
- **Location:** `src/middleware.ts:169`
- **Vulnerability:** `if (new URL(origin).host !== host)` rejects requests where `origin.host` differs from the request `host`.
- **Impact:** When marketing pages on `www.bankscart.com` submit to `app.bankscart.com/api/*`, the request is rejected with `CSRF_ORIGIN_MISMATCH`.

#### `SEC-09`: Client-Controlled Audit Actor in Servicing
- **Location:** `src/app/api/v1/servicing/loans/[id]/repayments/route.ts:25`
- **Vulnerability:** `const assignedActor = actorId || auth.userId || 'OPS_SERVICING_PORTAL';` allows passing arbitrary actor strings into audit logs.

#### `SEC-10`: Unverified CA UDIN Format
- **Location:** `src/lib/onboarding/lender.ts`
- **Vulnerability:** Accepts any 18-character string for CA UDIN without cryptographic verification or ICAI checksum validation.

### 4. Low Severity Findings

#### `SEC-11`: Sensitive Value Redaction Regex Targets `ldc_session`
- **Location:** `src/lib/security/env-validator.ts:172`
- **Vulnerability:** Redaction logic specifically matches `ldc_session=`. When renamed to `bankscart_session`, tokens could leak into debug logs if the pattern is not updated.

#### `SEC-12`: Hardcoded TOTP Issuer String
- **Location:** `src/lib/auth/totp.ts:53`
- **Vulnerability:** `issuer = 'LenDenClub-Staging'` causes authenticator apps to display the old brand name.

---

## SECTION K: UI/UX QUALITY FINDINGS

### 1. Visual Hierarchy and Cognitive Load
- **Overcrowded Global Header:** The header contains 10 interactive elements in a single 64px row (Mobile toggle, Logo, 4 Persona buttons, Float pill, Notification bell, KYC shield, Support icon, Statement button, Theme toggle, Lock button). This exceeds standard cognitive load guidelines and confuses retail users.
- **Simulator Actions in Production UI:** Buttons like *"Simulate Monthly Cycle"* and badges like *"SANDBOX SIMULATION"* appear prominently on the investor dashboard, undermining the platform's credibility as a serious financial product.
- **Inconsistent Theme Behavior:** Light theme is the intended default, but certain dark background styles (`dark:bg-[#0F172A]`, `dark:bg-[#111827]`, `bg-slate-900`) create jarring contrast during page transitions.

### 2. Form & Wizard Usability
- **Misleading Pre-filled Inputs:** Onboarding wizards auto-populate inputs with mock names, PANs, and bank numbers. Users frequently think they are modifying an existing profile rather than completing their own onboarding.
- **Lack of Upfront Document Guidance:** Neither the lender nor borrower wizard informs users about required documents (Aadhaar, Bank Statement, ITR, CA Net Worth Certificate) before they start filling in fields.
- **Disconnected KYC Flow:** Users fill out bank details in the wizard, but must separately open a `KycModal` dialog to review verification status.

### 3. Responsive & Mobile Limitations
- **Horizontal Table Scrolling:** In `ManualMarketplaceView`, `LenderServicingDashboard`, and `OperationsServicingConsole`, tables have fixed column widths that cause awkward double-scrollbars on mobile viewports (<640px).
- **Mobile Header Dropdown Clashing:** On mobile, the persona switcher becomes a `<select>` element that collides with the theme toggle and notification bell on viewports below 375px.

---

## SECTION L: RECOMMENDED BANKSCART ARCHITECTURE

```
                                  +-----------------------------+
                                  |     Internet / Customers    |
                                  +--------------+--------------+
                                                 |
                         +-----------------------+-----------------------+
                         |                                               |
             [www.bankscart.com]                               [app.bankscart.com]
        Public Marketing & Discovery                      Authenticated Customer App
      +------------------------------+                +------------------------------+
      | • Platform Overview          |                | • Clean Role Selection View  |
      | • Model A Architecture       |  "Start" Link  |   [I WANT TO LEND]           |
      | • Statutory Exposure Limits  +--------------->|   [I WANT TO BORROW]         |
      | • Transparent Fee Schedule   |                | • 10-Step Onboarding Engine  |
      | • Regulatory Standing (RBI)  |                | • Retail Lender Portal       |
      | • Educational Knowledge Base |                | • Retail Borrower Portal     |
      +------------------------------+                | • Operations & AML Cockpits  |
                                                      +--------------+---------------+
                                                                     |
                                                      +--------------v---------------+
                                                      |     Next.js API Gateway      |
                                                      |  (Strict RBAC, CSRF, Redis)  |
                                                      +--------------+---------------+
                                                                     |
                         +-----------------------+-------------------+-----------------------+
                         |                       |                                           |
               +---------v---------+   +---------v---------+                       +---------v---------+
               |   PostgreSQL 16   |   |   Redis Cache     |                       |  Apache Fineract  |
               | Authoritative DB  |   | Session / OTP /   |                       | Institutional CBS |
               | Double-Entry      |   | Revocation Store  |                       | Double-Entry Core |
               +-------------------+   +-------------------+                       +-------------------+
```

### 1. Unified Domain Architecture
- **Marketing Site (`www.bankscart.com`):** Serves lightweight, SEO-optimized public pages explaining Model A peer-to-peer lending, statutory prudential limits, transparent pricing, and FAQs. Contains prominent call-to-action buttons linking directly to `https://app.bankscart.com/entry`.
- **Application Portal (`app.bankscart.com`):** Houses the full client web application:
  - First-time / Unauthenticated entry: Loads `/entry` (Role Selection).
  - Authenticated sessions: Loads `/lender/*`, `/borrower/*`, or `/ops/*` based on verified session role.
  - Common configuration: Reads centralized `BRAND_CONFIG` and environment variables.

### 2. Standalone Role Selection View (`/entry`)
A dedicated, distraction-free screen presenting:
- Header: Minimal Bankscart logo mark with SSL encryption badge.
- Headline: *"How would you like to use Bankscart?"*
- Subtitle: *"RBI-Regulated Model A Peer-to-Peer Lending Platform"*
- **Option 1: I WANT TO LEND**
  - Icon: Trending Up / Shield
  - Description: Direct, transparent lending to verified prime borrowers. Manual loan selection. Max ₹50,000 per borrower.
  - Action: Sets `intended_role = 'LENDER'`, navigates to Step 2 (Email Entry).
- **Option 2: I WANT TO BORROW**
  - Icon: Credit Card / User Check
  - Description: Unsecured personal credit up to ₹10 Lakhs directly funded by verified lenders. Fast digital disbursal.
  - Action: Sets `intended_role = 'BORROWER'`, navigates to Step 2 (Email Entry).
- Footer: *"Already have an account? Sign In"* / *"Institutional & Operations Portal"*.

### 3. Unified 10-Step Onboarding Architecture
A single, shared stepper engine (`src/components/onboarding/BankscartOnboardingEngine.tsx`) managing:
1. `Step 1: Role Selection` (Lender vs Borrower)
2. `Step 2: Email Address` (Validates format and checks existing accounts)
3. `Step 3: Email OTP Verification` (6-digit OTP dispatched via `OTP_EMAIL`, 10m expiry, Redis rate-limited)
4. `Step 4: PAN Verification` (Inquires simulated/real NSDL database, validates name, checks cross-platform exposure)
5. `Step 5: Personal & Employment Details` (Auto-populates name from PAN; collects DOB, address, income)
6. `Step 6: KYC Document Upload` (Encrypted AES-256 vault storage for Aadhaar XML, statements, CA certificate)
7. `Step 7: Bank Account Verification` (Account + IFSC; executes IMPS penny-drop; **STRICTLY ZERO PINs/PASSWORDS**)
8. `Step 8: Statutory Declarations & DPDP Consents` (Explicit Model A risk warnings, cap acknowledgments)
9. `Step 9: Verification Lifecycle Progress` (Full-page progress screen with live status polling)
10. `Step 10: Intelligent Portal Routing` (Redirects approved lenders to Marketplace, approved borrowers to Dashboard)

---

## SECTION M: IMPLEMENTATION ROADMAP (PHASES 15–21)

To ensure zero downtime, maintain ledger integrity, and avoid breaking existing functionality, execution must follow a staged, verified sequence:

```
+---------------------------------------------------------------------------------------+
|  Phase 14 (Current): Complete Portal, Onboarding & Brand Audit (PLANNING ONLY)        |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 15: Brand Architecture, Design Tokens & Customer Entry Experience              |
|  - Implement src/config/brand.config.ts                                               |
|  - Create standalone Role Selection screen (/entry)                                  |
|  - Centralize theme tokens, replace LDC logos, headers, footers                      |
|  - Parameterize legal entity & grievance details                                      |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 16: Authentication & 10-Step Customer Onboarding Engine                        |
|  - Implement /api/v1/auth/otp/{send,verify} endpoints                                 |
|  - Build unified BankscartOnboardingEngine (Steps 1–10)                              |
|  - Secure participantId derivation strictly from session                              |
|  - Integrate DocumentVault directly into Step 6                                       |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 17: Borrower Portal Modernization & Servicing Alignment                        |
|  - Consolidate dual loan application paths into LoanApplicationWizard                 |
|  - Remove mock quick-apply SQLite forms                                               |
|  - Fix settlement waiver security vulnerability (SEC-04)                              |
|  - Enforce borrower loan ownership in repayments API (SEC-05)                         |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 18: Lender Portal Modernization & Model A Marketplace Alignment                |
|  - Remove simulation buttons from investor dashboard                                  |
|  - Connect wallet balances directly to PostgreSQL Escrow 1 ledger                     |
|  - Clean up dead FmppView.tsx and legacy pooling references                           |
|  - Add PDF CA Net Worth certificate upload                                            |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 19: Admin, Operations & Compliance Portal Hardening                            |
|  - Require authentic login for ADMIN (disable client persona escalation in staging)   |
|  - Enforce distinct Maker-Checker session IDs in underwriting tasks                   |
|  - Centralize CSRF token extraction to support bankscart_csrf                         |
|  - Parameterize Grievance Redressal participant bindings                              |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 20: Unified Design System, Accessibility & Mobile Refinement                   |
|  - Establish Bankscart Design Tokens (Deep Navy, Vibrant Blue, Emerald)               |
|  - Eliminate cognitive clutter in global header                                       |
|  - Implement mobile card view collapse for marketplace and servicing tables           |
|  - Pass WCAG 2.1 AA accessibility audit                                               |
+-------------------------------------------+-------------------------------------------+
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Phase 21: Full End-to-End Regression Audit, Conformance & Staging Deployment         |
|  - Verify 100% test pass across unit, integration, and E2E suites                     |
|  - Validate 5-way escrow reconciliation and Apache Fineract trial balance             |
|  - Verify production domain routing for www.bankscart.com and app.bankscart.com       |
|  - Final human review and deployment sign-off                                         |
+---------------------------------------------------------------------------------------+
```

---

## SECTION N: RISK ASSESSMENT & NON-NEGOTIABLE INVARIANTS

During the execution of Phases 15 through 21, the following **system invariants must never be breached**:

1. **Model A Manual Marketplace Compliance:**
   - Under no circumstances may automated investment sweeps, algorithmic pooling, or auto-reinvestment be reintroduced.
   - Every loan commitment requires affirmative manual approval by the lender prior to disbursement (RBI Paragraph 34).
   - No assurance of principal return or guaranteed yield may ever be rendered in customer copy.
2. **Double-Entry Financial Subledger Invariants:**
   - Invariant: `SUM(debits) - SUM(credits) === 0` across all journal entries.
   - All financial mutations must execute within PostgreSQL transactions with appropriate isolation levels (`SERIALIZABLE` on commitment and repayment allocation).
   - Core financial execution gates (`FINANCIAL_EXECUTION_GATE_LOCKED = true`) must remain engaged in staging to block external bank movements.
3. **Dual Escrow Account Segregation:**
   - Escrow 1 receives lender deposits and disburses directly to borrower bank accounts.
   - Escrow 2 receives borrower repayments and remits proceeds directly to lender accounts.
   - Platform operational funds must never touch or mingle with Escrow 1 or Escrow 2.
4. **Bank Verification Security Guarantee:**
   - The onboarding system must **NEVER** request, collect, store, or log bank account login passwords, transaction passwords, ATM PINs, UPI PINs, or card security codes.
   - Verification must rely strictly on NPCI penny-drop (IMPS), reverse penny-drop (UPI 1-paisa verification), or licensed Account Aggregator frameworks.
5. **Session Identity Derivation (No Client Spoofing):**
   - API endpoints must derive the active participant ID strictly from the authenticated, cryptographically signed session token (`auth.userId`).
   - Any request body containing an override `participantId` or `actorId` that does not match the session must be rejected with HTTP 403 Forbidden.

---

## SECTION O: COMPREHENSIVE TESTING PLAN

Every phase of portal correction must be validated against a comprehensive test harness:

### 1. Test Suite Categories

| Category | Target Coverage | Tooling & Execution Command |
| :--- | :--- | :--- |
| **Unit Tests** | Brand configuration, PAN formatting, EMI calculations, KYC validation schemas, CSRF helpers | `npm run test:local -- src/lib/` |
| **Authentication Tests** | Email OTP generation, expiry, rate limiting, session cookie issuance, CSRF double-submit | `npm run test:local -- tests/auth/` |
| **Authorization Tests** | Strict RBAC isolation, tenant scoping, rejection of client-supplied `participantId` | `npm run test:local -- tests/rbac/` |
| **Onboarding E2E Tests** | Complete Step 1 through Step 10 journey for both Lender and Borrower personas | `npm run test:focused -- tests/onboarding/` |
| **Financial Workflow Tests** | Manual marketplace commitment, affirmative consent records, repayment allocation | `npm run test:local -- tests/marketplace/` |
| **Model A Conformance Tests** | Cap enforcement (₹50k single-borrower, ₹10L aggregate borrower, ₹50L lender) | `npm run test:local -- tests/compliance/` |
| **Mobile & Responsive Tests** | Viewport rendering at 360px, 375px, 768px, 1024px, 1440px | Playwright headless browser tests |
| **Full Regression Suite** | Complete gate check before deployment | `npm run check:pr` |

### 2. Specific Verification Gates for Phase 15 & 16 Sign-off
- Verify that `www.bankscart.com` copy contains zero occurrences of `LenDenClub`.
- Verify that `app.bankscart.com/entry` presents the two distinct cards without loading sandbox state.
- Verify that submitting `/api/v1/onboarding/borrower` with a mismatched `participantId` returns HTTP 403.
- Verify that Email OTP requests are rate-limited to 5 attempts per 10 minutes per IP/email.
- Verify that 5-way escrow reconciliation continues reporting 100% ledger balance.

---

## CONCLUSION & HUMAN REVIEW NOTICE

This audit report represents the exhaustive, verified architectural baseline for the Bankscart portal redesign and onboarding transformation.

In compliance with the Phase 14 directive:
- **Zero code has been modified.**
- **Zero database migrations have been executed.**
- **No production services or authentication mechanisms were disturbed.**

This document is submitted for human review and approval. Implementation will commence in **Phase 15 (Brand Architecture & Customer Entry Experience)** upon explicit instruction.
