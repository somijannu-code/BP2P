# Consent Withdrawal End-to-End Verification

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.2  
**Test Suite Reference:** `tests/phase7.2.2-dpdp-consent-correction.test.ts` (Parts 3 & 4)  
**Execution Mode:** End-to-End Database, Outbox & Runtime Verification  

---

## 1. End-to-End Flow Overview

The consent-withdrawal lifecycle spans four discrete stages:
1. **Purpose Classification Gate:** Verifies purpose is `CONSENT_BASED` and `ALLOW_SELF_SERVICE`. Rejects statutory or contractual purposes.
2. **Database Record State Transition:** Updates `customer_consent_records` row from `GRANTED` to `WITHDRAWN`, timestamping `withdrawn_at`.
3. **Transactional Outbox Event Emission:** Within the same logical transaction, persists a durable `CONSENT_WITHDRAWN` event to `transactional_outbox`.
4. **Downstream Suppression:** Downstream microservices calling `ConsentManagementService.isConsentActive()` immediately receive `false`. Silent or non-affirmative re-grant attempts are rejected.

```mermaid
sequenceDiagram
    autonumber
    actor User as Data Principal (Borrower 901)
    participant Svc as ConsentManagementService
    participant DB as customer_consent_records
    participant Box as transactional_outbox
    participant Email as Email / Notification Worker

    User->>Svc: grantConsent(901, 'MARKETING_OPT_IN', optIn=true)
    Svc->>DB: INSERT status='GRANTED'
    Svc-->>User: Consent Granted

    User->>Svc: withdrawConsent(901, 'MARKETING_OPT_IN')
    Svc->>DB: SELECT legal_basis, withdrawal_behavior
    Note over Svc: Basis = CONSENT_BASED<br/>Behavior = ALLOW_SELF_SERVICE
    Svc->>DB: UPDATE status='WITHDRAWN', withdrawn_at=NOW()
    Svc->>Box: INSERT event_type='CONSENT_WITHDRAWN'<br/>payload={notes: 'INTERNAL_PRIVACY_CONTROL'}
    Svc-->>User: 200 OK: "Consent withdrawn under platform internal privacy controls (anticipating DPDP §6(4))"

    Note over Email,Svc: Downstream Processing Check
    Email->>Svc: isConsentActive(901, 'MARKETING_OPT_IN')
    Svc->>DB: SELECT status ORDER BY created_at DESC LIMIT 1
    DB-->>Svc: status = 'WITHDRAWN'
    Svc-->>Email: false (Suppressed)

    Note over User,Svc: Repeated Withdrawal (Idempotency)
    User->>Svc: withdrawConsent(901, 'MARKETING_OPT_IN')
    Svc->>DB: Check existing status
    DB-->>Svc: status = 'WITHDRAWN'
    Svc-->>User: 200 OK (idempotent: true, original withdrawnAt preserved)
```

---

## 2. Test Verification Evidence (Parts 3 & 4)

From test suite execution of `tests/phase7.2.2-dpdp-consent-correction.test.ts`:

### 2.1 Statutory Purpose Rejection Evidence
```
  ✓ 3.1: Attempting to withdraw KYC_PROCESSING is strictly blocked
  ✓ 3.1b: Error explains processing is mandated by law (PMLA §12 & RBI KYC Directions)
  ✓ 3.1c: Error clarifies that consent is not the legal basis under DPDP §4(1)(b) / §7(c)
```
- **Observed Exception Message:**
  `"Processing Required by Law: Purpose 'KYC_PROCESSING' is mandated by applicable statutory and regulatory obligations (PMLA 2002 Section 12, PML Rules 2005 Rule 3, and RBI KYC Master Directions Section 16/58). Personal data processing cannot be unilaterally withdrawn under customer consent because consent is not the legal ground for this processing (DPDP Act Section 4(1)(b) / Section 7(c)). Ceasing the customer relationship and closing all accounts is required to initiate statutory retention countdown."`

### 2.2 Contractual Purpose Rejection Evidence
```
  ✓ 3.2: Attempting to withdraw TERMS_OF_SERVICE is strictly blocked
  ✓ 3.2b: Error cites Contractual Necessity under Indian Contract Act, 1872
```
- **Observed Exception Message:**
  `"Contractual Necessity: Purpose 'TERMS_OF_SERVICE' is required for the performance of the platform service agreement under the Indian Contract Act, 1872. Account closure and relationship termination is required to terminate contractual processing."`

### 2.3 Consent-Based Withdrawal & Idempotency Evidence
```
  ✓ 3.3: MARKETING_OPT_IN is active before withdrawal
  ✓ 3.3b: Withdrawal of MARKETING_OPT_IN succeeds
  ✓ 3.3c: First withdrawal is non-idempotent state transition
  ✓ 3.3d: Withdrawal message accurately cites internal privacy controls anticipating Section 6(4)
  ✓ 3.4: Repeated withdrawal request succeeds
  ✓ 3.4b: Repeated withdrawal request returns idempotent: true
  ✓ 3.4c: Repeated withdrawal preserves original withdrawnAt timestamp
```

### 2.4 Downstream Suppression & Outbox Evidence
```
  ✓ 4.1: isConsentActive returns false immediately upon withdrawal
  ✓ 4.2: Outbox table contains exactly one CONSENT_WITHDRAWN event
  ✓ 4.2b: Outbox payload identifies correct purposeCode
  ✓ 4.2c: Outbox payload explicitly notes INTERNAL_PRIVACY_CONTROL
  ✓ 4.2d: Outbox payload indicates propagationState: QUEUED
  ✓ 4.3: Pre-selected checkbox or non-affirmative consent re-grant strictly rejected
  ✓ 4.4: Affirmative re-grant successfully re-activates consent status
```

**Transactional Outbox Payload Inspection:**
```json
{
  "participantId": 901,
  "purposeCode": "MARKETING_OPT_IN",
  "withdrawnAt": "2026-11-16T13:30:34.221Z",
  "channel": "CUSTOMER_PORTAL_DSAR",
  "propagationState": "QUEUED",
  "notes": "INTERNAL_PRIVACY_CONTROL"
}
```

---

## 3. Downstream Service Safeguards

1. **Transactional Outbox Guarantee:** Even if network partitions occur between services, the withdrawal event is recorded transactionally with the status update and will be reliably delivered by the outbox relay.
2. **Zero-Lag Query State:** Any service performing a point-in-time check via `isConsentActive` directly queries `customer_consent_records` where `status = 'WITHDRAWN'`, ensuring zero latency in suppression.
3. **No Silent Re-subscription:** If a marketing campaign attempts to silently flip the customer back to opted-in without explicit affirmative action (`isAffirmativeOptIn = false`), the service throws `AFFIRMATIVE_ACTION_REQUIRED`.
