# Systems Integration Architecture & Contract Specification

**Document Reference:** `docs/architecture/phase-2/INTEGRATION_ARCHITECTURE.md`  
**Classification:** Enterprise Middleware, Integration Patterns & Reliability Engineering  
**Governing Standard:** RBI Master Direction on Information Technology Governance (2023)  
**Design Mandate:** Provider-Agnostic Contracts; Zero-Trust Webhook Ingestion; Distributed Idempotency

---

## 1. Enterprise Integration Patterns

The platform implements six foundational enterprise integration patterns to insulate core business workflows from third-party vendor volatility:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       ENTERPRISE INTEGRATION PATTERNS                       │
├─────────────────────┬───────────────────────────┬───────────────────────────┤
│ 1. Transactional    │ 2. Distributed            │ 3. Circuit Breaker        │
│    Outbox Pattern   │    Idempotency Guard      │    Isolation              │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ - Atomic DB write of│ - Unique UUIDv4 key       │ - Prevents thread pool    │
│   business state &  │ - Prevents duplicate      │   exhaustion on vendor    │
│   event payload     │   debits / disbursements  │   outages                 │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ 4. Provider-Agnostic│ 5. Dead-Letter Queue      │ 6. Cryptographic Webhook  │
│    Adapters         │    (DLQ) Retries          │    Verification           │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ - Swap Digio/Leegali│ - Exponential backoff with│ - HMAC-SHA256 verification│
│   without changing  │   jitter for temporary    │ - Replay attack prevention│
│   core code         │   vendor timeouts         │   via timestamp bounds    │
└─────────────────────┴───────────────────────────┴───────────────────────────┘
```

---

## 2. Distributed Idempotency Specification

### 2.1 The Idempotency Protocol
Every mutating API request (e.g., `/api/invest`, `/api/disburse`, `/api/repay`) must supply an `X-Idempotency-Key` header (UUIDv4).

```mermaid
flowchart TD
    ClientReq["Incoming HTTP Request<br/>Headers: X-Idempotency-Key: uuidv4"] --> IdempCheck{"Key Exists in Redis?"}
    
    IdempCheck -->|YES: Status == COMPLETED| ReturnCached["Return Cached HTTP Response<br/>(Zero re-execution)"]
    IdempCheck -->|YES: Status == IN_FLIGHT| ReturnConflict["Return HTTP 409 Conflict<br/>('Transaction currently processing')"]
    
    IdempCheck -->|NO| LockKey["Set Redis Key (Status: IN_FLIGHT, TTL: 60s)"]
    LockKey --> Execute["Execute Core Financial Logic (PostgreSQL ACID Tx)"]
    Execute --> Success{"Execution Succeeded?"}
    
    Success -->|YES| CacheResp["Set Redis Key (Status: COMPLETED, Response, TTL: 24h)<br/>Write to PostgreSQL idempotency_keys"]
    CacheResp --> ReturnSuccess["Return HTTP 200/201 Response"]
    
    Success -->|NO / Exception| ClearKey["Delete Redis Key (Allow immediate retry)"]
    ClearKey --> ReturnError["Return Error Response"]
```

---

## 3. Cryptographic Webhook Security Invariants

All webhooks received from Bank Trustees, Payment Gateways, and eSign Service Providers must pass through the **Webhook Security Interceptor** before triggering any domain state transition:

1. **HMAC-SHA256 Signature Verification:**
   The raw HTTP request body is hashed using the vendor-specific shared secret key:
   $$\text{ComputedSignature} = \text{HMAC-SHA256}(\text{RawRequestBody}, \text{SecretKey})$$
   Compared against the incoming signature header using **Constant-Time Comparison** (`crypto.timingSafeEqual`) to prevent timing side-channel attacks.
2. **Replay Attack Defense:**
   The webhook payload must include an ISO 8601 UTC timestamp. The gateway rejects any webhook where $|\text{CurrentTime} - \text{WebhookTimestamp}| > 300\text{ seconds}$ (5 minutes).
3. **IP Whitelisting & Mutual TLS:**
   Production webhooks from the Bank Trustee must originate from pre-registered, whitelisted IP CIDR blocks and negotiate through a dedicated mTLS tunnel.

---

## 4. Provider-Agnostic Interface Contracts

Core business services interact with external infrastructure strictly through abstract TypeScript interface contracts.

### 4.1 Trustee Escrow Service Contract (`src/contracts/trustee-escrow.contract.ts`)
```typescript
export interface TrusteeEscrowService {
  /** Create segregated virtual account for participant */
  createVirtualAccount(
    participantId: string, 
    poolType: 'ESCROW_1_LENDER' | 'ESCROW_2_BORROWER'
  ): Promise<Result<VirtualAccountDetails, EscrowError>>;

  /** Atomic instruction to disburse loan funds from Escrow 1 */
  executeDisbursement(
    idempotencyKey: string,
    loanId: string,
    borrowerBankDetails: BankAccountDetails,
    netDisbursementPaise: bigint
  ): Promise<Result<DisbursementConfirmation, EscrowError>>;

  /** Pro-rata distribution of realized EMI funds from Escrow 2 */
  executeBatchDistribution(
    idempotencyKey: string,
    repaymentId: string,
    allocations: Array<{ lenderBankDetails: BankAccountDetails; amountPaise: bigint }>
  ): Promise<Result<DistributionConfirmation, EscrowError>>;

  /** Query statement for daily 3-way reconciliation */
  fetchDailyStatement(
    escrowType: 'ESCROW_1' | 'ESCROW_2', 
    date: Date
  ): Promise<Result<DailyBankStatement, EscrowError>>;
}
```

### 4.2 Credit Bureau Service Contract (`src/contracts/credit-bureau.contract.ts`)
```typescript
export interface CreditBureauService {
  /** Synchronous pull of consumer credit history */
  pullCreditReport(
    consentId: string,
    applicantData: BureauApplicantPayload
  ): Promise<Result<BureauCreditReport, BureauError>>;

  /** Generate standardized monthly TUDF file */
  generateMonthlyTUDFBatch(
    month: number, 
    year: number
  ): Promise<Result<TUDFBatchPayload, BureauError>>;
}
```

---

## 5. Resilience: Circuit Breakers & Dead-Letter Queues (DLQ)

```mermaid
flowchart LR
    JobQueue["BullMQ Active Queue<br/>(e.g., Send SMS / Generate PDF)"] --> Worker["Task Worker"]
    Worker --> Breaker{"Circuit Breaker<br/>State"}
    
    Breaker -->|CLOSED| VendorAPI["Call External Vendor API"]
    VendorAPI -->|Success| Complete["Acknowledge Job (Done)"]
    VendorAPI -->|Timeout / 5xx| Retry{"Attempts < 5?"}
    
    Retry -->|YES| Backoff["Exponential Backoff with Jitter<br/>(Retry after 2s, 4s, 8s, 16s)"]
    Backoff --> JobQueue
    
    Retry -->|NO (5 Failures)| DLQ["Route to Dead-Letter Queue (DLQ)<br/>Alert Operations via Slack/PagerDuty"]
    
    Breaker -->|OPEN (50% Outages)| FastFail["Fast-Fail: Reject Immediately<br/>(Protect internal threads)"]
    FastFail --> Backoff
```
