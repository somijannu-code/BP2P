# Security Incident Response Plan & Business Continuity (BCP / DR)

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Statutory Authorities:** CERT-In Cyber Security Directions (28 April 2022 §70B), RBI IT Framework & Master Direction 2023  
**Date:** 2026-11-17  
**Status:** Pre-Production Operational Template (Pending Final Board Ratification)  

---

## 1. Incident Severity Classification Framework

| Severity | Definition | Examples | SLA (Ack / Containment) | Regulatory Reporting |
| :--- | :--- | :--- | :--- | :--- |
| **P1 — Critical** | Active system compromise, financial ledger discrepancy, data breach of customer PII, unauthorized admin takeover, total service outage | Ransomware, ledger out-of-balance, leak of PAN/Aadhaar vault, escrow bank discrepancy | Ack: 15 mins<br>Contain: 1 hour | **CERT-In within 6 hours**;<br>RBI within 24 hours |
| **P2 — Major** | Partial service degradation, single provider adapter outage (e.g. bureau down), elevated rate-limit triggers, delayed outbox worker | Fineract GL connectivity timeout, repeated failed reconciliation cycle, suspicious brute-force spike | Ack: 30 mins<br>Contain: 4 hours | Internal escalation;<br>Log for RBI compliance audit |
| **P3 — Moderate** | Isolated tenant issue, single failed KYC OCR request, non-blocking bug with available operational workaround | Formatting error on statement modal, benign webhook replay rejection | Ack: 2 hours<br>Contain: 24 hours | None |
| **P4 — Minor** | Minor cosmetic glitch, documentation typo, non-functional telemetry warning | UI spacing defect on mobile viewport | Next release cycle | None |

---

## 2. Standard 6-Phase Incident Response Lifecycle

```mermaid
flowchart LR
    A["1. Detection & Triage"] --> B["2. Containment"]
    B --> C["3. Evidence Preservation"]
    C --> D["4. Eradication & Remediation"]
    D --> E["5. Recovery & Verification"]
    E --> F["6. Post-Incident Review"]
```

### Phase 1: Detection & Triage
- Automated alerts from `StructuredLogger`, rate limiters, reconciliation mismatches, or user reports trigger an on-call PagerDuty alert.
- Incident Commander (IC) classifies severity according to Section 1.

### Phase 2: Immediate Containment
- **Compromised Account:** Invalidate JWT sessions, set `isLocked: true`, rotate credentials.
- **Financial Ledger Discrepancy:** Immediate automated circuit breaker trip (`FinancialExecutionGate`) halting all new disbursement and repayment allocations.
- **Data Leakage / Endpoint Exploit:** Apply WAF blocking rule or roll back vulnerable API route.

### Phase 3: Forensic Evidence Preservation
- Take immediate cryptographic snapshots of PostgreSQL and Redis state without rebooting hosts.
- Export container audit logs, memory dumps, and proxy access logs. Compute and document SHA-256 digests of all evidence files.

### Phase 4: Eradication & Remediation
- Identify root cause (e.g., race condition, dependency defect, compromised API key).
- Deploy patch through verified CI/CD pipeline with pre-commit automated test suite passes.

### Phase 5: Recovery & Verification
- Execute trial balance verification (`LedgerService.generateTrialBalance()`) proving 100% mathematical balance (Debits === Credits, 0 drift).
- Restore service incrementally with active canary monitoring.

### Phase 6: Post-Incident Review & Root Cause Analysis (RCA)
- Conduct blameless post-mortem within 48 hours. Update automated regression tests to prevent recurrence.

---

## 3. CERT-In Mandatory 6-Hour Reporting Workflow

Under CERT-In Directions dated 28 April 2022 (issued under Section 70B of the Information Technology Act, 2000), any covered cyber incident must be reported to the Indian Computer Emergency Response Team (CERT-In) within **6 hours** of noticing or being brought to notice.

### Covered Reportable Incidents:
1. Targeted scanning/probing of critical financial infrastructure.
2. Compromise of critical systems or unauthorized access to IT systems/data.
3. Defacement of website or intrusion into platform systems.
4. Malicious code attacks such as ransomware or trojans.
5. Identity theft, spoofing, or data breach involving customer financial records.
6. Denial of Service (DoS) and Distributed Denial of Service (DDoS) attacks.
7. Data leaks involving customer personal data (DPDP Act alignment).

### Reporting Channel & Payload Format:
- **Email:** `incident@cert-in.org.in`
- **Help Desk:** `1800-11-4949`
- **Report Template Data:**
  - Time of occurrence and time of detection (IST).
  - Affected system hostname/IP, public IP addresses, and architecture role.
  - Incident type and attack vector observed.
  - Initial impact assessment (number of affected participants, financial records involved).
  - Containment actions executed to date.
  - Designated technical contact person and 24x7 phone contact.

> [!IMPORTANT]
> **Operational Status Clarification:**  
> The platform is currently operating in a local development sandbox. No real cyber incidents have occurred, and no live reports have been filed with CERT-In or the RBI. The procedures above represent verified pre-production operational blueprints pending final organizational staffing and executive ratification.

---

## 4. Disaster Recovery (DR) & Business Continuity Runbooks

### Runbook 1: PostgreSQL Relational Database Corruption
1. Halt application backend to prevent writes to corrupt tables.
2. Spin up fresh PostgreSQL instance.
3. Retrieve latest verified logical snapshot from encrypted backup storage.
4. Run `MigrationRunner` to rebuild schema `001` through `012`.
5. Restore table data using `scripts/verify-backup-restore.ts` procedure.
6. Run `LedgerService.generateTrialBalance()` to confirm debits === credits.
7. Point application `DATABASE_URL` to restored cluster and resume traffic.

### Runbook 2: External Trustee Bank / Bureau Outage
1. Adapter triggers circuit-breaker upon 3 consecutive 5-second timeouts.
2. State transitions to `CIRCUIT_OPEN`.
3. Inbound user requests return clear, graceful status: "Verification services temporarily delayed. Your request is queued and will resume automatically."
4. Transactional outbox retains pending events in queue with exponential backoff retries.
5. Zero failed transactions marked successful; zero false loan commitments created.
