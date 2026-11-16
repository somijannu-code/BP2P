# Security & DevSecOps Audit

**Audit Date:** November 2026  
**Scope:** `lendenclub-p2p-platform`, `apache-fineract-backend`, `apache-fineract-webapp`  
**Classification:** Critical Security Vulnerability Assessment  
**Compliance Standards:** RBI Master Direction on Information Technology Governance, Risk, Controls and Assurance Practices (2023), Aadhaar Act (UIDAI Compliance), DPDP Act 2023, OWASP Top 10 API Security Risks (2023)

---

## 1. Executive Summary

A comprehensive DevSecOps and vulnerability assessment was performed across the P2P application repositories. The current Next.js prototype demonstrates severe architectural vulnerabilities that would fail any institutional VAPT (Vulnerability Assessment and Penetration Testing) or RBI IT audit.

The most severe security findings include:
- **Zero Authentication on Public API Endpoints:** Every `/api/*` route handler processes financial and profile mutations without verifying a JWT, session token, or API key.
- **Unencrypted PII & Aadhaar Act Non-Compliance:** Plaintext storage of 12-digit Aadhaar numbers and PAN strings in SQLite violates Section 29 of the Aadhaar Act and RBI KYC directions.
- **Missing API Rate Limiting:** No protection against brute-force attacks on PINs, OTPs, or financial transaction flooding.
- **Absence of Tamper-Evident Audit Trails:** Critical events (KYC approval, investment execution, loan restructuring) produce no cryptographic or immutable audit log entries.

---

## 2. Vulnerability Severity Matrix

| ID | Vulnerability Finding | OWASP / RBI Category | Severity | Current Status |
|:---|:---|:---|:---:|:---:|
| **SEC-01** | Missing Authentication & Authorization on API Handlers | OWASP API1:2023 (BOLA) / API2:2023 | **CRITICAL** | Confirmed |
| **SEC-02** | Plaintext PII & Aadhaar Number Storage | DPDP Act 2023 / UIDAI Sec 29 | **CRITICAL** | Confirmed |
| **SEC-03** | Insecure PIN / Credential Storage & Client-Side Verification | OWASP API2:2023 (Broken Auth) | **HIGH** | Confirmed |
| **SEC-04** | Missing Rate Limiting & Denial-of-Service Protection | OWASP API4:2023 (Unrestricted Resource Consumption) | **HIGH** | Confirmed |
| **SEC-05** | Lack of Input Sanitization & Payload Validation | OWASP API3:2023 (Broken Object Property Level Auth) | **HIGH** | Confirmed |
| **SEC-06** | Permissive CORS & Missing Security Headers | RBI Cyber Security Framework | **MEDIUM** | Confirmed |
| **SEC-07** | Absence of Immutable Financial Audit Logging | RBI IT Governance Directions 2023 | **HIGH** | Confirmed |

---

## 3. Detailed Vulnerability Analyses

### 3.1 SEC-01: Missing Authentication & Broken Object Level Authorization (BOLA)
#### Observation
In `src/app/api/invest/route.ts`:
```typescript
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { lender_id, loan_id, amount } = body;
  // Code executes SQL directly using lender_id supplied in body without verifying caller identity!
  db.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(amount, lender_id);
}
```
#### Impact
Any malicious actor can send an HTTP POST with `{ "lender_id": 1, "loan_id": 5, "amount": 50000 }` to arbitrarily drain any user's balance and allocate funds to arbitrary loans without possession of user credentials or active session cookies.
#### Remediation
1. Implement stateless JWT / JOSE token verification via Next.js middleware.
2. Extract user identity strictly from the cryptographically verified token claims (`req.auth.userId`), never from untrusted request body parameters.
3. Apply Role-Based Access Control (RBAC): `LENDER`, `BORROWER`, `ADMIN`, `COMPLIANCE_OFFICER`.

---

### 3.2 SEC-02: Plaintext PII & Aadhaar Act Non-Compliance
#### Observation
In `src/lib/db.ts` and `src/app/api/borrow/route.ts`, applicant PAN and Aadhaar numbers are accepted and stored directly in database columns:
```sql
CREATE TABLE IF NOT EXISTS borrowers (
  ...
  pan_number TEXT,
  aadhaar_number TEXT,
  bank_account TEXT
);
```
#### Impact
- Under UIDAI Circulars and Section 29 of the Aadhaar Act, **no entity other than an authorized Aadhaar Vault agency may store raw 12-digit Aadhaar numbers**. Storing unmasked Aadhaar numbers carries criminal penalties of up to 3 years imprisonment and hefty financial fines.
- Storing unencrypted bank account numbers and PAN numbers violates the Digital Personal Data Protection (DPDP) Act 2023 and RBI Cyber Security Guidelines.
#### Remediation
1. **Aadhaar Masking:** Only the last 4 digits of Aadhaar may be stored in operational databases (`XXXX-XXXX-1234`).
2. **Reference Tokenization:** For full Aadhaar eKYC, store only the UIDAI transaction reference token (`ref_id`) and Digilocker XML hash.
3. **Envelope Encryption for PAN and Bank Account Numbers:** Use AES-256-GCM encryption with keys managed in AWS KMS / HashiCorp Vault. Store only blind index hashes (HMAC-SHA256) for exact-match database queries.

---

### 3.3 SEC-03: Insecure PIN & Password Management
#### Observation
The frontend prototype incorporates a quick PIN lock screen. In `src/app/page.tsx` and related state stores, PINs are evaluated in client state (`pin === '1234'`) or stored in plain SQLite columns without salted password hashing.
#### Impact
Anyone with local browser inspection or database file access can recover user credentials instantly.
#### Remediation
1. Enforce **Argon2id** (or PBKDF2 with $\ge 600,000$ iterations) for all user PINs and passwords.
2. Implement server-side account lockout after 5 consecutive failed PIN attempts (with progressive time delay exponential backoff).
3. Send security alert webhooks (SMS/Email) upon account lockouts.

---

### 3.4 SEC-04: Missing Rate Limiting & Resource Quotas
#### Observation
The Next.js application has no rate-limiting middleware or token bucket integration.
#### Impact
The API is susceptible to:
- OTP flooding attacks on mobile verification endpoints, incurring massive SMS provider costs.
- Distributed DoS attacks exhausting server CPU during cryptographic operations.
- Automated scraping of the borrower marketplace.
#### Remediation
Deploy Redis-backed sliding-window rate limiting (`upstash/ratelimit` or Redis Lua scripts):
- Public Auth / OTP Endpoints: 3 requests / minute / IP.
- Financial Transaction Endpoints (`/api/invest`, `/api/repay`): 10 requests / minute / authenticated user.
- Marketplace Query Endpoints: 60 requests / minute / user.

---

### 3.5 SEC-05: Missing Payload Validation & Type Safety
#### Observation
Route handlers directly destructure `await req.json()` without schema validation:
```typescript
const { amount, tenure, purpose } = await req.json();
```
#### Impact
Negative amounts, NaN values, string injections, and oversized payloads bypass validation and corrupt downstream logic.
#### Remediation
Mandate **Zod** schema validation for all API inputs:
```typescript
const InvestSchema = z.object({
  loan_id: z.string().uuid(),
  amount_in_paise: z.number().int().positive().max(5000000), // Max ₹50,000 per borrower cap
  idempotency_key: z.string().uuid(),
});
```

---

### 3.6 SEC-06: Missing Security Headers & Strict CORS
#### Observation
`next.config.js` lacks standard defensive HTTP response headers.
#### Remediation
Configure mandatory HTTP security headers in `next.config.js`:
```javascript
const securityHeaders = [
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-XSS-Protection', value: '1; mode=block' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https:;" },
];
```

---

## 4. Secure Development Lifecycle (SDLC) Baseline

To ensure enterprise-grade security throughout development:
1. **Automated SAST & Secret Scanning:** Enforce Git pre-commit hooks preventing any commit containing AWS keys, private certificates, or plain database passwords.
2. **CodeRabbit Security Analysis:** Run automated CodeRabbit PR audits targeting OWASP API security issues.
3. **Database Audit Trails:** Every insert/update on loan and financial tables must log:
   - `actor_id`
   - `action_type`
   - `ip_address`
   - `user_agent`
   - `previous_state_hash`
   - `new_state_hash`
   - `timestamp`
