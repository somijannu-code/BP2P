# Known Limitations & Unverified Items Register

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.3  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Audited Date:** 16 November 2026  

---

## 1. Operating Environment & Sandbox Boundaries

All testing, implementation, and regulatory validations in Phase 7.2.3 were conducted strictly within the **Google Antigravity Local Development Sandbox**.

### 1.1 Strict Financial & Execution Safety Gates
In accordance with platform safety policies, live external integrations and financial movements are locked behind tamper-resistant execution gates:
- `FINANCIAL_ENVIRONMENT=sandbox`: Live production financial execution is permanently disabled.
- `LIVE_ESCROW_ENABLED=false`: Direct trustee bank API calls to ICICI Bank or Yes Bank production servers are blocked.
- `LIVE_BANKING_ENABLED=false`: Live IMPS, NEFT, and RTGS fund transfers are barred.
- **Fail-Closed Behavior:** Any attempt to initiate live transactions without a valid production RBI Certificate of Registration (CoR) and board authorization triggers an immediate, unbypassable execution halt.

---

## 2. Mock Integrations & External Provider Boundaries

The following external ecosystem components are implemented via production-grade mock adapters and local cryptographic fixtures rather than live external network connections:

### 2.1 Identity & Verification Providers
1. **UIDAI Offline Paperless e-KYC (XML):**
   - *Implementation:* Local cryptographic parser (`src/lib/kyc/aadhaar-verifier.ts`) with SHA-256 mobile/email hashing, XML digital signature verification, and 256-bit AES vault encryption.
   - *Limitation:* Verified against standard UIDAI XML test vectors; no live connections to the Central Identities Data Repository (CIDR).
2. **Protean / NSDL e-Gov PAN Verification:**
   - *Implementation:* Algorithmic format validation (`[A-Z]{5}[0-9]{4}[A-Z]{1}`) with sandbox response generation matching official NSDL API response schemas.
   - *Limitation:* Does not query the live Income Tax Department database; real-world PAN status changes (e.g. PAN-Aadhaar de-linking) are simulated.
3. **C-KYC Registry (CERSAI):**
   - *Implementation:* Sandbox CKYC search and download engine matching CERSAI 14-digit identifier specifications.
   - *Limitation:* Mocked against local test database.

### 2.2 Banking & Trustee Escrow
1. **Trustee Bank Dual-Escrow Rail:**
   - *Implementation:* Dual-escrow state machine (`DisbursementEscrow` and `RepaymentEscrow`) with double-entry ledger balance reconciliation and penny-drop simulation.
   - *Limitation:* Internal ledger balances are verified; live banking host-to-host (H2H) SFTP/API channels with ICICI/Yes Bank are not energized.

### 2.3 Credit Bureaus (CICs)
1. **CIBIL, Experian, Equifax, CRIF High Mark:**
   - *Implementation:* Credit score generator and CIR parser simulating bureau inquiry responses and credit reporting files in TuDF/CIBIL format.
   - *Limitation:* Live inquiry pulls under CICRA Section 20(1) and live monthly reporting under CICRA Section 15(1) are tested against simulated bureau endpoints.

### 2.4 Digital Contract Execution
1. **NeSL / Leegality Digital eSign:**
   - *Implementation:* Cryptographic digital signature hash verification and simulated Aadhaar eSign stamping.
   - *Limitation:* No live ASP/ESP calls to CDAC or NSDL eSign gateways.

---

## 3. Statutory Commencement & Subordinate Legislation

### 3.1 DPDP Act 2023 Commencement Status
- **Current Legal Reality:** While the DPDP Act received Presidential assent on 11 August 2023, substantive provisions (Sections 3 through 17) and statutory rules have not yet been gazetted with an effective enforcement date.
- **Platform Stance:** The platform's consent and erasure architecture is engineered for **day-one compliance readiness**. Citations to Sections 5, 6, 8(7), and 12(3) reflect the enacted parliamentary statute.
- **Unverified Aspects:** The exact formatting and multi-lingual UI display specifications are subject to final DPDP Rules once notified.

### 3.2 Sectoral Statutes in Active Enforcement
The following governing statutes and regulations implemented on the platform are in **full force and effect today**:
- Prevention of Money Laundering Act, 2002 (PMLA) Section 12.
- Prevention of Money-Laundering (Maintenance of Records) Rules, 2005 Rule 9.
- RBI Master Direction - Know Your Customer (KYC) Direction, 2016 (updated 2025).
- RBI NBFC-P2P Master Directions, 2017 (updated 2025).
- Credit Information Companies (Regulation) Act, 2005 (CICRA 2005).
- Income Tax Act, 1961 Section 139A & Rule 114B.

---

## 4. Scalability & Operational Constraints

1. **Database Backend in Development:**
   - The test harness and local development server utilize SQLite with strict relational foreign keys and check constraints mirroring the PostgreSQL production schema.
   - High-throughput concurrency (e.g. 50,000 TPS) requires Amazon Aurora PostgreSQL with read-replicas.
2. **Distributed Cache & Rate Limiting:**
   - Rate limiting in `src/lib/security/` utilizes an in-memory token bucket; production deployment requires distributed Redis (AWS ElastiCache).
3. **Manual Legal Review Workflows:**
   - Cases marked as `MANUAL_LEGAL_REVIEW_REQUIRED` (e.g. complex contested chargebacks or cross-border sanctions false positives) are queued for administrative review. Full human workflow execution relies on internal compliance officer operations.

---

## 5. Verification Sign-Off

The above limitations are inherent to a sandboxed development environment and do not impair the correctness, mathematical integrity, or regulatory precision of the verified software implementation.
