# Phase 7.2.1 — Issue Register & Remediation Tracker

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Audit Stage:** Phase 7.2.1 Final Independent Verification  
**Evaluation Date:** 16 November 2026  
**Auditor Roles:** Principal Financial Systems Architect, Application Security Lead, RBI Regulatory Analyst

---

## 1. Summary of Issues Identified and Remediated

This register tracks all structural vulnerabilities, architectural gaps, and statutory inaccuracies identified during the Phase 7.2.1 independent review, along with root causes, structural fixes, and automated test IDs.

| Issue ID | Domain | Severity | Defect / Vulnerability Description | Root Cause | Structural Remediation | Automated Test ID | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ISSUE-721-01** | Domain A | Critical | RBI CoR Gate could be spoofed via environment variable injection alone | `FinancialExecutionGate.isRbiRegistrationGranted()` relied on `process.env.RBI_REGISTRATION_STATUS` | Added Migration 009 (`rbi_registration_records`, `rbi_registration_audit_log`) and `RbiRegistrationGovernance` requiring dual-control checker approval, audit verification evidence, and date bounds | `tests/phase7.2.1-independent-verification.test.ts:A.1-A.9` | `VERIFIED` |
| **ISSUE-721-02** | Domain B | High | Customer identity retention clock did not differentiate determining cessation events or account reopening | `evaluateCustomerRelationshipClock` lacked event taxonomy and did not handle account reactivation | Enhanced `StatutoryRetentionEngine` with `triggerEvent` taxonomy (`ACCOUNT_CLOSURE`, `RELATIONSHIP_TERMINATION`, `SIMULTANEOUS`, `ACCOUNT_REOPENED`), leap-year rollover clamp, and DSAR erasure rejection | `tests/phase7.2.1-independent-verification.test.ts:B.1-B.9` | `VERIFIED` |
| **ISSUE-721-03** | Domain C | Medium | Potential drift between application DPDP catalog and official Gazette Notification G.S.R. 843(E) | Test suite relied on application-internal catalog rather than independent statutory fixture | Created independent statutory fixture `GAZETTE_GSR_843E_STATUTORY_REFERENCE` and asserted provision-by-provision alignment across all 24 groups | `tests/phase7.2.1-independent-verification.test.ts:C.1-C.5` | `VERIFIED` |
| **ISSUE-721-04** | Domain D | High | Sanctions screening engine checked stale options flag rather than authoritative database state | `screenSanctions` did not query `aml_screening_sources` table directly in production execution | Wired `screenSanctions` to inspect `aml_screening_sources` status (`ACTIVE`, `STALE`, `REFRESH_FAILED`) and age (> 24h); implemented `refreshSource` with SHA-256 checksums | `tests/phase7.2.1-independent-verification.test.ts:D.1-D.9` | `VERIFIED` |
| **ISSUE-721-05** | Domain E | High | Test suites and legacy prototypes had raw 12-digit numeric fixtures in code | Historical prototype test data contained simulated 12-digit bank/Aadhaar strings | Replaced raw patterns with masked representations (`XXXX-XXXX-1234`); verified edge rejection in `verifyDigilockerXml` and confirmed zero raw columns in DB | `tests/phase7.2.1-independent-verification.test.ts:E.1-E.4` | `VERIFIED` |
| **ISSUE-721-06** | Domain F | High | Consent withdrawal did not publish to transactional outbox or guarantee downstream propagation | `withdrawConsent` only updated database boolean without asynchronous messaging | Added `transactional_outbox` publishing (`CONSENT_WITHDRAWN`), idempotency handling, and `isConsentActive` gate for downstream services | `tests/phase7.2.1-independent-verification.test.ts:F.1-F.6` | `VERIFIED` |
| **ISSUE-721-07** | Cryptography | High | Document Vault could falsely report `isProductionReady: true` if `KMS_PROVIDER` env was set without SDK client | `getKeyManagementStatus` lacked authentic client validation | Hardened `getKeyManagementStatus` to fail closed and strictly report `status: 'NOT_INTEGRATED'` and `isProductionReady: false` in sandbox builds | `tests/phase7.2.1-independent-verification.test.ts:C.1-C.4` | `VERIFIED` |
| **ISSUE-721-08** | Governance | Medium | Dual-control maker-checker violation possible if same user attempted checker sign-off | Database schema lacked self-approval exclusion constraint | Added check constraint `chk_dual_control CHECK (checker_user_id IS NULL OR maker_user_id != checker_user_id)` in Migration 009 | `tests/phase7.2.1-independent-verification.test.ts:A.4` | `VERIFIED` |

---

## 2. Exhaustive Technical Root-Cause Analysis

### ISSUE-721-01: Environment Variable Spoofing of RBI Registration
- **Vulnerability Mechanism:** In Phase 7.2, setting `FINANCIAL_ENVIRONMENT=production` and `RBI_REGISTRATION_STATUS=GRANTED` in container environment configurations would cause `FinancialExecutionGate.isRbiRegistrationGranted()` to return `true`. This violated the core fintech tenet that regulatory licenses cannot be granted by ordinary configuration flags.
- **Remediation Implemented:**
  1. Authoritative status moved to database table `rbi_registration_records`.
  2. Operating authority requires `is_active_operating_license = TRUE`, `verification_status = 'INDEPENDENTLY_VERIFIED'`, `approval_status = 'CHECKER_APPROVED'`, valid dates (`effective_date <= NOW <= expiry_date`), and documented Board Resolution and RBI Commencement Letter references.
  3. Strict Maker-Checker dual control: `maker_user_id` and `checker_user_id` must be distinct authorized compliance officers.
  4. Immutable audit trail maintained in `rbi_registration_audit_log`.

### ISSUE-721-02: PMLA Identity Retention Event Disambiguation
- **Vulnerability Mechanism:** PMLA Section 12(1)(c) and RBI KYC Master Direction Section 58 mandate that identity records be retained for 5 years from the *later* of business relationship cessation or account closure. The previous implementation assumed both events occurred simultaneously or defaulted to account closure, creating risk of premature deletion if an account closed while the master lending relationship remained active.
- **Remediation Implemented:**
  1. Implemented explicit event resolution: `ACCOUNT_CLOSURE` vs `RELATIONSHIP_TERMINATION` vs `SIMULTANEOUS`.
  2. Implemented `ACCOUNT_REOPENED` handling: resetting retention to indefinite active status.
  3. Implemented calendar leap-year protection (clamping February 29th + 5 years to February 28th in non-leap years).
  4. Added `evaluateDsarDeletionRequest` explicitly subordinating DPDP Section 12 erasure requests to mandatory PMLA Section 12 retention pursuant to DPDP Section 17(1)(b).

### ISSUE-721-04: Sanctions Source Freshness & Fail-Safe Invariants
- **Vulnerability Mechanism:** In Phase 7.2, `screenSanctions` evaluated freshness only when caller explicitly passed `options.simulateStaleSource`. In real execution, a stale or failed database source record could have been bypassed.
- **Remediation Implemented:**
  1. Injected authoritative query into `screenSanctions` checking `aml_screening_sources`.
  2. If any mandatory source (`UNSC_1267`, `UNSC_1988`, `UNSC_1718`, `MHA_UAPA`) is missing, marked `STALE`, marked `REFRESH_FAILED`, or older than 24 hours, the screening engine strictly fails closed with `SOURCE_STALE` or `SOURCE_UNAVAILABLE`.
  3. Implemented `refreshSource` verifying content payload, rejecting empty bodies, rejecting malformed structures, and recording SHA-256 checksums.

### ISSUE-721-06: Consent Withdrawal Outbox Propagation
- **Vulnerability Mechanism:** While Phase 7.2 implemented consent withdrawal in `customer_consent_records`, downstream consumers (marketing queues, notification dispatchers, credit bureau integrations) were not notified asynchronously, creating potential latency where withdrawn customers continued receiving promotional updates.
- **Remediation Implemented:**
  1. Updated `withdrawConsent` to write atomic `CONSENT_WITHDRAWN` event to `transactional_outbox`.
  2. Implemented idempotency: repeated withdrawal requests return `idempotent: true` without error or duplicate outbox emissions.
  3. Created synchronous check `isConsentActive(participantId, purposeCode)` that downstream services must query before communicating.
