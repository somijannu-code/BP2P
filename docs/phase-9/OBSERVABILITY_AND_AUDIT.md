# Observability, Structured Logging & Audit Trails Specification

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Domain Authority:** RBI Cyber Security Framework for NBFCs & ISO/IEC 27001 Annex A.12  
**Date:** 2026-11-17  
**Status:** Pre-Production Baseline Verified  

---

## 1. Observability Architecture & Standards

The platform adopts a unified observability standard ensuring deep auditability, distributed request tracing, and zero sensitive data leakage:

1. **Standardized Log Format:** Structured JSON with ISO 8601 UTC timestamps, service name, log level, correlation ID, and execution metrics (`StructuredLogger`).
2. **End-to-End Request Correlation:** Every incoming HTTP request is assigned a unique correlation ID (`req_<hex>`) via header `X-Request-ID`. This identifier propagates through service calls, database queries, and outbox event dispatches.
3. **Automated PII & Secret Redaction:** Regex filters in `EnvironmentSecurityValidator.sanitizeForLog()` automatically redact PANs, Aadhaar numbers, authorization bearer tokens, and passwords prior to log serialization.
4. **Health & Readiness Probes:** Container orchestrators (Kubernetes / ECS) utilize dedicated HTTP probe endpoints:
   - **Liveness Probe:** `GET /api/health` -> HTTP 200 with process uptime, memory metrics, and service status.
   - **Readiness Probe:** `GET /api/ready` -> HTTP 200/503 with deep database ping, Fineract GL adapter status, escrow stub status, and execution gate integrity check.

---

## 2. Privileged Action & Compliance Audit Logging

Every critical administrative or operational mutation emits an immutable audit event (`StructuredLogger.audit`):

### Structured Audit Event Schema:
```json
{
  "timestamp": "2026-11-17T12:59:30.124Z",
  "service": "lendenclub-p2p-platform",
  "level": "AUDIT",
  "message": "AUDIT_EVENT: UNDERWRITING_LOAN_APPROVAL",
  "actorId": "USR-OPS-CHECKER-102",
  "action": "UNDERWRITING_LOAN_APPROVAL",
  "resource": "loan:BL-8821",
  "outcome": "SUCCESS",
  "auditTimestamp": "2026-11-17T12:59:30.124Z",
  "correlationId": "req_84f92c10ad831e0b",
  "details": {
    "makerId": "USR-OPS-MAKER-101",
    "checkerId": "USR-OPS-CHECKER-102",
    "approvedAmountPaise": "5000000",
    "riskGrade": "A+",
    "borrowerId": "BOR-4001"
  }
}
```

### Mandatory Audit Event Registry:
- `AUTH_PIN_UNLOCK_SUCCESS` / `AUTH_PIN_UNLOCK_FAILURE` / `AUTH_RATE_LIMIT_LOCKED`
- `MAKER_UNDERWRITING_SUBMITTED`
- `CHECKER_LOAN_LISTING_APPROVED`
- `LENDER_EXPLICIT_SELECTION_COMMITTED` (Model A Para 34)
- `DISBURSEMENT_EXECUTION_BLOCKED` (Sandbox Safety Gate)
- `REPAYMENT_WATERFALL_ALLOCATED`
- `DELINQUENCY_WAIVER_DUAL_CONTROL_APPROVED`
- `RECONCILIATION_EXCEPTION_FLAGGED`
- `SAR_SUSPICIOUS_TRANSACTION_FLAGGED`
- `CUSTOMER_CONSENT_WITHDRAWAL_RECORDED` (DPDP §6(4)–(6))

---

## 3. Operational Dashboards & Exception Telemetry

1. **Transactional Outbox Backlog:** Monitored via `/api/v1/admin/operations/stats` reporting pending vs processed events. A backlog > 50 events triggers an operational warning.
2. **Escrow Reconciliation Discrepancy Monitoring:** The 5-way reconciliation engine (`/api/v1/servicing/reconciliation`) runs daily cycles. Any non-zero variance between platform subledgers, trustee escrow statements, and Fineract GL records emits a high-priority `RECONCILIATION_EXCEPTION` alert.
3. **Execution Gate Fail-Safe Alerting:** Any detected attempt to enable live banking mode without an authentic RBI Certificate of Registration immediately triggers a critical security event and halts application traffic.
