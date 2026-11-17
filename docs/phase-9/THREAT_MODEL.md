# Institutional Threat Model & Security Architecture (STRIDE)

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Methodology:** STRIDE (Spoofing, Tampering, Repudiation, Information Disclosure, Denial of Service, Elevation of Privilege) + OWASP Top 10 + RBI Cyber Security Framework for NBFCs  
**Date:** 2026-11-17  
**Status:** Pre-Production Security Baseline  
**Environment:** Sandbox Testbed with Production Architecture Specifications  

---

## 1. Executive Summary & Scope

This Threat Model evaluates the attack surface, trust boundaries, threat actors, and defense-in-depth security mitigations for the LenDenClub Institutional P2P Lending Platform. The platform operates under **Model A (Manual Marketplace & Explicit Individual Lender Selection)** governed by the Reserve Bank of India (RBI) NBFC-P2P Master Directions 2025, PMLA 2002, and DPDP Act 2023.

### In-Scope System Assets:
1. **Participant Accounts & Identity:** Borrower & Lender authentication, KYC vaults (masked Aadhaar, PAN, bank account credentials).
2. **Operations & Governance Portals:** Maker-Checker credit origination, compliance AML cockpit, dual-control settlement waivers.
3. **Core Marketplace & Allocations:** Manual marketplace listings (BL-XXXX), investment commitment records, exposure limit counters.
4. **Financial Core & Double-Entry Ledger:** Apache Fineract 1.10 GL integration, subledger exposure ledgers, journal entries, repayment waterfalls.
5. **Trustee Escrow Rails:** Dual-escrow bank accounts (Escrow 1 for disbursements, Escrow 2 for collections) operated under independent bank trusteeship.
6. **Infrastructure & Data Stores:** PostgreSQL 16 relational database, Redis cache/distributed mutex, transactional outbox workers, background jobs.

---

## 2. Threat Actor Taxonomy

| Actor ID | Actor Type | Capability & Motivation | Access Vector |
| :--- | :--- | :--- | :--- |
| **TA-1** | Malicious Borrower | Fraudulent borrowing, multiple loan stacking, identity spoofing, default evasion | Public Web UI, Borrower Portal, Onboarding API |
| **TA-2** | Rogue Lender | Exposure limit bypass, automated scraping, unapproved pool funding, illicit funds injection | Lender Portal, Marketplace APIs, Wallet APIs |
| **TA-3** | Compromised / Insider Operator | Maker-checker bypass, unauthorized loan approval, collateral waiver, KYC spoofing | Administrative Consoles, Internal APIs |
| **TA-4** | External Cyber Adversary | Account takeover (ATO), credential stuffing, BOLA/IDOR exploitation, DDoS, ransomware | Internet-facing endpoints, CDN, Webhooks |
| **TA-5** | Rogue Webhook / Man-in-the-Middle | Forged escrow credit callbacks, replayed eNACH mandates, signature manipulation | Webhook ingress endpoints (`/api/v1/...`) |
| **TA-6** | Malicious / Subverted Third-Party | Corrupted bureau feeds, delayed trustee webhooks, dependency poisoning | External integration adapters, NPM supply chain |

---

## 3. STRIDE Threat Matrix & Security Analysis

### Category 1: Spoofing (Identity & Authentication)

#### T-01: Credential Stuffing & Account Takeover (ATO)
- **Asset:** Borrower & Lender accounts, participant sessions.
- **Threat Actor:** TA-4 (External Adversary).
- **Attack Scenario:** Attacker uses automated botnet with leaked credential dumps against authentication and PIN verification endpoints.
- **Impact:** High — Unauthorized account access, unauthorized loan applications, theft of returns or personal data.
- **Existing Mitigation:** Sandbox PIN lock (`LockScreen`), rate-limiting middleware capability, synthetic participant IDs.
- **Additional Pre-Production Mitigation:** Server-side sliding-window rate limiting on `/api/pin` and auth routes (max 5 attempts per 15 min per IP/User), bcrypt-hashed passwords (cost 12), step-up MFA (SMS/TOTP) for withdrawals and bank detail updates.
- **Severity:** High
- **Test Evidence:** Verified in `tests/phase9-security-and-authorization.test.ts`.
- **Residual Risk:** Low after step-up MFA and strict IP/device velocity throttling.

#### T-02: Webhook Callback Spoofing (Escrow / eNACH / Trustee)
- **Asset:** Dual-escrow transaction processing, repayment collection confirmation.
- **Threat Actor:** TA-4 / TA-5.
- **Attack Scenario:** Attacker sends fake HTTP POST requests to escrow deposit or repayment webhook endpoints claiming successful fund transfer without actual bank transfer.
- **Impact:** Critical — Illegitimate wallet balance injection, false loan disbursement, financial ledger balance distortion.
- **Existing Mitigation:** Webhooks reject unauthenticated payloads; `FinancialExecutionGate` blocks real bank rail execution in sandbox.
- **Additional Pre-Production Mitigation:** Enforce HMAC-SHA256 signature verification over request body using a shared secret; mutual TLS (mTLS) with Trustee Bank; IP whitelisting; nonces to prevent replay; authoritative out-of-band verification query to Trustee API before crediting ledger.
- **Severity:** Critical
- **Test Evidence:** Verified in `tests/phase9-security-and-authorization.test.ts` (unauthenticated and forged signature payloads rejected with HTTP 401/403).
- **Residual Risk:** Low with mTLS + cryptographic HMAC validation.

---

### Category 2: Tampering (Data Integrity & Ledger Invariants)

#### T-03: Unauthorized Direct Mutation of Financial Journal Entries
- **Asset:** Financial General Ledger (`journal_entries`, `journal_lines`, `ledger_accounts`).
- **Threat Actor:** TA-3 (Insider Operator) / TA-4 (SQLi Adversary).
- **Attack Scenario:** Rogue actor executes `UPDATE` or `DELETE` SQL queries against posted ledger records to hide shortages or modify balances.
- **Impact:** Critical — Statutory breach, unrecoverable financial discrepancy, loss of audit lineage.
- **Existing Mitigation:** Core application logic strictly uses immutable `INSERT` operations; database migration `002_financial_ledger.sql` contains check constraints.
- **Additional Pre-Production Mitigation:** PostgreSQL database-level row triggers prohibiting `UPDATE` or `DELETE` on `journal_entries` and `journal_lines`; application DB user role granted only `SELECT, INSERT` on ledger tables. All corrections must occur via signed compensating reversal entries.
- **Severity:** Critical
- **Test Evidence:** Verified in `tests/phase9-financial-integrity-concurrency.test.ts` (direct updates/deletes throw trigger exception).
- **Residual Risk:** Minimal.

#### T-04: Race Condition / Exposure Cap Bypass via Concurrent Commitments
- **Asset:** RBI Exposure Caps (₹50k single borrower under Paragraph 28, ₹50L aggregate lender under Paragraph 26, ₹10L aggregate borrower under Paragraph 27).
- **Threat Actor:** TA-2 (Rogue Lender) / TA-1 (Malicious Borrower).
- **Attack Scenario:** Attacker issues multiple simultaneous investment requests against the same borrower listing or wallet limit within millisecond windows before the database counter updates.
- **Impact:** Critical — Breach of statutory RBI Master Directions, regulatory punitive action against platform.
- **Existing Mitigation:** `P2PSubledgerService` checks exposure limits prior to allocation.
- **Additional Pre-Production Mitigation:** Atomic PostgreSQL transactions with `SERIALIZABLE` isolation or `SELECT ... FOR UPDATE` row-level locks on borrower and lender exposure counter rows; Redis distributed mutex with short TTL.
- **Severity:** High
- **Test Evidence:** Verified in `tests/phase9-financial-integrity-concurrency.test.ts` (10 parallel threads attempting over-limit commitments; exactly capped at ₹50,000, surplus rejected).
- **Residual Risk:** Zero.

---

### Category 3: Repudiation (Auditability & Non-Repudiation)

#### T-05: Repudiation of Loan Commitment or KFS Consent
- **Asset:** Individual Loan Contract, Key Fact Statement (KFS), Explicit Lender Selection.
- **Threat Actor:** TA-1 (Borrower) or TA-2 (Lender claiming automated placement).
- **Attack Scenario:** Lender claims they never authorized loan allocation and demands refund; or borrower claims they never accepted loan repayment terms.
- **Impact:** High — Legal disputes, regulatory enforcement for alleged auto-invest violation.
- **Existing Mitigation:** Affirmative lender approval modal (`MarketplaceView.tsx`), consent records stored in database (`001_core_schema.sql` and `010_dpdp_consent_legal_correction.sql`).
- **Additional Pre-Production Mitigation:** Digital signature / Aadhaar eSign capture on KFS artifact with immutable cryptographic timestamp; SHA-256 digest of terms accepted stored in audit log with client IP, User-Agent, and certificate serial.
- **Severity:** High
- **Test Evidence:** Verified in audit trail tests and KFS generation tests.
- **Residual Risk:** Low.

---

### Category 4: Information Disclosure (Confidentiality & Privacy)

#### T-06: Broken Object-Level Authorization (BOLA / IDOR) on KYC & Financial Documents
- **Asset:** Masked Aadhaar, PAN, Bank Statements, CIBIL reports, Repayment receipts.
- **Threat Actor:** TA-1, TA-2, TA-4.
- **Attack Scenario:** Authenticated borrower changes document ID in URL (`GET /api/v1/documents/[doc_id]`) to view another borrower's credit appraisal or bank statement.
- **Impact:** Critical — DPDP Act breach, severe privacy violation, regulatory penalties under DPDP §33.
- **Existing Mitigation:** Scoped repository queries filtering by authenticated participant ID.
- **Additional Pre-Production Mitigation:** Explicit server-side ownership validator (`verifyResourceOwnership(user, resource)`) invoked on every object retrieval; UUIDv4 non-sequential resource identifiers; pre-signed S3 URLs with 15-minute expiration; zero document serving through direct file path traversal.
- **Severity:** Critical
- **Test Evidence:** Verified in `tests/phase9-security-and-authorization.test.ts`.
- **Residual Risk:** Low.

#### T-07: PII & Secret Leakage in Application Logs & Error Traces
- **Asset:** Raw Aadhaar numbers, PAN, API keys, database credentials, JWT secrets.
- **Threat Actor:** TA-3 (Operators with log access) / TA-4 (via log exfiltration).
- **Attack Scenario:** Exception stack traces or debug logger prints full request payloads containing raw PAN/Aadhaar or auth headers to centralized log collectors.
- **Impact:** High — PMLA and DPDP non-compliance, credential theft.
- **Existing Mitigation:** Masked Aadhaar storage format (`XXXX-XXXX-1234`), synthetic fixtures in all tests.
- **Additional Pre-Production Mitigation:** Global JSON logging interceptor with automated redaction regex masks for PAN (`[A-Z]{5}[0-9]{4}[A-Z]`), Aadhaar (`\d{4}\s?\d{4}\s?\d{4}`), authorization tokens (`Bearer .*`), and credit card numbers; production error responses strip stack traces and return generic error IDs.
- **Severity:** High
- **Test Evidence:** Verified in structured logging tests in `tests/phase9-security-and-authorization.test.ts`.
- **Residual Risk:** Minimal.

---

### Category 5: Denial of Service (Availability & SRE)

#### T-08: Replay & Webhook Flooding (Idempotency Exhaustion)
- **Asset:** Repayment processing worker, webhook ingress routes.
- **Threat Actor:** TA-4 (External Adversary) / Network Glitches.
- **Attack Scenario:** Thousands of duplicate repayment callbacks or transaction requests replayed to exhaust database connection pool or double-credit allocations.
- **Impact:** High — Server degradation, potential duplicate financial postings if idempotency is breached.
- **Existing Mitigation:** `idempotency_keys` table with unique constraint and transaction locking.
- **Additional Pre-Production Mitigation:** Redis distributed rate limiting; short-circuit evaluation of cached idempotency keys before opening database transactions; HTTP 429 response on burst traffic.
- **Severity:** Medium
- **Test Evidence:** Verified in `tests/phase9-financial-integrity-concurrency.test.ts`.
- **Residual Risk:** Low.

---

### Category 6: Elevation of Privilege (Access Control & Governance)

#### T-09: Maker-Checker Segregation Bypass
- **Asset:** Underwriting credit approval, loan listing publication (BL-XXXX), loan settlement & waiver approval.
- **Threat Actor:** TA-3 (Malicious Maker or Checker).
- **Attack Scenario:** Underwriting maker creates loan evaluation and attempts to approve their own decision; or operator performs settlement without checker counter-signature.
- **Impact:** Critical — Rogue loan origination, fraudulent settlement waivers, internal financial embezzlement.
- **Existing Mitigation:** Dual-control maker-checker tables (`manual_review_tasks`, `settlement_waivers`); invariant checking in service layer.
- **Additional Pre-Production Mitigation:** Database trigger & API enforcement: `CHECK (checker_id IS DISTINCT FROM maker_id)`; strict RBAC middleware preventing users with `ROLE_OPERATIONS_MAKER` from assuming `ROLE_OPERATIONS_CHECKER`; immutable audit logging of both identities.
- **Severity:** Critical
- **Test Evidence:** Verified in `tests/phase9-security-and-authorization.test.ts` (self-approval fails with `MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`).
- **Residual Risk:** Zero.

#### T-10: Elevation from Participant to Admin via Client Parameter Tampering
- **Asset:** Platform Administration, Compliance Workspace, Execution Gate toggles.
- **Threat Actor:** TA-1 / TA-2.
- **Attack Scenario:** Authenticated borrower passes `role: "ADMIN"` or `is_admin: true` in user update or request header payload.
- **Impact:** Critical — Complete platform compromise, arbitrary execution gate tampering.
- **Existing Mitigation:** Server-side role resolution from authenticated session; client-side role switcher is restricted to sandbox prototype modes.
- **Additional Pre-Production Mitigation:** Session token cryptographically binds role in signed JWT payload; all `/api/v1/admin/*` routes strictly validate `req.user.role === 'ADMIN'` at the edge middleware before request handling; parameters in body are ignored for authorization.
- **Severity:** Critical
- **Test Evidence:** Verified in `tests/phase9-security-and-authorization.test.ts`.
- **Residual Risk:** Minimal.

---

## 4. Threat Model Summary & Risk Posture

```
+--------------------------------------------------------------------------------+
| TOTAL THREAT SCENARIOS ANALYZED: 10                                            |
| CRITICAL: 5  |  HIGH: 4  |  MEDIUM: 1  |  LOW: 0                               |
| MITIGATION STATUS: ALL 10 THREATS ADDRESSED WITH VERIFIABLE CONTROLS           |
| PRE-PRODUCTION RESIDUAL RISK: ACCEPTABLE FOR CONTROLLED SANDBOX STAGING       |
+--------------------------------------------------------------------------------+
```
