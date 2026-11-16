# Known Limitations & Unverified Items Register

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Operating Environment:** Google Antigravity Local Development Sandbox  
**Date:** 16 November 2026  

---

## 1. Operating Environment & Strict Sandbox Safety Boundary

All engineering, database migrations, and automated test runs in Phase 7.2.4 were executed strictly within the **Google Antigravity Local Development Sandbox**.

### 1.1 Non-Bypassable Execution Gates
The platform enforces hard, code-level execution gates that permanently block real-world financial execution and external live data transfers:
- `FINANCIAL_ENVIRONMENT = 'sandbox'`: Production financial routing is permanently disabled.
- `LIVE_ESCROW_ENABLED = 'false'`: Live banking host-to-host (H2H) APIs to ICICI Bank or Yes Bank trustee accounts are blocked.
- `LIVE_BANKING_ENABLED = 'false'`: Live IMPS, NEFT, and RTGS disbursements and collections are barred.
- `RBI_COR_STATUS = 'PENDING_APPLICATION'`: Under Section 45-IA of the RBI Act, conducting live P2P business without an active Certificate of Registration is strictly blocked by `RegulatoryExecutionGate`.
- **Fail-Closed Invariant:** Any attempt to invoke live endpoints without a verified, database-backed RBI CoR and dual-control maker-checker sign-off triggers an immediate, unbypassable `RegulatorySecurityException`.

---

## 2. Mock Integrations & External Provider Boundaries

The external ecosystem components interfacing with the platform operate via production-grade mock adapters and local cryptographic fixtures rather than live external network connections:

### 2.1 Identity & Verification Providers
1. **UIDAI Offline Paperless e-KYC (XML):**
   - *Implementation:* Local parser in `src/lib/kyc/aadhaar-verifier.ts` verifying SHA-256 mobile/email hashes and storing encrypted XML in `aadhaar_vault` with 256-bit AES encryption.
   - *Limitation:* Validated against synthetic test vectors; no live network connection to UIDAI Central Identities Data Repository (CIDR).
2. **Protean e-Gov Technologies (NSDL PAN Verification):**
   - *Implementation:* Regex validation and sandbox response generator in `src/lib/kyc/adapters/pan-adapter.ts`.
   - *Limitation:* Does not query the live Income Tax issuing database. Real-time PAN status changes (e.g. PAN-Aadhaar de-linking or non-operative status) are simulated.
3. **C-KYC Registry (CERSAI):**
   - *Implementation:* Sandbox CKYC search and download engine matching official 14-digit CKYC schemas.
   - *Limitation:* Tested against local database fixtures.

### 2.2 Credit Information Companies (CICs)
1. **CIBIL, Experian, Equifax, CRIF High Mark:**
   - *Implementation:* Credit score generator and CIR parser simulating bureau inquiry responses under Paragraph 23(3) and monthly reporting under Paragraph 39.
   - *Limitation:* Live inquiry pulls under Paragraph 23(3) and monthly reporting under Paragraph 39 are evaluated against mock endpoints; no live files are transmitted to CIC production servers.

### 2.3 Banking & Trustee Escrow Rails
1. **ICICI Trustee Services / Dual-Escrow Banking Rails:**
   - *Implementation:* Double-entry subledger (`DisbursementEscrow` and `RepaymentEscrow`) with zero floating-point arithmetic (integer paise) and 3-way daily reconciliation.
   - *Limitation:* Internal ledger balances are reconciled and verified; live banking H2H SFTP/API channels with ICICI/Yes Bank are not energized.

### 2.4 Digital Contract Execution
1. **NeSL / Leegality Digital eSign:**
   - *Implementation:* Cryptographic digital signature hash verification and simulated Aadhaar eSign stamping.
   - *Limitation:* No live ASP/ESP calls to CDAC or NSDL eSign gateways.

---

## 3. Statutory Commencement & Subordinate Legislation Timing

### 3.1 DPDP Act, 2023 Commencement Status
- **Current Legal Reality:**
  - Clause (a) Preliminary provisions: Commenced 13 November 2025 (`IN_FORCE`).
  - Clause (b) Section 6(9) Consent Manager Registration & Section 27(1)(d): Commenced 13 November 2026 (`IN_FORCE`).
  - Clause (c) Sections 3–5, 6(1)–(8) [including Section 6(4)–(6) Consent Withdrawal], 7–17: Scheduled for commencement on **13 May 2027** (`FUTURE_COMMENCEMENT`).
- **Platform Stance:** The platform's consent and erasure engine proactively implements Section 6(4) withdrawal and Section 8(7)/12(3) erasure as internal privacy controls in anticipation of statutory commencement.

### 3.2 Statutes in Full Active Enforcement
The following governing statutes and regulations implemented in the platform are in **full legal effect today**:
- RBI Master Direction – NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`), dated 28 November 2025.
- RBI Master Direction – KYC Directions, 2025 (`RBI/DOR/2025-26/361`).
- RBI Master Direction – Credit Information Reporting Directions, 2025.
- Income-tax Act, 2025 Section 262 (commenced 1 April 2026).
- Credit Information Companies (Regulation) Act, 2005 (CICRA 2005).
- Prevention of Money Laundering Act, 2002 (PMLA 2002) & PML Rules 2005.

---

## 4. Preserved Core Architectural Invariants

The following permanent invariants remain strictly enforced across the codebase:
- **Integer Paise:** Zero floating-point arithmetic for monetary calculations.
- **Double-Entry Ledger:** Immutable journal entries with offsetting credits and debits.
- **Strict Idempotency:** Header `Idempotency-Key` enforced on all mutating financial endpoints.
- **Transactional Outbox:** Guaranteed at-least-once downstream message propagation.
- **Model A Manual Marketplace:** 100% individual loan slice review; zero automated pooling or syndication.
- **Hard RBI CoR Gate:** Live commercial operations permanently locked pending verified regulatory registration.

---

## 5. Verification Sign-Off

The above limitations are inherent to a sandboxed development environment and do not impair the correctness, mathematical integrity, or regulatory precision of the verified software implementation.
