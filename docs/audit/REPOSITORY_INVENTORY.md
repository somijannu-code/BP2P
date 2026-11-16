# Repository Inventory & Dependency Audit
## Indian P2P Lending Platform — Phase 1 Technical Audit

---

### 1. Repository Inventory Summary

| Repository / Directory | Path | Git Status & Branch | Current Commit SHA | Build Tool / Package Manager | Primary Languages & Frameworks | License | Purpose / Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`lendenclub-p2p-platform`** | `/Users/apple/Downloads/lendenclub-p2p-platform` | Clean (`main`) | `0457f0a` (Initial baseline) | `npm` (Node.js 22.x) | TypeScript 5.6, Next.js 14.2, React 18, Tailwind 3.4 | Proprietary / Internal | Primary Retail Consumer Web Application (BFF & UI) |
| **`apache-fineract-backend`** | `/Users/apple/Downloads/apache-fineract-backend` | Clean (`develop`) | `4ffa6cd` | Gradle 8.x / Java 21 | Java 21, Spring Boot 3.x, Liquibase, QueryDSL | Apache 2.0 | Authoritative Core Banking, Amortization & Ledger Engine |
| **`apache-fineract-webapp`** | `/Users/apple/Downloads/apache-fineract-webapp` | Modified (`dev`) | `b76553e` | `npm` (Node.js 22.x) | TypeScript, Angular 20, Angular Material | MPL 2.0 | Internal Back-Office Operations & Staff Console |
| **`REA`** | `/Users/apple/Downloads/REA` | Clean (`main`) | `9e24b36fa` | `npm` | TypeScript, Node.js | Proprietary / Internal | Reverse Engineering Engine & Analysis Toolkit |
| **`LenDenClub_Source`** | `/Users/apple/Downloads/LenDenClub_Source` | Static Decompiled Files | N/A (11,815 decompiled classes) | JADX 1.5.6 / OpenJDK 21 | Kotlin, Java (Decompiled from Android DEX) | Reference Only | Architectural & Service Reference Extracted from LenDenClub.apk |

---

### 2. Deep Dependency Audit: `lendenclub-p2p-platform`

#### Runtime Dependencies (`package.json`)
```json
{
  "better-sqlite3": "^13.2.0",
  "canvas-confetti": "^1.9.4",
  "clsx": "^2.1.1",
  "lucide-react": "^1.73.0",
  "next": "^14.2.15",
  "react": "^18.3.1",
  "react-dom": "^18.3.1",
  "tailwind-merge": "^3.7.0"
}
```
* **`better-sqlite3` (13.2.0):** High-performance synchronous SQLite driver. Fast for local prototyping, but introduces native C++ bindings that require compilation upon deployment and lacks distributed scaling.
* **`next` (14.2.15) & `react` (18.3.1):** Stable, widely supported LTS release of Next.js App Router.
* **`lucide-react` (1.73.0) & `canvas-confetti` (1.9.4):** Lightweight UI assets and interaction libraries.

#### Development & Tooling Dependencies
```json
{
  "@types/better-sqlite3": "^9.6.0",
  "@types/canvas-confetti": "^1.9.0",
  "@types/node": "^20.19.43",
  "@types/react": "^18.3.31",
  "autoprefixer": "^10.4.20",
  "eslint": "^8.57.1",
  "eslint-config-next": "14.2.15",
  "postcss": "^8.4.47",
  "tailwindcss": "^3.4.14",
  "typescript": "^5.6.3"
}
```
* **Linting & Type Safety:** Clean configuration. Zero type errors or lint warnings on `next build`.

---

### 3. Deep Dependency Audit: `apache-fineract-backend`

* **Build System:** Gradle multi-project build encompassing 35 distinct submodules.
* **Java Version:** Target bytecode 21 LTS (`Adoptium Temurin`).
* **Core Frameworks:**
  * Spring Boot 3.x with Spring Data JPA, Spring Security, Spring Batch.
  * Hibernate ORM 6.x with second-level caching.
  * Liquibase for continuous declarative database schema migrations across MySQL and PostgreSQL.
  * Resilience4j for circuit breaking and rate limiting.
  * Micrometer for Prometheus metrics and OpenTelemetry tracing.
* **Security & Licensing:** Apache Software Foundation audited codebase. All bundled libraries comply with Apache License 2.0 restrictions (no GPL dependencies).

---

### 4. Deep Dependency Audit: `apache-fineract-webapp`

* **Framework:** Angular 20.3.x with Angular CLI and Vite/esbuild bundler.
* **UI Components:** Angular Material components, SCSS modules, Ngx-Translate for internationalization.
* **Resource Profile:** Heavy compilation footprint. Dev server requires bounded heap (`node --max-old-space-size=3072`) to prevent macOS Darwin memory manager kills. Production deployment utilizes static Nginx hosting (`dist/` output).

---

### 5. Reference Repository: `LenDenClub_Source`

* **Source Artifact:** Extracted and decompiled from `/Users/apple/Downloads/LenDenClub.apk`.
* **Total Scope:** 11,815 decompiled Java and Kotlin class files.
* **Key Packages Inspected:**
  * `com.lendenclub.investor.*`: UI models, FMPP auto-investment sliders, escrow balance views.
  * `com.lendenclub.borrower.*`: Loan origination flows, KYC document upload, sanction acceptance.
  * `in.juspay.hypersdk.*`: Native payment gateway orchestration and UPI intent handlers.
  * `com.karza.idverification.*`: Aadhaar, PAN, and penny-drop bank verification integrations.
