# Provider-Agnostic External Integration Specification

**Document Reference:** `docs/product-spec/phase-2/INTEGRATION_REQUIREMENTS.md`  
**Classification:** Enterprise Systems Integration & Partner Architecture  
**Governing Standard:** RBI Master Direction on Information Technology Governance (2023), DPDP Act 2023, Aadhaar Act Section 29  
**Design Mandate:** Provider-Agnostic Contracts; Circuit-Breaker Resilience; India-Hosted Infrastructure; Strict Webhook Verification

---

## 1. External Integration Topology

The platform integrates with 11 categories of specialized external fintech and regulatory infrastructure:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       EXTERNAL INTEGRATION ECOSYSTEM                        │
├─────────────────────┬───────────────────────────┬───────────────────────────┤
│ 1. Identity & KYC   │ 2. Credit Bureau (CIC)    │ 3. Banking & Escrow       │
│ - Digilocker XML    │ - CIBIL, Experian, CRIF,  │ - Bank Trustee Escrow API │
│ - NSDL PAN API      │   Equifax APIs            │ - Penny Drop Verification │
│ - UIDAI Masked AUA  │ - Monthly TUDF batch feed │ - Account Aggregator (AA) │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ 4. eSign & Docs     │ 5. Payment Rails          │ 6. Core Services          │
│ - Digio / Leegality │ - NPCI eNACH API          │ - DLT SMS (Gupshup)       │
│   (Aadhaar OTP ESP) │ - UPI AutoPay 2.0         │ - Telephony & CRM dialer  │
│ - S3-compatible     │ - NetBanking / NEFT       │ - AML / Hunter Fraud      │
│   Encrypted Storage │   Inflow Webhooks         │ - Apache Fineract Core    │
└─────────────────────┴───────────────────────────┴───────────────────────────┘
```

---

## 2. Integration Specifications by Category

### 2.1 Identity & KYC Verification (Digilocker & NSDL)
- **Business Purpose:** Authenticate borrower and lender legal identity; extract name, DOB, and masked Aadhaar; validate PAN status.
- **Required Data:** Mobile number, 10-digit PAN, Digilocker OAuth authorization code.
- **Consent:** Explicit electronic consent checkpoint with timestamp and user IP.
- **Authentication:** OAuth 2.0 mTLS + API Key with HMAC signature.
- **Security Invariant:** Under Section 29 of the Aadhaar Act, raw 12-digit Aadhaar numbers must **never** be stored in operational databases. Only the last 4 digits (`XXXX-XXXX-1234`) and the Digilocker transaction reference token are retained.
- **Failure Conditions & Fallback:** If Digilocker API times out ($> 10\text{s}$), prompt user to retry or switch to offline XML upload; if NSDL API is unavailable, route application to `PENDING_PAN_VERIFICATION` queue.

---

### 2.2 Credit Information Companies (CIBIL / Experian / CRIF / Equifax)
- **Business Purpose:** Query consumer and commercial credit scores, active tradelines, and 36-month delinquency history for underwriting.
- **Required Data:** Legal Name, PAN, DOB, Gender, Mobile, Address.
- **Consent:** Explicit, non-preselected consent checkbox stating statutory purpose under CICRA 2005.
- **Data Exchange:** Synchronous JSON/XML REST query for instant scoring; batch SFTP/mTLS upload for monthly TUDF reporting.
- **Failure Handling:** If primary CIC provider times out, fail over to secondary contracted CIC provider. If all bureau APIs fail, hold loan application in `BUREAU_PENDING` state; never auto-approve without verified bureau data.

---

### 2.3 Bank Account Verification & Account Aggregator (AA)
- **Business Purpose:** Penny-drop validation of account ownership and automated retrieval of 6-month banking cash flows.
- **Data Exchanged:** Account Number, IFSC, Mobile; AA Consent Artifact.
- **Verification Rule:** Registered bank account name must match verified PAN name ($\ge 85\%$ Levenshtein match score).
- **Vendor Selection:** Cashfree / Razorpay / Setu / Finvu (RBI-licensed NBFC-AA partners).

---

### 2.4 Legal Document Generation & Aadhaar OTP eSign
- **Business Purpose:** Execute legally enforceable multiparty loan agreements and KFS documents compliant with the Information Technology Act, 2000.
- **Required Data:** Assembled PDF/A document, Signer Name, Signer Mobile, Coordinates for Signature Placement.
- **Authentication:** Server-to-server API Key + RSA-SHA256 signature.
- **Expected Callbacks:** Webhook upon completion containing document ID, cryptographic audit trail, and signed PDF payload.
- **Vendor Criteria:** Licensed eSign Service Provider (ESP) partnering with CDAC / NSDL (e.g., Digio, Leegality).

---

### 2.5 Bank-Promoted Trustee Escrow API
- **Business Purpose:** Orchestrate fund routing between Escrow 1 (Lender Pool) and Escrow 2 (Borrower Pool), execute disbursements, and receive repayment webhooks.
- **Protocol:** High-security REST API over dedicated VPN / mTLS tunnel with IP whitelisting.
- **Operations:**
  - `CreateVirtualAccount(participant_id, escrow_type)`
  - `InitiateDisbursement(loan_id, borrower_bank_details, amount_paise)`
  - `QueryTransactionStatus(client_reference_id)`
  - `FetchDailyAccountStatement(escrow_account_id, date)`
- **Webhook Security:** Webhook payloads must include an `X-Signature-SHA256` header signed using the Trustee's shared secret. The P2P Gateway verifies the HMAC before processing.
- **Idempotency Mandate:** Every outbound instruction must carry a persistent, unique UUIDv4 `Idempotency-Key`.

---

### 2.6 NPCI eNACH & UPI AutoPay 2.0 Rails
- **Business Purpose:** Automated monthly EMI debits from borrower bank accounts.
- **Data Exchanged:** Mandate ID, Account Number, IFSC, Maximum Debit Cap (e.g., $2\times$ EMI), Expiry Date.
- **Lifecycle:**
  - Authentication via NetBanking / Debit Card OTP.
  - Daily presentation batch submitted at 04:00 IST on due date.
  - Return / settlement clearing webhook received at T+1.
- **Failure Handling:** If debit bounces, capture standardized NPCI reason code (e.g., `AC01` Insufficient Funds, `AC04` Account Closed); automatically schedule re-presentation and notify borrower.

---

### 2.7 Communications (DLT SMS & Secure Email)
- **Business Purpose:** Transmit transactional OTPs, payment reminders, and statutory disclosures.
- **Regulatory Rule:** All SMS headers, templates, and content must be pre-registered on Indian Telecom Regulatory Authority (TRAI) Distributed Ledger Technology (DLT) portals.
- **Email Security:** Outbound emails must strictly sign with SPF, DKIM (2048-bit), and DMARC (`p=reject`) policies to prevent phishing.

---

### 2.8 India-Hosted Encrypted Object Storage
- **Business Purpose:** Store eSigned loan agreements, Aadhaar XML hashes, and CA Net Worth certificates.
- **Compliance Requirement:** 100% data residency within Indian geographic borders (AWS Mumbai `ap-south-1` or Cloudflare R2 India).
- **Encryption:** Server-side encryption using customer-managed keys (SSE-KMS) with AES-256. Strict private bucket policies with time-limited presigned URLs (TTL $\le 15$ minutes).

---

## 3. Resilience, Circuit Breakers & Webhook Contract

### 3.1 Circuit Breaker Architecture
To prevent cascade failures when an external provider experiences outages:
- Every external adapter is wrapped with a circuit breaker (e.g., Opossum / Resilience4j):
  - Error Threshold: 50% failures over 10 consecutive requests.
  - Open State: 30 seconds before attempting half-open probe.
  - Graceful Fallback: Returns typed error (`ERR_SERVICE_TEMPORARILY_UNAVAILABLE`), records metric in Prometheus, and queues async retries where appropriate.

### 3.2 Standard Webhook Ingestion Contract
```typescript
export interface ExternalWebhookPayload<T> {
  eventId: string;           // Unique vendor event ID (for deduplication)
  timestamp: string;         // ISO 8601 UTC timestamp
  eventType: string;         // e.g., 'ESCROW.DISBURSEMENT.CONFIRMED'
  signature: string;         // HMAC-SHA256 signature
  data: T;                   // Typed event details
}
```
All incoming webhooks pass through an idempotency interceptor. If `eventId` has already been processed within 7 days, the server returns `HTTP 200 OK` immediately without re-executing business logic.
