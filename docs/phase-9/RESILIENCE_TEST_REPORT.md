# Resilience, Fault Tolerance & Failure Recovery Test Report

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Domain Authority:** SRE & Chaos Engineering Principles, RBI IT Disaster Recovery Directions  
**Test Suite:** `tests/phase9-resilience-and-failure.test.ts`  
**Date:** 2026-11-17  
**Status:** Pre-Production Verified Baseline (7 Passed, 0 Failed)  

---

## 1. Executive Summary & Resilience Invariants

The platform was subjected to simulated hardware, network, database, and third-party failure scenarios to verify that it **fails safely** under adverse operational conditions.

### Non-Negotiable Resilience Invariants:
1. **No Phantom Financial Success:** An external timeout or unconfirmed callback never transitions a loan or repayment to `COMPLETED`.
2. **Zero Incomplete Journal Lines:** A database crash mid-transaction rolls back atomically; zero un-balanced orphan debits or credits can exist in the ledger.
3. **Dead-Letter Outbox Queueing:** Asynchronous events encountering persistent external timeouts transition to `DEAD_LETTER` after 5 retries, emitting an operational alarm without losing event state.
4. **Permanent Fail-Closed Gate Boundary:** System reboots or configuration errors strictly fail closed (`isRbiRegistrationGranted === false`, `financialEnvironment === 'sandbox'`).

---

## 2. Detailed Test Results & Empirical Evidence

### Case 1: Mid-Transaction Database Failure & Atomic Rollback
- **Scenario:** During atomic journal posting of a ₹5,000 disbursement, an unrecoverable constraint error is injected on line 2 (invalid direction).
- **Expected Result:** Database transaction immediately aborts (`ROLLBACK`), throwing an exception; query for the idempotency key in `journal_entries` returns `COUNT === 0`.
- **Observed Result:** `✓ Resilience 1: Database failure during journal posting rolls back completely without orphan lines`. Zero orphan journal entries created.

### Case 2: External Provider Adapter Timeout
- **Scenario:** External credit bureau / eNACH bank gateway call hangs and exceeds 5,000ms SLA.
- **Expected Result:** Application rejects with `GATEWAY_TIMEOUT_504`; transaction state remains `PENDING_REVIEW` or `DRAFT`; financial gates block any disbursement.
- **Observed Result:** `✓ Resilience 2: External provider adapter timeout fails safely without marking transaction completed`.

### Case 3: Malformed & Unsigned Webhook Rejection
- **Scenario:** Attacker sends malformed or forged HMAC signatures to webhook ingress.
- **Expected Result:** Rejects with HTTP 401 `INVALID_WEBHOOK_SIGNATURE` or HTTP 400 `MALFORMED_WEBHOOK_PAYLOAD`; zero ledger mutations.
- **Observed Result:** `✓ Resilience 3: Malformed or unverified webhook payload is rejected with safe error`.

### Case 4: Transactional Outbox Retries & Dead Letter Queue (DLQ)
- **Scenario:** Fineract core banking GL sync encounters persistent HTTP 503 unavailability.
- **Expected Result:** Outbox worker increments `retry_count` on each backoff attempt; upon hitting attempt 5, status transitions from `PENDING` to `DEAD_LETTER`.
- **Observed Result:** `✓ Resilience 4: Outbox worker increments retry count and marks exhaust status after max attempts`.

### Case 5: Security Rate Limiter Flood & Lockout
- **Scenario:** Rapid brute-force flood (10 attempts in 1 second) targeting session PIN verification.
- **Expected Result:** First 5 attempts evaluated; 6th attempt immediately rejected with `RATE_LIMIT_LOCKED` and a 15-minute lock.
- **Observed Result:** `✓ Resilience 5: SecurityRateLimiter fails safely and enforces lockout under abuse`.

### Case 6: Timezone & Midnight Boundary Consistency
- **Scenario:** Evaluation of integer epoch millisecond timestamps at UTC midnight vs IST (UTC+05:30) midnight.
- **Expected Result:** PMLA 5-year retention clocks, statutory due dates, and amortization interest calculations remain identical regardless of server OS timezone.
- **Observed Result:** `✓ Resilience 6: Timestamp math and interest calculation remain consistent across timezones`.

### Case 7: Fail-Closed Execution Gate Invariants
- **Scenario:** Evaluation of runtime execution gates in isolation.
- **Expected Result:** `RegulatoryExecutionGate.isRbiRegistrationGranted() === false`, `FinancialExecutionGate.isRbiRegistrationGranted() === false`, and environment strictly reports `'sandbox'`.
- **Observed Result:** `✓ Resilience 7: Regulatory and Financial Execution Gates remain strictly fail-closed`.

---

## 3. Resilience Summary Table

| Test Identifier | Category | Injection Mechanism | System Behavior | Status |
| :--- | :--- | :--- | :--- | :--- |
| **RES-01** | Ledger Atomicity | Constraint violation on line 2 | Full rollback, zero orphan records | **PASS** |
| **RES-02** | External Adapter | Simulated 5s gateway timeout | Graceful timeout, no false disbursement | **PASS** |
| **RES-03** | Webhook Security | Forged signature / malformed body | HTTP 401/400 rejection | **PASS** |
| **RES-04** | Outbox Reliability | 5 consecutive external 503s | Event transitioned to `DEAD_LETTER` | **PASS** |
| **RES-05** | Auth Defense | 10 rapid failed PIN attempts | Lockout after 5, HTTP 429 enforced | **PASS** |
| **RES-06** | Clock Drift | UTC vs Asia/Kolkata boundary | Integer epoch consistency confirmed | **PASS** |
| **RES-07** | Safety Gates | Runtime gate evaluation | Permanently sandbox fail-closed | **PASS** |
