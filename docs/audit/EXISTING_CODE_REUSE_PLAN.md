# Existing Code Reuse & Deprecation Plan

**Audit Date:** November 2026  
**Scope:** `lendenclub-p2p-platform`, `apache-fineract-backend`, `apache-fineract-webapp`  
**Classification:** Software Architectural Strategy & Code Reuse Triage

---

## 1. Executive Summary

To deliver an enterprise-grade Indian P2P lending platform without reinventing standard banking primitives or compromising regulatory safety, we must establish a disciplined code reuse strategy. 

We possess three distinct codebases:
1. `lendenclub-p2p-platform`: A responsive Next.js 14 frontend with Indian fintech UX and mock SQLite endpoints.
2. `apache-fineract-backend`: The battle-tested Apache Fineract core banking engine (Java 17, Spring Boot 3, Hibernate).
3. `apache-fineract-webapp`: An enterprise Angular administrative back-office portal.

This document classifies every major module across all three repositories into **KEEP AS-IS**, **REFACTOR & ENHANCE**, or **DEPRECATE & REPLACE**.

---

## 2. Codebase Triage Matrix

```
┌───────────────────────────────────────────────────────────────────────────┐
│                           SYSTEM ARCHITECTURE                             │
│                                                                           │
│  [ Next.js 14 Web / Mobile Frontend ]   [ Angular Back-Office Console ]  │
│      (Borrower & Lender Portals)             (Operations & Auditing)      │
│                   │                                     │                 │
│                   ▼                                     ▼                 │
│  ┌─────────────────────────────────┐   ┌───────────────────────────────┐  │
│  │    P2P Orchestration Gateway    │   │     Apache Fineract 1.10+     │  │
│  │   (Node.js / Express / Fastify) │──▶│      Core Banking Engine      │  │
│  │   - Auth & RBAC (JWT/JOSE)      │   │   - Double-entry ledger       │  │
│  │   - P2P Fractional Matcher      │   │   - Loan product definitions  │  │
│  │   - Trustee Escrow Adapter      │   │   - Amortization schedules    │  │
│  │   - Aadhaar/PAN Verification    │   │   - Delinquency & penalties   │  │
│  └─────────────────────────────────┘   └───────────────────────────────┘  │
│                   │                                     │                 │
│                   ▼                                     ▼                 │
│          [ PostgreSQL 16 ]                     [ PostgreSQL 16 ]          │
│       (P2P Operational State)               (Core Banking Tenant DB)      │
└───────────────────────────────────────────────────────────────────────────┘
```

### 2.1 `lendenclub-p2p-platform` (Next.js Application)

| Module / Component | Category | Rationale & Planned Action |
|:---|:---:|:---|
| **UI Components (`src/components/ui/*`)** | **KEEP AS-IS** | High-quality Radix UI and Tailwind CSS primitives (`button`, `card`, `dialog`, `badge`, `tabs`). Fully reusable across borrower and lender portals. |
| **Lender Dashboard (`src/components/LenderView.tsx`)** | **REFACTOR** | Retain layout and financial metrics visualizers. Connect to authenticated API endpoints and real-time ledger balances. Add risk disclaimers. |
| **Borrower Application (`src/components/BorrowerView.tsx`)** | **REFACTOR** | Retain multi-step wizard. Add Digilocker KYC integration, bank statement upload, and instant Key Fact Statement (KFS) generation. |
| **Marketplace View (`src/components/MarketplaceView.tsx`)** | **REFACTOR** | Enforce single-borrower investment ceiling (max ₹50,000 / lender). Add dynamic credit risk grade indicators. |
| **FMPP View (`src/components/FmppView.tsx`)** | **DEPRECATE / REWRITE** | Deprecate "Fixed Maturity Plan" naming and guaranteed yield promises. Rewrite as "Diversified Auto-Allocation Pool" compliant with August 2024 RBI rules. |
| **SQLite Database Layer (`src/lib/db.ts`)** | **DEPRECATE** | Completely deprecate `better-sqlite3`. Migrate schema to PostgreSQL 16 with integer currency (`paise`) and foreign key constraints. |
| **API Route Handlers (`src/app/api/*`)** | **REPLACE** | Replace unauthenticated route handlers with typed, Zod-validated, JWT-secured endpoints communicating with PostgreSQL and Apache Fineract. |

---

### 2.2 `apache-fineract-backend` (Core Banking Platform)

| Module / Service | Category | Rationale & Planned Action |
|:---|:---:|:---|
| **Portfolio Loan Engine (`fineract-loan`)** | **KEEP & CONFIGURE** | World-class amortization calculations, reducing-balance interest formulas, multi-tranche disbursements, and penalty tracking. Zero modification of core code; configure via Fineract REST APIs. |
| **General Ledger & Accounting (`fineract-accounting`)** | **KEEP & CONFIGURE** | Production double-entry general ledger, chart of accounts, journal entries, and financial reconciliation. |
| **Client Management (`fineract-client`)** | **KEEP & CONFIGURE** | Maintain regulatory borrower and lender profiles, bank account linkages, and address histories. |
| **Direct Payment Gateway Integrations** | **DEPRECATE / BYPASS** | Built-in payment plugins are geared toward global microfinance; bypass in favor of dedicated Indian Trustee Escrow adapters (ICICI/Yes Bank/Razorpay P2P). |
| **Custom P2P Matching Algorithm** | **BUILD EXTENSION** | Fineract natively models 1-to-1 or group loans. Build the 1-to-Many P2P fractional allocation engine in the P2P Orchestration Gateway, using Fineract as the financial ledger of record. |

---

### 2.3 `apache-fineract-webapp` (Angular Back-Office Console)

| Module / View | Category | Rationale & Planned Action |
|:---|:---:|:---|
| **Accounting & General Ledger Screens** | **KEEP AS-IS** | Complete, working UI for finance teams to view journal entries, trial balances, and ledger reconciliation. |
| **Loan Product Configuration** | **KEEP AS-IS** | Allows risk and operations managers to configure interest rates, tenures, late fees, and grace periods without code deployments. |
| **Consumer Borrower/Lender Screens** | **DEPRECATE** | Fineract Webapp is designed for internal bank loan officers, not consumer borrowers. Consumer experiences remain strictly in the Next.js platform. |
| **Dev Server Build Configuration** | **REFACTOR** | Fix Node memory exhaustion (`--max-old-space-size=3072`) and pre-build production assets to avoid runtime crashes. |

---

## 3. Decoupling & Interface Architecture

### 3.1 Strict Separation of Concerns
To avoid architectural rot, we enforce a strict separation of concerns:

1. **The Presentation Tier (Next.js):**
   - Owns UI state, animations, user interactions, responsive design, and client-side form validation.
   - Communicates exclusively via HTTPS JSON REST APIs to the P2P Gateway.
   - Knows nothing about Apache Fineract's internal database or Java entities.

2. **The P2P Orchestration Gateway (Node.js / TypeScript):**
   - Owns business workflows: User Authentication, OTP verification, Aadhaar/PAN KYC, P2P Matching Engine, and Trustee Escrow webhooks.
   - Enforces RBI compliance rules (₹50,000 single borrower cap, ₹50,00,000 lender net worth verification).
   - Translates business events into Core Banking calls.

3. **The Core Banking Tier (Apache Fineract):**
   - Acts as the immutable source of truth for all financial loan accounts, repayment schedules, journal entries, and general ledger balances.
   - Receives commands exclusively from the P2P Orchestration Gateway over internal mTLS REST APIs.

---

## 4. Phase-by-Phase Transition Plan

```
Phase 1 (Audit & Preparation):
  └── Complete inventory, identify technical debt, establish development rules.

Phase 2 (Database & Core Banking Foundation):
  ├── Provision PostgreSQL 16.
  ├── Deploy Apache Fineract backend connected to PostgreSQL.
  ├── Establish Fineract Loan Products for P2P personal and business loans.
  └── Migrate Next.js database schema from SQLite to PostgreSQL.

Phase 3 (KYC, Verification & Compliance Engine):
  ├── Implement Aadhaar eKYC (Digilocker / Masked Aadhaar).
  ├── Implement NSDL PAN verification.
  ├── Build Penny-Drop Bank Account verification.
  └── Implement RBI exposure limits interceptor.

Phase 4 (P2P Matching Engine & Escrow Rails):
  ├── Build Redis-backed fractional micro-slicing engine.
  ├── Implement Trustee Escrow 1 and Escrow 2 state machines.
  └── Connect borrower disbursements and lender inflows.

Phase 5 (Servicing, eSign & Collections):
  ├── Implement eSign (Aadhaar OTP via Digio/Leegality).
  ├── Implement eNACH / UPI AutoPay mandate registration.
  └── Build automated daily EMI clearing and penalty engine.
```
