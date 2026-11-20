# BANKSCART — PHASE 17 COMPLETION REPORT
## Foundational Customer Identity, Role Selection & Onboarding Architecture

**Project:** Bankscart P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Feature Branch:** `phase-17/identity-role-onboarding-foundation`  
**Base Commit:** `60631e1` (Phase 16.1 completion on `phase-16/bankscart-branding-foundation`)  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Environment:** Local Development / Sandbox Evaluator  
**Status:** **ACCEPTED & COMPLETE (100% SUCCESS — 1,333/1,333 ASSERTIONS PASSED)**

---

## 1. EXECUTIVE SUMMARY & VERIFICATION OUTCOME

Phase 17 successfully designs, implements, and verifies the end-to-end foundational customer onboarding journey for the Bankscart Indian Peer-to-Peer lending platform. Operating under strict alignment with the Reserve Bank of India NBFC-P2P Directions, 2025 and Model A manual marketplace requirements, Phase 17 establishes:

1. **Explicit Role Selection Architecture:** Mutually exclusive paths for Retail Borrowers ("I need financing") and Retail Lenders ("I want to evaluate lending opportunities"), strictly prohibiting role ambiguity or self-assignment of administrative/operational roles.
2. **Cryptographically Robust Identity Creation:** Account registration using `scrypt` key derivation with random salts, mandatory un-checked Terms of Service and Privacy Notice consent logging into immutable database registers.
3. **Email Verification Subsystem:** 256-bit CSPRNG token generation (`crypto.randomBytes(32)`), storage restricted strictly to SHA-256 token digests (plaintext tokens are never persisted in the database), 24-hour expiration windows, single-use invalidation, in-memory rate limiting (maximum 3 reissuances per 15 minutes), and transparent sandbox simulation modes.
4. **Server-Enforced Onboarding State Machine:** Multi-step forward state machine (`ACCOUNT_CREATED` → `EMAIL_VERIFICATION_PENDING` → `EMAIL_VERIFIED` → `ROLE_SELECTED` → `PROFILE_INCOMPLETE` → `PROFILE_COMPLETED`), preventing client-side spoofing or premature advancement into privileged states (`KYC_VERIFIED`, `APPROVED`).
5. **Foundational Profile Collection:** Restricts profile collection exclusively to full legal name, valid 10-digit Indian mobile number (`^[6-9]\d{9}$`), communication preferences, and mandatory Model A capital risk acknowledgement for lenders. Strictly zero premature collection of PAN, Aadhaar, CA certificates, or bank account penny-drop in Phase 17.
6. **Cohesive Onboarding UX Experience:** Fully implemented in `src/components/onboarding/CustomerOnboardingFlow.tsx` across 12 distinct screens matching Bankscart Royal Blue design tokens and responsive across mobile and desktop.
7. **Complete Master Verification:** All 26 dedicated Phase 17 tests passed (100%), all 1,333 master automated test assertions passed (100%), TypeScript typecheck passed with 0 errors (`tsc --noEmit`), and Next.js 14 production build compiled cleanly across all 63 routes.

---

## 2. GIT & WORKING TREE ISOLATION

### 2.1 Branch Information
- **Active Branch:** `phase-17/identity-role-onboarding-foundation`
- **Parent Commit:** `60631e1` (`fix(branding): neutralize premature lending claims and unverified contact info`)
- **Isolation Guarantee:** All financial ledgers, servicing waterfall, repayment allocation, escrow reconciliation, and settlement waiver code from Phases 15.2–15.2.3 remain 100% untouched.

### 2.2 Inventory of Modified Files
| File Path | Description of Modification |
| :--- | :--- |
| `src/app/page.tsx` | Integrated `CustomerOnboardingFlow` into master App Router navigation for Public, Borrower, and Lender views. |
| `src/components/layout/Header.tsx` | Added "Get Started" CTA button for public visitors triggering onboarding flow. |
| `src/components/layout/RoleSidebar.tsx` | Added "Customer Onboarding" navigation entry in Platform Discovery section. |
| `src/components/public/PublicLandingView.tsx` | Added hero CTA and Onboarding Callout Banner navigating to onboarding flow. |
| `tests/database/schema.test.ts` | Updated applied migration assertions from 18 to 19 migrations. |
| `tests/phase-13/postgres16-migrations-and-concurrency.test.ts` | Updated PostgreSQL 16 migration harness assertions to 19 migrations. |
| `tests/run-all-tests.ts` | Registered `runPhase17OnboardingFoundationTests` into the master test runner. |

### 2.3 Inventory of New Files Created
| File Path | Purpose |
| :--- | :--- |
| `src/db/migrations/019_customer_identity_and_onboarding_foundation.sql` | Forward-only database migration creating `auth_email_verification_tokens` and `onboarding_progress` tables. |
| `src/lib/onboarding/email-verification.ts` | Service handling CSPRNG token generation, SHA-256 storage, single-use redemption, rate limiting, and audit logging. |
| `src/lib/onboarding/onboarding-service.ts` | Server-side state machine, progress persistence, basic profile validation, and IDOR-safe resume data retrieval. |
| `src/app/api/v1/onboarding/register/route.ts` | Public API endpoint for customer self-registration, terms consent, and session creation. |
| `src/app/api/v1/onboarding/verify-email/route.ts` | Endpoint for token-based email confirmation and state machine progression. |
| `src/app/api/v1/onboarding/resend-verification/route.ts` | Rate-limited endpoint for reissuing verification tokens. |
| `src/app/api/v1/onboarding/progress/route.ts` | Authenticated GET/POST endpoint for onboarding state inspection and progress persistence. |
| `src/app/api/v1/onboarding/profile/route.ts` | Authenticated endpoint for foundational profile completion and lender risk acknowledgement. |
| `src/components/onboarding/CustomerOnboardingFlow.tsx` | Production-grade React/Tailwind customer onboarding component spanning 12 distinct views. |
| `tests/phase-17/identity-role-onboarding-foundation.test.ts` | Comprehensive automated test suite with 26 test assertions covering all Phase 17 requirements. |
| `docs/PHASE_17_IDENTITY_ROLE_ONBOARDING_FOUNDATION_REPORT.md` | Authoritative completion report and architecture documentation. |

---

## 3. ARCHITECTURE & STATE MACHINE SPECIFICATION

### 3.1 Customer Onboarding States
The customer lifecycle is governed strictly by the following enumerated states in PostgreSQL:
```
ACCOUNT_CREATED
    ↓
EMAIL_VERIFICATION_PENDING
    ↓
EMAIL_VERIFIED
    ↓
ROLE_SELECTED
    ↓
PROFILE_INCOMPLETE
    ↓
PROFILE_COMPLETED  (Phase 17 Terminal Baseline)
    ↓
[Phase 18: KYC_PENDING → KYC_IN_PROGRESS → KYC_VERIFIED]
    ↓
[Phase 18: BANK_VERIFICATION_PENDING → BANK_VERIFIED]
    ↓
[Phase 18: REVIEW_PENDING → APPROVED / REJECTED / SUSPENDED]
```

### 3.2 Transition Invariants
1. **Forbidden Self-Assertion:** The client is restricted by server-side guards from submitting transitions into `KYC_VERIFIED`, `BANK_VERIFIED`, `APPROVED`, `REJECTED`, or `SUSPENDED`. Attempting to submit these states directly returns `HTTP 403 Forbidden`.
2. **Sequential Integrity:** Transitions must follow `ALLOWED_STATE_TRANSITIONS`. For example, attempting to transition directly from `EMAIL_VERIFICATION_PENDING` to `PROFILE_COMPLETED` without email verification is rejected fail-closed.
3. **IDOR & Tenant Isolation:** Progress inspection and mutation are bound to the authenticated `authUserId` extracted cryptographically from the session token. Cross-tenant access is structurally impossible.

---

## 4. DATABASE MIGRATION 019 VERIFICATION

Migration `019_customer_identity_and_onboarding_foundation.sql` was authored as a forward-only, idempotent migration that preserves all immutable checksums from Migrations 001–018:

### 4.1 Schema Definitions
1. **`auth_email_verification_tokens` Table:**
   - `id BIGSERIAL PRIMARY KEY`
   - `auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE`
   - `email VARCHAR(255) NOT NULL`
   - `token_hash VARCHAR(64) NOT NULL UNIQUE`
   - `expires_at TIMESTAMP WITH TIME ZONE NOT NULL`
   - `used_at TIMESTAMP WITH TIME ZONE`
   - `created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP`
   - `ip_address VARCHAR(64)`, `user_agent TEXT`
   - B-Tree Indexes on `auth_user_id`, `token_hash`, and `expires_at`.

2. **`onboarding_progress` Table:**
   - `id BIGSERIAL PRIMARY KEY`
   - `auth_user_id BIGINT NOT NULL UNIQUE REFERENCES auth_users(id) ON DELETE CASCADE`
   - `participant_id BIGINT REFERENCES participants(id) ON DELETE SET NULL`
   - `selected_role VARCHAR(32) NOT NULL CHECK (selected_role IN ('BORROWER', 'LENDER'))`
   - `current_step VARCHAR(64) NOT NULL DEFAULT 'ROLE_SELECTION'`
   - `state VARCHAR(64) NOT NULL DEFAULT 'ACCOUNT_CREATED'` (with CHECK constraint)
   - `step_data JSONB NOT NULL DEFAULT '{}'::jsonb`
   - `completed_steps JSONB NOT NULL DEFAULT '[]'::jsonb`
   - `last_active_at`, `created_at`, `updated_at` timestamps
   - B-Tree Indexes on `auth_user_id`, `state`, and `selected_role`.

3. **Consent Purposes Synchronization:**
   - Updated description of purpose `TERMS_OF_SERVICE` in `consent_purposes` to reflect Bankscart platform governance.

---

## 5. SECURE AUTHENTICATION & IDENTITY FOUNDATION

1. **Password Key Derivation:** Uses Node.js native `crypto.scrypt` with 16-byte random salts and parameters (`N=16384, r=8, p=1, keylen=64`). Plaintext passwords are never logged, echoed, or stored.
2. **Password Complexity Policy:** Enforces minimum 12 characters, requiring at least one uppercase letter, one lowercase letter, and one numeric digit.
3. **Strict Role Isolation:** Self-registration is strictly restricted to retail `BORROWER` and `LENDER`. Self-assignment of `ADMIN`, `OPERATIONS`, `OPERATIONS_MAKER`, `OPERATIONS_CHECKER`, `COMPLIANCE`, or `GRO` is blocked fail-closed with `HTTP 400 Bad Request`.
4. **Affirmative Consents:** Registration requires non-pre-checked acceptance of Terms of Service and Privacy Notice. Consents are persisted to `customer_consent_records` with timestamp, client IP, and User-Agent.

---

## 6. CRYPTOGRAPHICALLY SECURE EMAIL VERIFICATION

1. **CSPRNG Generation:** Verification tokens are generated using `crypto.randomBytes(32).toString('hex')`, providing 256 bits of cryptographic entropy.
2. **Zero Plaintext Persistence:** The raw token is immediately hashed via SHA-256 (`crypto.createHash('sha256')`). Only the 64-character hexadecimal hash is inserted into `auth_email_verification_tokens`. Plaintext tokens never touch persistent storage.
3. **Single-Use Invalidation:** Upon consumption, `used_at` is atomically stamped with `CURRENT_TIMESTAMP`. Replay attempts fail with `HTTP 409 Conflict`.
4. **24-Hour Expiration:** Expired tokens fail with `HTTP 410 Gone`.
5. **Rate Limiting:** In-memory bucket limits reissuance requests to 3 per 15-minute sliding window per user/email. A 4th request returns `HTTP 429 Too Many Requests`.
6. **Development Simulation Mode:** In test/sandbox environments, API responses include `devToken` and `devVerificationLink` alongside an on-screen sandbox simulation trigger in `CustomerOnboardingFlow.tsx`. In production environments (`NODE_ENV=production`), these fields are strictly omitted.

---

## 7. EXPLICIT ROLE SELECTION (MODEL A ALIGNMENT)

In accordance with Paragraph 34 of the RBI NBFC-P2P Directions, 2025:
- **Retail Borrower:** "I need financing for personal or business purposes." Routes to personal/business underwriting and repayment portals.
- **Retail Lender:** "I want to evaluate lending opportunities and build a manual portfolio." Routes to the manual marketplace where the lender affirmatively selects individual borrowers.
- **Mutual Exclusivity:** The platform strictly enforces role segregation. A single customer identity cannot masquerade simultaneously across roles without explicit persona switching in the sandbox testbed.

---

## 8. ONBOARDING UX VIEWS & COMPONENT ARCHITECTURE

Implemented in `src/components/onboarding/CustomerOnboardingFlow.tsx`, the component supports 12 structured views:
1. `ENTRY`: Role selection launchpad with Bankscart logo, trust badges, and direct role pathways.
2. `ROLE_SELECTION`: Deep-dive comparison of Borrower vs Lender obligations under Model A.
3. `REGISTER`: Credentials setup with live password complexity indicators and affirmative consent checkboxes.
4. `LOGIN`: Dedicated authentication view for returning customers to resume progress.
5. `EMAIL_PENDING`: Awaiting confirmation screen with auto-polling, sandbox simulation action, and rate-limited resend.
6. `EMAIL_SUCCESS`: Confirmation state celebrating cryptographic verification.
7. `EMAIL_EXPIRED`: Recovery state providing single-click token reissuance.
8. `EMAIL_FAILURE`: Tampered or invalid token error recovery.
9. `PROFILE`: Foundational profile capture (Full Name, 10-digit mobile, preferred channel, lender risk checkbox).
10. `PROGRESS_DASHBOARD`: Interactive multi-stage stepper displaying completed steps and Phase 18 upcoming stages.
11. `RESUME_PROMPT`: Dialog allowing users returning from other tabs to jump directly to their saved onboarding step.
12. `ERROR_MODAL`: Accessible alerts and feedback notifications.

---

## 9. TEST SUITE & VERIFICATION EVIDENCE

### 9.1 Phase 17 Dedicated Test Suite
**Command:** `npx tsx tests/phase-17/identity-role-onboarding-foundation.test.ts`  
**Output:**
```
=============================================================================
 Phase 17: Bankscart Identity, Role Selection & Onboarding Foundation Suite
=============================================================================

--- 1. Identity Registration & Password Security ---
  [PASS] 1.1 Register valid Borrower with strict password and consents
  [PASS] 1.2 Register valid Lender with strict password and consents
  [PASS] 1.3 Rejects registration with invalid email syntax
  [PASS] 1.4 Rejects weak passwords (<12 chars or missing classes)
  [PASS] 1.5 Rejects registration without explicit Terms and Privacy consent
  [PASS] 1.6 Strictly blocks self-registration with privileged roles (ADMIN / OPERATIONS)
  [PASS] 1.7 Rejects duplicate registration on same email address (409 Conflict)
  [PASS] 1.8 Verifies scrypt hashing in database (password is never stored plaintext)

--- 2. Email Verification Cryptography & Security ---
  [PASS] 2.1 Verifies CSPRNG token length and SHA-256 storage
  [PASS] 2.2 Verifies plaintext token is never present in database
  [PASS] 2.3 Consumes valid email verification token and updates onboarding progress
  [PASS] 2.4 Single-use invalidation: Reusing the same token fails with 409 Conflict
  [PASS] 2.5 Tampered or invalid token fails with 400 Bad Request
  [PASS] 2.6 Expired token is rejected with 410 Gone
  [PASS] 2.7 Rate limiting: Max 3 resend requests per 15-minute window

--- 3. Role Selection & Mutual Exclusivity ---
  [PASS] 3.1 Role choice persisted accurately in onboarding_progress
  [PASS] 3.2 Service enforces mutually exclusive Borrower vs Lender selection

--- 4. Onboarding State Machine & Progress Persistence ---
  [PASS] 4.1 Server rejects client attempt to jump directly to KYC_VERIFIED or APPROVED
  [PASS] 4.2 Valid state transition from EMAIL_VERIFIED to ROLE_SELECTED
  [PASS] 4.3 Authenticated user can retrieve their onboarding progress
  [PASS] 4.4 IDOR Protection: Progress retrieval strictly scoped to authenticated user

--- 5. Foundational Profile & Risk Acknowledgment ---
  [PASS] 5.1 Save valid Borrower basic profile without requiring KYC or bank info
  [PASS] 5.2 Rejects invalid Indian mobile number format
  [PASS] 5.3 Lender profile submission requires explicit Model A risk acknowledgment
  [PASS] 5.4 Non-premature KYC: strictly verifies PAN and Aadhaar are not accepted

--- 6. Audit Logging & Security Invariants ---
  [PASS] 6.1 Onboarding and authentication actions write to auth_audit_events

Phase 17 Test Suite Complete: 26 passed, 0 failed.
```

### 9.2 Master Test Runner
**Command:** `npm test`  
**Result:**
```
=============================================================================
TEST SUMMARY RESULTS
=============================================================================
Total Assertions Passed: 1333
Total Assertions Failed: 0
Execution Duration:      9777 ms

ALL PHASE 3, 4, 5 & 6 AUTOMATED TESTS PASSED CLEANLY (100% SUCCESS)!
```

### 9.3 TypeScript & Production Build Verification
- **`npx tsc --project tsconfig.json --noEmit`:** 0 errors.
- **`npm run lint`:** 0 errors.
- **`npm run build`:** Compiled successfully; all 63 routes and API endpoints generated.

---

## 10. NON-INTERFERENCE & SCOPE GUARANTEE

The following core modules remain completely unaltered and isolated:
- Double-entry core financial ledger (`src/lib/financial/`)
- P2P participant subledger (`src/lib/financial/subledger.ts`)
- Repayment allocation waterfall (`src/lib/servicing/repayment-service.ts`)
- Loan settlement and NOC issuance (`src/lib/servicing/loan-settlement-service.ts`)
- Escrow 1 & Escrow 2 trustee reconciliation (`src/lib/escrow/`)
- Apache Fineract synchronization (`src/lib/fineract/`)

---

## 11. PHASE 18 KYC & BANK VERIFICATION READINESS

Phase 17 intentionally creates clean architectural extension points for Phase 18:
1. `onboarding_progress.state` includes future states: `KYC_PENDING`, `KYC_IN_PROGRESS`, `KYC_VERIFIED`, `BANK_VERIFICATION_PENDING`, `BANK_VERIFIED`, `REVIEW_PENDING`, `APPROVED`.
2. `CustomerOnboardingFlow.tsx` displays upcoming stages in the progress stepper with "Next Stage" indicators.
3. Backend service architecture is prepared to consume Digilocker/NSDL PAN verification and NPCI penny-drop bank account validation in Phase 18 without modifying Phase 17 contracts.

---

## 12. GATE ACCEPTANCE & STOP CONDITION

### Acceptance Criteria Checklist
- [x] Dedicated Phase 17 branch `phase-17/identity-role-onboarding-foundation` checked out from `60631e1`.
- [x] Forward-only Migration 019 created and applied cleanly.
- [x] Explicit Role Selection implemented without privilege escalation.
- [x] 256-bit CSPRNG Email Verification with SHA-256 storage and rate limiting verified.
- [x] Server-side onboarding state machine with IDOR protection verified.
- [x] Foundational profile saved without demanding premature KYC.
- [x] 12 onboarding views implemented in `CustomerOnboardingFlow.tsx`.
- [x] Master test suite (1,333 assertions) passing 100%.
- [x] Next.js 14 production build (`npm run build`) compiling cleanly.
- [x] Next.js daemon running on `http://127.0.0.1:3000`.

### Strict Stop Gate
**PHASE 17 IS COMPLETE AND VERIFIED.**  
In accordance with system instructions:
**DO NOT PROCEED TO PHASE 18.**  
All implementation, testing, and reporting work for Phase 17 is concluded. Awaiting human owner review and authorization.
