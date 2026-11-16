# Existing Architecture Audit
## Indian P2P Lending Platform — Phase 1 Technical Audit

---

### 1. Existing System Architecture Topology

The workspace currently contains three primary distinct software entities:

```mermaid
flowchart TD
    subgraph ConsumerP2P["lendenclub-p2p-platform (Port 3000)"]
        NextJS["Next.js 14 App Router (Node.js runtime)"]
        ReactUI["React 18 Client Components (Tailwind CSS)"]
        ReactContext["P2PContext (Single unified client state store)"]
        RouteHandlers["Next.js API Route Handlers (/api/*)"]
        LocalDB["better-sqlite3 Database (lendenclub_p2p.db)"]

        ReactUI <--> ReactContext
        ReactContext <-->|HTTP JSON| RouteHandlers
        RouteHandlers <-->|Direct SQL| LocalDB
    end

    subgraph InstitutionalConsole["apache-fineract-webapp (Port 4200)"]
        AngularApp["Angular 20 Material SPA"]
        ProxyVite["Vite/esbuild Dev Proxy"]
        AngularApp <--> ProxyVite
    end

    subgraph CoreBackend["apache-fineract-backend (Upstream Cluster / Gradle)"]
        SpringCore["Spring Boot Java Modular Engine"]
        FineractREST["Fineract REST APIs (/fineract-provider/api/v1)"]
        CoreAccounting["Double-Entry General Ledger (GL)"]
        CorePortfolio["Loan Products & Amortization Engine"]

        FineractREST --> CoreAccounting
        FineractREST --> CorePortfolio
    end

    ProxyVite -->|HTTP Basic Auth| FineractREST
    RouteHandlers -.->|Partial Client Mapping| FineractREST
```

---

### 2. Component Analysis: `lendenclub-p2p-platform`

#### A. Frontend Architecture
* **Framework:** Next.js 14.2.15 (App Router).
* **Styling:** Tailwind CSS 3.4.14 with dark-mode support (`class` strategy), custom color tokens for LenDenClub brand emerald (`#10b981`), navy slate, and gold accents.
* **Component Layout:**
  * Top navigation (`Navbar.tsx`) with dynamic persona switching (`LENDER` $\leftrightarrow$ `BORROWER`).
  * Security lockscreen overlay (`LockScreen.tsx`) enforcing a 4-digit PIN (`1234`).
  * Lender views: `LenderDashboard.tsx`, `FmppView.tsx` (FMPP investment calculator & micro-slice visualization), `MarketplaceView.tsx` (borrower loan cards with CIBIL chips).
  * Borrower views: `BorrowerDashboard.tsx` (reducing-balance EMI calculator & loan application wizard).
  * Modals: `KycModal.tsx` (regulatory PAN, penny drop, nominee, e-sign), `StatementModal.tsx` (printable account statement).
* **State Management:**
  * Implemented using React Context (`src/context/P2PContext.tsx`).
  * Manages user profile, escrow wallet, active investments, marketplace loans, and notification toasts.
  * Synchronizes via polling or trigger-based calls to `/api/state`.

#### B. Backend / Route Handlers
* Implemented as Next.js Route Handlers (`src/app/api/*/route.ts`):
  * `GET /api/state`: Returns unified state snapshot.
  * `POST /api/role/switch`: Toggles user between LENDER and BORROWER.
  * `POST /api/escrow/deposit`: Credits escrow wallet balance.
  * `POST /api/escrow/withdraw`: Deducts escrow wallet balance.
  * `POST /api/fmpp/invest`: Deducts wallet, creates FMPP investment, increments locked principal.
  * `POST /api/marketplace/fund`: Co-funds a specific borrower loan.
  * `POST /api/borrower/apply`: Creates a new loan listing in FUNDING state.
  * `POST /api/simulate/monthly-cycle`: Executes an EMI repayment simulation across all active loans.
  * `POST /api/kyc/verify`: Updates KYC and nominee fields.
  * `POST /api/pin`: Validates and toggles lock status.
* **Database Driver:** `better-sqlite3` v13.2.0 with write-ahead logging (`PRAGMA journal_mode = WAL`).

---

### 3. Component Analysis: `apache-fineract-backend`

* **Framework:** Java 21 / Spring Boot modular monolith.
* **Architecture:** Enterprise core banking platform designed by the Apache Software Foundation.
* **Key Modules:**
  * `fineract-provider`: Primary Spring Boot web application exposing the `/fineract-provider/api/v1` REST interface.
  * `fineract-core`: Domain models, multi-tenancy abstraction (`TenantId: default`), date handling, currency representations.
  * `fineract-accounting`: Real-time double-entry general ledger, journal vouchers, financial activity mappings.
  * `fineract-loan`: Loan product configuration, repayment schedules, amortization strategies (declining balance, equal installments), delinquency buckets.
  * `fineract-investor`: Investor portfolio tracking and co-lending asset distribution.
  * `fineract-cob`: Close of Business (COB) batch processing engine for accruals and delinquency transitions.
* **Database Target:** MySQL 8 / MariaDB or PostgreSQL via Liquibase database migrations.

---

### 4. Component Analysis: `apache-fineract-webapp`

* **Framework:** Angular 20 SPA utilizing Angular Material.
* **Role:** Internal bank and MFI staff back-office management console.
* **Scope:** Provides Loan Officers, Branch Managers, and System Admins with tools to configure loan products, disburse capital, manage maker-checker approval workflows, and audit GL accounts.
* **Limitation for Retail P2P:** Does not provide an end-consumer retail interface for individual retail lenders or borrowers; hence, `lendenclub-p2p-platform` serves as the retail customer-facing BFF layer.

---

### 5. Architectural Strengths & Critical Deficiencies

| Dimension | Observed Strength | Critical Architectural Defect / Risk |
| :--- | :--- | :--- |
| **User Experience** | Clean, responsive fintech UI with high visual fidelity matching LenDenClub. | State management relies on a monolithic context; lacks optimistic updates and granular query caching (e.g., TanStack Query). |
| **Data Layer** | Fast local prototyping via `better-sqlite3` WAL mode. | **High Risk:** SQLite is file-bound, lacks true multi-process write concurrency, and lacks enterprise disaster recovery required for financial ledgers. |
| **Financial Precision** | Formulas match standard financial amortization equations. | **High Risk:** Calculations utilize native JavaScript floating-point numbers (`REAL` in SQLite / `number` in TS), resulting in potential IEEE-754 rounding inaccuracies. |
| **Authentication** | Lockscreen PIN mechanism provides convenient session protection. | **Critical Risk:** API endpoints lack token authentication (JWT / Session Cookie) and RBAC middleware; any client can invoke `/api/*` endpoints directly without headers. |
| **Fineract Integration** | Fineract tenant and cloud endpoints are verified and functional. | Synchronization between `lendenclub-p2p-platform` and Apache Fineract is currently loose; transactions in the Next.js app do not automatically trigger atomic GL postings in Fineract. |
