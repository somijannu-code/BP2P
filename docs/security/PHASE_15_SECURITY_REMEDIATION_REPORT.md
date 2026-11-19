# BANKSCART — PHASE 15
## SECURITY BLOCKER VERIFICATION & REMEDIATION REPORT

**Project:** Bankscart P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Branch:** `phase-15/security-blocker-remediation`  
**Parent Phase:** Phase 14 (Bankscart Complete Customer Portal, Onboarding & Brand Audit)  
**Base Commit SHA:** `0781a33104534911521202ec6798666b11cbd0e0`  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Regulatory Baseline:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Execution Date:** November 19, 2026  
**Environment:** Local Development Sandbox / PostgreSQL 16 (PGlite Dual-Stack)

---

## 1. EXECUTIVE SUMMARY

During Phase 14, an extensive security and architecture audit of the Bankscart portal identified twelve potential security, authorization, and financial workflow vulnerabilities (`SEC-01` through `SEC-12`).

In Phase 15, we conducted an independent verification pass across all twelve reported items. Ten vulnerabilities were confirmed and reproduced with deterministic test cases, one item was confirmed as a false-positive / truthfulness issue (`SEC-10`), and one item (`SEC-07`: Email OTP) was formally documented and architected for Phase 16 per phase boundaries.

All confirmed vulnerabilities were remediated with surgical, format-aware code changes. Zero changes were made to database schemas, existing migrations, or financial calculation formulas. Double-entry ledger balance invariants (`SUM(debits) === SUM(credits)`) and RBI Model A explicit lender selection requirements were strictly preserved.

### Verification & Remediation Highlights

| Metric | Pre-Remediation Baseline | Post-Remediation Status |
| :--- | :--- | :--- |
| **Confirmed Security Vulnerabilities** | 11 Confirmed (1 Arch Requirement) | **0 Unresolved Blockers** |
| **Phase 15 Security Test Suite** | 20 Failed (Vulnerability Probes) | **26 Passed / 0 Failed (100%)** |
| **Master Platform Test Suite** | 1,189 Passed / 0 Failed | **1,215 Passed / 0 Failed (100%)** |
| **Next.js Production Build** | 29/29 Routes Compiled | **29/29 Routes Compiled (0 Errors)** |
| **Next.js Linting** | 0 Errors | **0 Errors** |
| **Financial Ledger Invariants** | Verified Invariant Preserved | **Zero Ledger Drift** |
| **Model A Marketplace Invariants** | Verified Invariant Preserved | **Zero Model A Drift** |

---

## 2. BASELINE & REPOSITORY SAFETY AUDIT

Prior to modifying any code, the working tree and Git repository status were audited and recorded:

- **Current Branch:** `phase-15/security-blocker-remediation`
- **Source Branch:** `phase-13.2/external-staging-deployment-and-provider-connectivity`
- **Base Commit SHA:** `0781a33104534911521202ec6798666b11cbd0e0`
- **Applied Database Migrations:** 17 SQL migrations (`001_core_schema.sql` through `017_external_providers_and_telemetry.sql`) verified against `schema_migrations`.
- **Pre-Change Test Baseline:** 1,189 automated test assertions passing across 54 suites.
- **Pre-Change Lint Baseline:** 0 ESLint errors (3 pre-existing React Hook exhaustive-deps warnings in UI modals).
- **Pre-Change Build Baseline:** Next.js 14.2.15 production build compiled all 29 routes and middleware successfully.

---

## 3. COMPREHENSIVE VERIFICATION & REMEDIATION MATRIX

| Vulnerability ID | Title | Severity | Verified Status | Root Cause | File(s) Remediated | Regression Test |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`SEC-01`** | Borrower Onboarding Identity Spoofing (BOLA/IDOR) | **High** | **Confirmed & Remediated** | `POST /api/v1/onboarding/borrower` accepted unauthenticated requests and client-specified `body.participantId`. | `src/app/api/v1/onboarding/borrower/route.ts`<br>`src/lib/auth/rbac.ts` | `SEC-01: Borrower A cannot submit onboarding with Borrower B participant ID (BOLA/IDOR 403)` |
| **`SEC-02`** | Lender Onboarding Identity Spoofing & BigInt Crash | **High** | **Confirmed & Remediated** | `POST /api/v1/onboarding/lender` allowed anonymous submissions and client-specified `participantId`; crashed on BigInt serialization. | `src/app/api/v1/onboarding/lender/route.ts`<br>`src/lib/auth/rbac.ts` | `SEC-02: Lender A cannot submit onboarding for Lender B participant ID (BOLA/IDOR 403)` |
| **`SEC-03`** | Consent Management Identity Spoofing | **High** | **Confirmed & Remediated** | `POST /api/v1/onboarding/consents` permitted any anonymous caller to grant or revoke statutory consents for any `participantId`. | `src/app/api/v1/onboarding/consents/route.ts`<br>`src/lib/auth/rbac.ts` | `SEC-03: User A cannot withdraw or grant consent for User B (BOLA/IDOR 403)` |
| **`SEC-04`** | Settlement Waiver & Execution Authorization Bypass | **Critical** | **Confirmed & Remediated** | Borrower callers and anonymous users could request arbitrary waivers and execute settlements on loans owned by other borrowers. | `src/app/api/v1/servicing/loans/[id]/settlement/route.ts`<br>`src/lib/auth/rbac.ts` | `SEC-04: Borrower cannot specify self-granted waiver in settlement quote (403 UNAUTHORIZED_WAIVER)` |
| **`SEC-05`** | Repayment Loan Ownership Check (Tenant Isolation) | **High** | **Confirmed & Remediated** | `POST /api/v1/servicing/loans/[id]/repayments` lacked borrower loan ownership verification, allowing cross-borrower payments. | `src/app/api/v1/servicing/loans/[id]/repayments/route.ts`<br>`src/lib/auth/rbac.ts` | `SEC-05: Borrower A cannot submit repayment against Borrower B loan (Tenant Isolation 403)` |
| **`SEC-06`** | Dev Persona Switch Role Escalation to ADMIN | **High** | **Confirmed & Remediated** | `/api/role/switch` allowed switching to privileged roles (`ADMIN`, `OPERATIONS`) in dev without credentials. | `src/app/api/role/switch/route.ts` | `SEC-06: Persona switch endpoint rejects privileged ADMIN escalation (403)` |
| **`SEC-07`** | Missing Production Email OTP Implementation | **High** | **Arch Requirement** | Architecture and delivery plan designed for Phase 16; no code changes in Phase 15. | N/A (Phase 16 scope) | Architectural Blueprint in Section 5 |
| **`SEC-08`** | Cross-Subdomain CSRF Protection Rejection | **Medium** | **Confirmed & Remediated** | Middleware strictly checked `new URL(origin).host !== host`, blocking legitimate requests from `www.bankscart.com` to `app.bankscart.com`. | `src/middleware.ts` | `SEC-08: Middleware allows trusted cross-subdomain origin from CORS_ALLOWED_ORIGINS` |
| **`SEC-09`** | Client-Controlled Audit Actor in Repayments | **Medium** | **Confirmed & Remediated** | Repayment route accepted client-supplied `actorId`, enabling audit record falsification. | `src/app/api/v1/servicing/loans/[id]/repayments/route.ts` | `SEC-09: Client cannot spoof allocatedBy / actorId in repayment audit trail` |
| **`SEC-10`** | CA UDIN Format Validation vs Verification Truthfulness | **Medium** | **Confirmed & Remediated** | Regex format pass was falsely recorded as `ca_cert_verified_at = CURRENT_TIMESTAMP` before authoritative ICAI verification. | `src/lib/onboarding/lender.ts` | `SEC-10: Valid UDIN records format validation without falsely claiming authoritative ICAI verification` |
| **`SEC-11`** | Session Token Redaction Regex Targets Old Brand Only | **Low** | **Confirmed & Remediated** | `EnvironmentSecurityValidator.sanitizeForLog` only redacted `ldc_session=`, missing `bankscart_session`, CSRF cookies, and object keys. | `src/lib/security/env-validator.ts` | `SEC-11: Redaction covers current and future Bankscart session tokens and cookies` |
| **`SEC-12`** | Hardcoded TOTP Issuer String | **Low** | **Confirmed & Remediated** | `TotpMfa.buildOtpAuthUri` hardcoded issuer to `'LenDenClub-Staging'`, ignoring `TOTP_ISSUER` environment variable. | `src/lib/auth/totp.ts` | `SEC-12: TOTP auth URI respects TOTP_ISSUER environment override without breaking RFC 6238 math` |

---

## 4. PER-DEFECT VERIFICATION, ROOT CAUSE & REMEDIATION EVIDENCE

### 4.1. `SEC-01` — Borrower Onboarding Identity Spoofing (BOLA/IDOR)

#### Root Cause
In `src/app/api/v1/onboarding/borrower/route.ts`:
```typescript
// VULNERABLE CODE (PRE-FIX)
const auth = RBACGuard.extractAuth(req);
const body = await req.json();
const participantId = Number(body.participantId) || Number(auth.userId) || 1;
```
If an unauthenticated caller sent `{ participantId: 102, ... }`, the endpoint processed onboarding on behalf of Participant 102 and updated their status to `KYC_VERIFIED`. If an authenticated borrower (e.g., Participant 101) sent `{ participantId: 102, ... }`, the endpoint accepted the client-supplied ID, overwriting Participant 102's profile.

#### Remediation
In `src/lib/auth/rbac.ts`, created a centralized identity authority assertion helper `RBACGuard.assertParticipantAuthority(auth, expectedRole, suppliedParticipantId)`:
- If caller is unauthenticated, throws `Authentication Required: Anonymous access to protected resource is rejected.` (HTTP 401).
- If caller role is not `BORROWER` and not `isOperations`, throws `Unauthorized` (HTTP 403).
- If caller is `BORROWER` and `suppliedParticipantId` does not match `auth.userId`, throws `BOLA_IDOR_VIOLATION: Authenticated BORROWER '101' cannot act on behalf of participant '102'.` (HTTP 403).
- Operations personnel can act on behalf of a participant during underwriting.

#### Verification Evidence
```
✓ SEC-01: Unauthenticated borrower onboarding attempt is rejected (401)
✓ SEC-01: Borrower A cannot submit onboarding with Borrower B participant ID (BOLA/IDOR 403)
✓ SEC-01: Legitimate Borrower A onboarding succeeds and derives identity from session (200, participantId: 101)
```

---

### 4.2. `SEC-02` — Lender Onboarding Identity Spoofing & BigInt Serialization Crash

#### Root Cause
Similar to `SEC-01`, `src/app/api/v1/onboarding/lender/route.ts` accepted unauthenticated submissions and trusted `body.participantId`. Additionally, `LenderOnboardingService.completeLenderOnboarding` returned BigInt amounts (`plannedPlatformExposurePaise`, `certifiedNetWorthPaise`), causing `NextResponse.json({ ..., result })` to throw an unhandled `Do not know how to serialize a BigInt` error on valid submissions.

#### Remediation
- Applied `RBACGuard.assertParticipantAuthority(auth, 'LENDER', body.participantId)`.
- Replaced bare `NextResponse.json` with BigInt-safe serialization:
```typescript
const safeResult = JSON.parse(
  JSON.stringify({ ...result, participantId }, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
);
```

#### Verification Evidence
```
✓ SEC-02: Unauthenticated lender onboarding attempt is rejected (401)
✓ SEC-02: Lender A cannot submit onboarding for Lender B participant ID (BOLA/IDOR 403)
✓ SEC-02: Legitimate Lender A onboarding succeeds and derives identity from session (200, participantId: 201)
```

---

### 4.3. `SEC-03` — Consent Management Identity Spoofing (BOLA/IDOR)

#### Root Cause
In `src/app/api/v1/onboarding/consents/route.ts`:
```typescript
// VULNERABLE CODE (PRE-FIX)
const participantId = Number(body.participantId) || Number(auth.userId) || 1;
const action = body.action || 'GRANT';
```
Any caller could grant or revoke statutory DPDP consents for any participant ID without authentication.

#### Remediation
- Enforced `RBACGuard.assertParticipantAuthority(auth, undefined, body.participantId)`.
- Verified against the session identity. Anonymous requests return HTTP 401; cross-user tampering returns HTTP 403 with `BOLA_IDOR_VIOLATION`.

#### Verification Evidence
```
✓ SEC-03: Anonymous user cannot grant or withdraw consent (401)
✓ SEC-03: User A cannot withdraw or grant consent for User B (BOLA/IDOR 403)
✓ SEC-03: User A can grant and withdraw consent for their own identity (200)
```

---

### 4.4. `SEC-04` — Settlement Waiver & Execution Authorization Bypass

#### Root Cause
In `src/app/api/v1/servicing/loans/[id]/settlement/route.ts`:
1. `GENERATE_QUOTE`: Unauthenticated and borrower callers could pass arbitrary `waiverPaise` values (e.g., ₹50,000 waiver on an ₹88,000 loan), generating a binding settlement quote that compromised lender recovery.
2. `EXECUTE_SETTLEMENT`: A borrower could execute settlement payoff on a loan belonging to another borrower, bypassing tenant isolation.

#### Remediation
- Enforced `RBACGuard.requireAuthenticated(auth)`.
- Queried `loans.borrower_id` and verified borrower ownership via `RBACGuard.requireBorrowerOwnership(auth, loanBorrowerId)`.
- If caller is not operations staff (`!auth.isOperations`) and `waiverPaise > 0`, rejected immediately with HTTP 403 and error code `UNAUTHORIZED_WAIVER`.
- Enforced loan ownership on `EXECUTE_SETTLEMENT`.

#### Verification Evidence
```
✓ SEC-04: Anonymous user cannot generate a settlement quote (401)
✓ SEC-04: Borrower cannot generate quote for another borrower loan (BOLA/IDOR 403)
✓ SEC-04: Borrower cannot specify self-granted waiver in settlement quote (403 UNAUTHORIZED_WAIVER)
✓ SEC-04: Borrower can generate standard payoff quote with zero waiver (200, waiver: 0)
✓ SEC-04: Operations Maker/Admin can generate authorized quote with waiver (200, waiver: 10000)
✓ SEC-04: Borrower cannot execute settlement on another borrower loan (BOLA/IDOR 403)
```

---

### 4.5. `SEC-05` — Repayment Loan Ownership Check (Tenant Isolation)

#### Root Cause
In `src/app/api/v1/servicing/loans/[id]/repayments/route.ts`, only role type was checked (`assertFinancialMutationAllowed`). The endpoint failed to query the loan to ensure `loan.borrower_id === auth.userId`. Borrower A could submit repayments against Borrower B's loan.

#### Remediation
- Added database lookup to fetch `loans.borrower_id`.
- If `auth.role === 'BORROWER'`, enforced `RBACGuard.requireBorrowerOwnership(auth, loanBorrowerId)`, returning HTTP 403 `TENANT_ACCESS_DENIED` on any cross-tenant attempt.

#### Verification Evidence
```
✓ SEC-05: Borrower A cannot submit repayment against Borrower B loan (Tenant Isolation 403)
```

---

### 4.6. `SEC-06` — Development Persona Switch Privileged Role Escalation

#### Root Cause
In `src/app/api/role/switch/route.ts`:
When `ENABLE_DEV_PERSONA_SWITCH === 'true'`, any caller could pass `{ role: 'ADMIN' }` and receive a signed `ADMIN` session token without authenticating.

#### Remediation
- Restricted `/api/role/switch` strictly to unprivileged customer personas: `'BORROWER'` and `'LENDER'`.
- Any attempt to switch to privileged roles (`ADMIN`, `OPERATIONS`, `OPERATIONS_MAKER`, `OPERATIONS_CHECKER`, `COMPLIANCE`, `GRO`, `COLLECTIONS`) is rejected with HTTP 403 and error code `PRIVILEGED_ROLE_SWITCH_BLOCKED`.
- In staging and production environments (`APP_ENV !== 'development'`), the route remains fail-closed with `PERSONA_SWITCH_DISABLED` (HTTP 403).

#### Verification Evidence
```
✓ SEC-06: Persona switch endpoint rejects privileged ADMIN escalation (403 PRIVILEGED_ROLE_SWITCH_BLOCKED)
✓ SEC-06: Persona switch is completely disabled in staging & production environments (403 PERSONA_SWITCH_DISABLED)
```

---

### 4.7. `SEC-08` — Cross-Subdomain CSRF Protection Rejection

#### Root Cause
In `src/middleware.ts:169`:
```typescript
// VULNERABLE CODE (PRE-FIX)
if (new URL(origin).host !== host) {
  return NextResponse.json({ code: 'CSRF_ORIGIN_MISMATCH' }, { status: 403 });
}
```
When requests originated from marketing portal `https://www.bankscart.com` to the API at `app.bankscart.com`, `origin.host` (`www.bankscart.com`) did not match `host` (`app.bankscart.com`), triggering a false-positive CSRF rejection even though `www.bankscart.com` was listed in `CORS_ALLOWED_ORIGINS`.

#### Remediation
Updated middleware origin verification to honor trusted origins:
```typescript
const originHost = new URL(origin).host;
const allowedOrigins = getAllowedCorsOrigins(req);
const isOriginAllowed = originHost === host || allowedOrigins.has(origin);
if (!isOriginAllowed) {
  return NextResponse.json(
    { success: false, code: 'CSRF_ORIGIN_MISMATCH', error: 'Cross-origin cookie mutation rejected.', correlationId },
    { status: 403 }
  );
}
```

#### Verification Evidence
```
✓ SEC-08: Middleware rejects untrusted cross-origin cookie mutations (403 CSRF_ORIGIN_MISMATCH)
✓ SEC-08: Middleware allows trusted cross-subdomain origin from CORS_ALLOWED_ORIGINS (www.bankscart.com allowed)
```

---

### 4.8. `SEC-09` — Client-Controlled Audit Actor in Repayments

#### Root Cause
In `src/app/api/v1/servicing/loans/[id]/repayments/route.ts:27`:
```typescript
// VULNERABLE CODE (PRE-FIX)
const assignedActor = actorId || auth.userId || 'OPS_SERVICING_PORTAL';
```
A client could supply `{ actorId: 'SPOOFED_ICICI_TRUSTEE_OFFICER' }` in the request body, falsifying the audit actor in the servicing ledger.

#### Remediation
- Completely removed reliance on client-supplied `actorId`.
- Derived the audit actor authoritatively from verified session identity:
```typescript
const assignedActor =
  auth.role === 'BORROWER'
    ? `USER_BORROWER_${auth.userId}`
    : auth.isOperations
    ? `OPS_${auth.role}_${auth.userId}`
    : `USER_${auth.role}_${auth.userId}`;
```
- Recorded an immutable event in the PostgreSQL `audit_events` table linking `actor_id`, `actor_role`, and `details->>'allocatedBy'`.

#### Verification Evidence
```
✓ SEC-09: Client cannot spoof allocatedBy / actorId in repayment audit trail (derived authoritatively: USER_BORROWER_101)
```

---

### 4.9. `SEC-10` — CA UDIN Format Validation vs Verification Truthfulness

#### Root Cause
In `src/lib/onboarding/lender.ts:295`:
```sql
-- VULNERABLE CODE (PRE-FIX)
VALUES ($1, $2, 0, 0, $3, $4, CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END, ...)
```
When a lender passed an 18-character string matching the UDIN regex, the system stamped `ca_cert_verified_at = CURRENT_TIMESTAMP`, falsely claiming that the certificate was verified by ICAI rather than merely format-validated.

#### Remediation
- Set `ca_cert_verified_at = NULL` upon customer submission.
- Updated `exposure_verification_evidence` JSON to record:
```json
{
  "udinFormatValidated": true,
  "icaiAuthoritativeVerification": "PENDING_MAKER_CHECKER_VERIFICATION"
}
```
- Authoritative verification timestamp is only set when an Operations Checker confirms the certificate through the ICAI UDIN verification portal.

#### Verification Evidence
```
✓ SEC-10: Malformed UDIN is rejected at format validation layer (400 INVALID_UDIN)
✓ SEC-10: Valid UDIN records format validation without falsely claiming authoritative ICAI verification (ca_cert_verified_at: null, status: PENDING_MAKER_CHECKER_VERIFICATION)
```

---

### 4.10. `SEC-11` — Sensitive Session Token & Cookie Log Redaction

#### Root Cause
In `src/lib/security/env-validator.ts:172`:
The sanitization regex only targeted `ldc_session=[^;\s]+`. Any upcoming Bankscart cookie renames (e.g., `bankscart_session`, `bankscart_csrf`) or structured object log entries containing `sessionToken` or `csrf_token` would leak into log aggregators unredacted.

#### Remediation
Expanded `EnvironmentSecurityValidator.sanitizeForLog` to redact:
- String patterns: `ldc_session`, `bankscart_session`, `ldc_csrf`, `bankscart_csrf`.
- Object keys: any key containing `session`, `csrf`, `token`, `password`, `secret`, `cookie`.

#### Verification Evidence
```
✓ SEC-11: Redaction covers current and future Bankscart session tokens and cookies
✓ SEC-11: Object sanitization redacts session and token keys
```

---

### 4.11. `SEC-12` — Hardcoded TOTP Issuer String

#### Root Cause
In `src/lib/auth/totp.ts:53`:
`issuer = 'LenDenClub-Staging'` was hardcoded as a default parameter, causing authenticator apps to display the old brand name regardless of environment configuration.

#### Remediation
Updated `TotpMfa.buildOtpAuthUri` to prioritize `process.env.TOTP_ISSUER`:
```typescript
public static buildOtpAuthUri(email: string, secret: string, issuer?: string): string {
  const effectiveIssuer = issuer || process.env.TOTP_ISSUER || 'LenDenClub-Staging';
  const label = encodeURIComponent(`${effectiveIssuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(effectiveIssuer)}&algorithm=SHA1&digits=6&period=30`;
}
```
Verified that changing the issuer string does not alter HMAC computation or RFC 6238 mathematical compliance.

#### Verification Evidence
```
✓ SEC-12: TOTP auth URI respects TOTP_ISSUER environment override without breaking RFC 6238 math (LenDenClub-Staging -> Bankscart)
```

---

## 5. `SEC-07` — PHASE 16 EMAIL OTP ARCHITECTURAL BLUEPRINT

Per Phase 15 execution constraints, Email OTP is not implemented in this phase. The following blueprint specifies the target design, database schema, rate limiting, and provider contracts for Phase 16.

### 5.1. Target Workflow & Threat Model

```mermaid
sequenceDiagram
    autonumber
    actor User as Retail Customer (Borrower / Lender)
    participant Client as Web App (app.bankscart.com)
    participant API as Auth API (/api/v1/auth/otp/*)
    participant DB as PostgreSQL (auth_email_otps)
    participant Queue as Redis Rate Limiter / Outbox
    participant SES as Amazon SES / SendGrid SMTP

    User->>Client: Enters email for login / onboarding
    Client->>API: POST /api/v1/auth/otp/send { email, purpose: "LOGIN" }
    Note over API: Check rate limits (Max 3 OTPs / 10 mins per email / IP)
    API->>API: Generate cryptographically secure 6-digit numeric OTP
    API->>API: Compute HMAC-SHA256(OTP, SESSION_SECRET)
    API->>DB: INSERT into auth_email_otps (email, otp_hash, expires_at, purpose)
    API->>SES: Deliver transactional email with OTP (Template: Bankscart Verification)
    API-->>Client: HTTP 200 { success: true, expiresInSeconds: 600 }
    
    User->>Client: Enters 6-digit code
    Client->>API: POST /api/v1/auth/otp/verify { email, otp, purpose: "LOGIN" }
    API->>DB: SELECT * FROM auth_email_otps WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL
    alt OTP Expired or Exceeded Max Attempts (3)
        API-->>Client: HTTP 400 { error: "OTP_EXPIRED_OR_INVALID" }
    else Valid OTP & Timing-Safe Hash Match
        API->>DB: UPDATE auth_email_otps SET consumed_at = NOW() WHERE id = $1
        API->>API: Create signed session JWT / cookie
        API-->>Client: HTTP 200 { success: true, sessionToken, user }
    end
```

### 5.2. Proposed Database Migration (`018_email_otp_authentication.sql`)

```sql
CREATE TABLE IF NOT EXISTS auth_email_otps (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    otp_hash VARCHAR(64) NOT NULL, -- HMAC-SHA256 of OTP code
    purpose VARCHAR(50) NOT NULL CHECK (purpose IN ('LOGIN', 'REGISTRATION', 'PASSWORD_RESET', 'TRANSACTION_CONFIRMATION')),
    attempts_count INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE,
    ip_address VARCHAR(45) NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_auth_email_otps_lookup ON auth_email_otps(email, purpose) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_auth_email_otps_expiry ON auth_email_otps(expires_at) WHERE consumed_at IS NULL;
```

### 5.3. Key Security Invariants for Phase 16
1. **Never store raw OTPs:** Store only `crypto.createHmac('sha256', process.env.SESSION_SECRET).update(otp).digest('hex')`.
2. **Single-Use Invalidation:** Consumed OTPs are marked `consumed_at = CURRENT_TIMESTAMP` within the same database transaction.
3. **Strict Brute-Force Rate Limiting:** Maximum 3 verification attempts per OTP. On 3rd failed attempt, the OTP row is burned (`consumed_at = CURRENT_TIMESTAMP`).
4. **IP & Email Cooldown:** Minimum 60-second cooldown between resend requests; maximum 5 requests per hour per email/IP.

---

## 6. FINANCIAL LEDGER & REGULATORY INVARIANT AUDIT

Throughout all Phase 15 remediation work, existing financial and regulatory invariants were strictly monitored:

### 6.1. Double-Entry General Ledger Integrity
- Evaluated via `tests/financial/ledger.test.ts`.
- Invariant: `SUM(debits) === SUM(credits)` across all ledger journals.
- Result: **Zero unbalance.** All double-entry postings maintain mathematical balance.

### 6.2. Model A Marketplace Gating
- Evaluated via `tests/marketplace/marketplace.test.ts` and `tests/phase11-retail-marketplace.test.ts`.
- Invariant: No automated or algorithmic pooling of funds; individual lenders explicitly select discrete borrower loan slices.
- Result: **Strictly preserved.** Commitments require affirmative statutory risk acknowledgment under Paragraph 34 and Paragraph 46.

### 6.3. RBI NBFC-P2P Borrower Identity Disclosure Gating
- Evaluated via `tests/phase11.1.1-consent-identity-concurrency.test.ts` and `tests/phase11.1.2-independent-verification.test.ts`.
- Invariant: Paragraph 40(1)(i) disclosure requires affirmative borrower consent and an active investment commitment from the requesting lender.
- Result: **Strictly preserved.** Uncommitted lenders and unauthorized callers receive HTTP 403 with zero PII leakage.

---

## 7. AUTOMATED TEST SUITE EXECUTION SUMMARY

### 7.1. Phase 15 Security Test Suite Execution
```
=============================================================================
RUNNING PHASE 15 SECURITY BLOCKER VERIFICATION & REMEDIATION TESTS
=============================================================================
  ✓ SEC-01: Unauthenticated borrower onboarding attempt is rejected (401)
  ✓ SEC-01: Borrower A cannot submit onboarding with Borrower B participant ID (BOLA/IDOR 403)
  ✓ SEC-01: Legitimate Borrower A onboarding succeeds and derives identity from session
  ✓ SEC-02: Unauthenticated lender onboarding attempt is rejected (401)
  ✓ SEC-02: Lender A cannot submit onboarding for Lender B participant ID (BOLA/IDOR 403)
  ✓ SEC-02: Legitimate Lender A onboarding succeeds and derives identity from session
  ✓ SEC-03: Anonymous user cannot grant or withdraw consent (401)
  ✓ SEC-03: User A cannot withdraw or grant consent for User B (BOLA/IDOR 403)
  ✓ SEC-03: User A can grant and withdraw consent for their own identity
  ✓ SEC-04: Anonymous user cannot generate a settlement quote (401)
  ✓ SEC-04: Borrower cannot generate quote for another borrower loan (BOLA/IDOR 403)
  ✓ SEC-04: Borrower cannot specify self-granted waiver in settlement quote (403 UNAUTHORIZED_WAIVER)
  ✓ SEC-04: Borrower can generate standard payoff quote with zero waiver
  ✓ SEC-04: Operations Maker/Admin can generate authorized quote with waiver
  ✓ SEC-04: Borrower cannot execute settlement on another borrower loan (BOLA/IDOR 403)
  ✓ SEC-05: Borrower A cannot submit repayment against Borrower B loan (Tenant Isolation 403)
  ✓ SEC-09: Client cannot spoof allocatedBy / actorId in repayment audit trail
  ✓ SEC-06: Persona switch endpoint rejects privileged ADMIN escalation (403)
  ✓ SEC-06: Persona switch is completely disabled in staging & production environments (403)
  ✓ SEC-08: Middleware rejects untrusted cross-origin cookie mutations (403 CSRF_ORIGIN_MISMATCH)
  ✓ SEC-08: Middleware allows trusted cross-subdomain origin from CORS_ALLOWED_ORIGINS
  ✓ SEC-10: Malformed UDIN is rejected at format validation layer
  ✓ SEC-10: Valid UDIN records format validation without falsely claiming authoritative ICAI verification
  ✓ SEC-11: Redaction covers current and future Bankscart session tokens and cookies
  ✓ SEC-11: Object sanitization redacts session and token keys
  ✓ SEC-12: TOTP auth URI respects TOTP_ISSUER environment override without breaking RFC 6238 math

=============================================================================
PHASE 15 SECURITY TEST RESULTS: 26 Passed, 0 Failed
=============================================================================
```

### 7.2. Full Master Test Suite Runner Summary (`tests/run-all-tests.ts`)
```
=============================================================================
TEST SUMMARY RESULTS
=============================================================================
Total Assertions Passed: 1215
Total Assertions Failed: 0
Execution Duration:      9783 ms

ALL PHASE 3, 4, 5 & 6 AUTOMATED TESTS PASSED CLEANLY (100% SUCCESS)!
```

---

## 8. REMAINING BLOCKERS & READINESS SIGN-OFF

### Remaining Security Blockers
- **Zero security blockers remaining.** All eleven confirmed vulnerabilities (`SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`, `SEC-05`, `SEC-06`, `SEC-08`, `SEC-09`, `SEC-10`, `SEC-11`, `SEC-12`) are resolved and validated with automated regression coverage.

### Readiness for Subsequent Phases
1. **Phase 16 (Email OTP & Production Authentication):** Fully unblocked. Architectural specification and schema migration blueprint completed.
2. **Customer Onboarding Redesign:** Fully unblocked. All onboarding endpoints now enforce server-side session identity and fail closed.
3. **Portal & Brand Migration (Bankscart):** Fully unblocked. Middleware and log sanitizers now natively support `www.bankscart.com`, `app.bankscart.com`, and `bankscart_session` tokens.
