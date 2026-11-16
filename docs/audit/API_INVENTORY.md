# API Route Inventory & Contract Audit
## Indian P2P Lending Platform — Phase 1 Technical Audit

---

### 1. Retail Platform API Endpoints (`lendenclub-p2p-platform`)

All endpoints are hosted under Next.js 14 App Router route handlers (`/api/*`).

| Endpoint | HTTP Method | Request Payload | Response Schema | Auth Required? | Input Validation Status | Idempotent? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`/api/state`** | `GET` | None | `{ success, user, wallet, fmppInvestments, marketplaceLoans, transactions }` | ❌ None (Open) | None required | ✅ Yes |
| **`/api/role/switch`** | `POST` | `{ role: 'LENDER' \| 'BORROWER' }` | `{ success, user }` | ❌ None | Basic enum check | ⚠️ No key |
| **`/api/escrow/deposit`** | `POST` | `{ amount: number, paymentMethod: string }` | `{ success, wallet }` | ❌ None | Checks `amount > 0` | ❌ Not enforced |
| **`/api/escrow/withdraw`** | `POST` | `{ amount: number }` | `{ success, wallet }` | ❌ None | Checks `amount <= balance` | ❌ Not enforced |
| **`/api/fmpp/invest`** | `POST` | `{ amount, tenureMonths, targetIrr }` | `{ success, investment, wallet }` | ❌ None | Min amount ₹500, balance check | ❌ Not enforced |
| **`/api/marketplace/fund`**| `POST` | `{ loanId: string, amount: number }` | `{ success, loan, wallet }` | ❌ None | Min amount ₹100, remaining check | ❌ Not enforced |
| **`/api/borrower/apply`** | `POST` | `{ purpose, amount, tenureMonths }` | `{ success, loan }` | ❌ None | Bounds check (₹10K – ₹500K) | ❌ Not enforced |
| **`/api/simulate/monthly-cycle`**| `POST` | None | `{ success, result, wallet, transactions }` | ❌ None | None | ❌ State mutating |
| **`/api/kyc/verify`** | `POST` | `{ pan, bankAccount, bankIfsc, nomineeName }` | `{ success, user }` | ❌ None | Basic field presence | ⚠️ Mutating |
| **`/api/pin`** | `POST` | `{ action: 'LOCK' \| 'UNLOCK', pin: string }` | `{ success, isLocked }` | ❌ None | Compares PIN to `1234` | ⚠️ No lockout |

---

### 2. Critical Vulnerability & Gap Findings

#### Finding 1: Unauthenticated Backend Route Handlers
* **Severity:** **CRITICAL**
* **Finding:** None of the 10 API routes check for an Authorization header (`Bearer <jwt>`), session cookie, or API key.
* **Impact:** Anyone on the local network (or internet if exposed) can send a POST request to `/api/escrow/deposit` or `/api/escrow/withdraw` and manipulate the database balance directly.
* **Remediation:** Implement Next.js Middleware (`middleware.ts`) enforcing signed JWT session tokens or HMAC request signatures across all `/api/*` routes.

#### Finding 2: Lack of Idempotency Keys on Financial Operations
* **Severity:** **HIGH**
* **Finding:** Endpoints `/api/escrow/deposit`, `/api/escrow/withdraw`, `/api/fmpp/invest`, and `/api/marketplace/fund` execute financial state changes without checking an `Idempotency-Key` header.
* **Impact:** If a mobile network retry occurs or a user double-clicks "Confirm", the transaction is executed twice, deducting or adding funds multiple times.
* **Remediation:** Require an `Idempotency-Key: UUID` header on all mutating financial endpoints, storing completed keys with cached responses in Redis for 24 hours.

#### Finding 3: Missing Schema Validation Framework
* **Severity:** **MEDIUM**
* **Finding:** Request bodies are manually destructured (e.g. `const { amount } = await req.json()`) without declarative schema validation.
* **Impact:** Unexpected JSON shapes, negative numbers, or non-numeric types can slip past checks and cause unhandled runtime exceptions.
* **Remediation:** Adopt **Zod** schema validation across all route handlers.

---

### 3. Upstream Apache Fineract API Integration

Apache Fineract provides over 150 enterprise REST API endpoints. The following endpoints represent the authoritative synchronization targets for our platform:

| Fineract Endpoint | Method | Role in Indian P2P Lending Platform |
| :--- | :--- | :--- |
| **`/fineract-provider/api/v1/authentication`** | `POST` | Authenticates staff, agents, and service-to-service service accounts with tenant isolation (`default`). |
| **`/fineract-provider/api/v1/clients`** | `GET/POST`| Authoritative registry of retail lenders and borrowers with statutory identifiers (PAN, Aadhaar). |
| **`/fineract-provider/api/v1/savingsaccounts`** | `GET/POST`| Models the dual-escrow bank accounts (Lender Escrow and Borrower Escrow) with interest accruals. |
| **`/fineract-provider/api/v1/loans`** | `GET/POST`| Creates authoritative loan contracts with reducing-balance schedules and disbursement approvals. |
| **`/fineract-provider/api/v1/loans/{id}/transactions?command=repayment`** | `POST` | Records borrower EMI repayments, triggering automated interest and principal amortization. |
| **`/fineract-provider/api/v1/journalentries`** | `GET/POST`| Records balanced double-entry General Ledger postings for financial auditability. |

---

### 4. Proposed Production API Contract Specification

All retail APIs in Phase 2 will adhere to standard RFC 7807 problem details and strict request/response envelopes:

```json
// Standard Success Envelope
{
  "success": true,
  "data": { ... },
  "meta": {
    "timestamp": "2026-11-16T07:15:00.000Z",
    "requestId": "req_8812903"
  }
}

// Standard Error Envelope (RFC 7807 Compliant)
{
  "success": false,
  "error": {
    "code": "EXPOSURE_CAP_EXCEEDED",
    "message": "Allocation exceeds RBI single borrower limit of ₹50,000.",
    "field": "amount",
    "details": {
      "currentExposure": 45000,
      "requestedAmount": 10000,
      "maxAllowed": 50000
    }
  }
}
```
