# Idempotency Guards & Transactional Outbox Pattern
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  

---

## 1. Idempotency Architecture (`src/lib/infra/idempotency.ts`)

In fintech applications, network timeouts, duplicate client taps, and automated webhook retries can cause catastrophic duplicate charges or duplicate loan disbursements.

The platform enforces **strict end-to-end idempotency** for all mutating endpoints (`POST`, `PUT`, `PATCH`) using the HTTP header `X-Idempotency-Key`.

### Idempotency Key Lifecycle
```mermaid
sequenceDiagram
    autonumber
    actor Client
    participant Gateway as Next.js API / BFF
    participant DB as PostgreSQL (idempotency_keys)
    participant Core as Ledger / Subledger Core

    Client->>Gateway: POST /api/invest (X-Idempotency-Key: idemp_123)
    Gateway->>DB: Check key & hash in idempotency_keys
    alt Key Not Found
        Gateway->>DB: Insert key with locked_until (Lock Acquired)
        Gateway->>Core: Process Investment & Post Ledger
        Core-->>Gateway: Result (HTTP 200, allocationId: 42)
        Gateway->>DB: Update key with status=200 & response_body
        Gateway-->>Client: HTTP 200 (Fresh Result)
    else Key Exists with Matching Hash & Completed Response
        DB-->>Gateway: Return cached response_status (200) & response_body
        Gateway-->>Client: HTTP 200 (Cached Idempotent Replay)
    else Key Exists but Request Hash Differs
        DB-->>Gateway: Payload mismatch detected!
        Gateway-->>Client: HTTP 409 Conflict (Payload mismatch for reused key)
    else Key Exists and Currently In-Flight (Locked)
        Gateway-->>Client: HTTP 429 / 503 (Concurrent request in progress)
    end
```

### Key Security Invariants:
1. **Payload Hash Verification:**
   The request payload is canonicalized and hashed via SHA-256 (`request_hash`). If an attacker or buggy client reuses an idempotency key with a **different payload**, the system immediately rejects the call with an **HTTP 409 Conflict** error (`Idempotency Conflict: Key reused with different request payload`).
2. **24-Hour Cache Window:**
   Once completed, responses are cached for 24 hours. Replay requests receive the exact historical response payload without re-executing ledger operations.
3. **Lock Expiration:**
   In-flight locks expire after 30 seconds (`locked_until`), ensuring that if a backend node crashes mid-execution, the client can retry safely.

---

## 2. Transactional Outbox Pattern (`src/lib/infra/outbox.ts`)

### The Problem: Dual-Write Hazard
When an allocation is funded or an EMI is collected, two actions must happen:
1. Write financial changes to PostgreSQL (ACID transaction).
2. Publish an event to Redis / Apache Fineract / Notification Service (external network call).

If the database commits but the network call to Fineract or Redis fails, the system becomes inconsistent. Conversely, if the message is published but the database transaction rolls back, external systems act on phantom data.

### The Solution: Transactional Outbox
Instead of making external network calls inside the transaction, the event is saved to the `transactional_outbox` table **inside the same database transaction**:

```sql
INSERT INTO transactional_outbox (
    event_id, event_type, aggregate_type, aggregate_id, payload, status
) VALUES (
    $1, $2, $3, $4, $5, 'PENDING'
);
```

### Event Processing & Dispatch Flow
1. **Atomic Write:** The business entities (e.g. `loans`, `loan_allocations`) and the outbox event are committed in a single atomic PostgreSQL transaction.
2. **Polling / CDC Dispatcher:** A background worker fetches rows where `status = 'PENDING'` ordered by `created_at ASC`.
3. **External Dispatch:** The worker sends the payload to Apache Fineract or the Redis message broker.
4. **Mark Published:** Upon confirmed receipt, the worker marks `status = 'PUBLISHED'` and records `published_at = CURRENT_TIMESTAMP`.
5. **Retry with Exponential Backoff:** If the external service fails, `retry_count` is incremented. If `retry_count >= 5`, the event is transitioned to `FAILED` and an operational alert is raised.
