# GRIEVANCE REDRESSAL MECHANISM & OMBUDSMAN GOVERNANCE: REGULATORY REMEDIATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/compliance/grievance.ts`, `src/components/admin/ComplianceAmlWorkspace.tsx`, `src/db/migrations/008_regulatory_accuracy_and_compliance_remediation.sql`  
**Governing Regulations:**
1. RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (`RBI/DOR/2025-26/370`), Paragraphs 51–53
2. Reserve Bank - Integrated Ombudsman Scheme, 2021 (RB-IOS, 2021)
**Date:** November 2026  
**Status:** **REMEDIATED & VERIFIED**

---

## 1. Audit Findings & Legal Deficiencies Identified

During the Phase 7 audit, five major compliance deficiencies were uncovered in the grievance redressal implementation:

| Defect ID | Severity | Phase 7 State | Statutory Requirement (`RBI/DOR/2025-26/370`) | Remediated Phase 7.1 Implementation |
| :--- | :--- | :--- | :--- | :--- |
| **GRV-01** | **CRITICAL** | Cited Paragraph 13 of superseded 2017 Directions. | Paragraphs 51–53 of 2025 Master Directions govern customer grievance handling. | Updated all legal citations in code, DB constraints, and customer notices to Paragraphs 51–53. |
| **GRV-02** | **HIGH** | Conflated internal 48-hr acknowledgment with RBI statutory deadline. | Paragraph 51 sets the statutory disposal timeline at **one month** (30 calendar days). 48-hour acknowledgment is an internal company policy. | Explicitly decoupled internal 48-hour acknowledgment SLA from the 30-day statutory resolution limit. |
| **GRV-03** | **HIGH** | Hardcoded fabricated GRO identity ("Rajesh Sharma", fake phone/email). | False representation of corporate governance officers violates disclosure principles. | Implemented dynamic governance configuration with `PENDING_BOARD_APPOINTMENT` fallback. |
| **GRV-04** | **CRITICAL** | Unconditional escalation link to RBI Ombudsman Portal. | Non-licensed entities or pre-CoR sandboxes cannot submit disputes to RBI Ombudsman. | Enforced `is_ombudsman_eligible` gate with truthful sandbox legal disclaimers. |
| **GRV-05** | **MEDIUM** | Closed tickets could not be contested or reopened by customers. | Principles of natural justice and fair customer treatment require recourse for unsatisfactory resolutions. | Introduced `REOPENED` status with 14-day customer dispute window. |

---

## 2. Remediated Architecture & Workflow

### 2.1 The Two-Clock Grievance SLA Engine
The grievance service tracks two distinct temporal clocks for every registered ticket:
1. **Clock A (Internal Operational SLA):** 48-hour acknowledgment target. The ticket must be reviewed and assigned to a Grievance Redressal Officer within 48 hours of submission.
2. **Clock B (Statutory Resolution Limit):** Exactly 30 calendar days (1 month) from receipt under Paragraph 51. If a grievance remains unresolved at Day 30, it is flagged as a statutory SLA breach in compliance dashboards and regulatory audit logs.

```mermaid
flowchart TD
    T0["Customer Submits Grievance (T=0)"] --> ACK{"T <= 48 Hours"}
    ACK -->|"Within SLA"| ASSIGN["Assigned to GRO / Investigated"]
    ACK -->|"Breached"| ACK_ESC["Internal SLA Breach Logged"] --> ASSIGN
    
    ASSIGN --> RES{"Resolution within 30 Days (Paragraph 51)?"}
    RES -->|"Resolved"| CLOSURE["Ticket Closed with Documented Summary"]
    RES -->|"Unresolved at Day 30"| STAT_BREACH["Statutory Breach Flagged"]
    
    CLOSURE --> CUST_ACCEPT{"Customer Satisfied?"}
    CUST_ACCEPT -->|"Yes (<= 14 Days)"| FINAL_CLOSE["Final Resolution Archival"]
    CUST_ACCEPT -->|"No (Contested <= 14 Days)"| REOPEN["Status: REOPENED (Escalated to PNO)"]
    
    STAT_BREACH --> OMBUDS{"RBI CoR Granted & Eligible?"}
    OMBUDS -->|"Eligible"| OMBUDS_PORTAL["Escalation to RBI Ombudsman (RB-IOS 2021)"]
    OMBUDS -->|"Sandbox / Ineligible"| SANDBOX_DISCLAIMER["Display Truthful Sandbox Disclaimer"]
```

### 2.2 Collections Conduct Grievances (Paragraph 53)
Paragraph 53 of the 2025 Directions mandates zero-tolerance towards harassment or inappropriate conduct by recovery agents. The ticket taxonomy explicitly includes:
- `COLLECTIONS_CONDUCT`: Automatically prioritized as `URGENT`.
- Freezes ongoing automated recovery messages to the borrower pending GRO investigation.
- Generates an evidentiary audit record for Board review.

---

## 3. Database Schema Updates (Migration 008)

Migration `008` applied structural governance controls to `grievance_tickets` and introduced `grievance_governance_config`:

```sql
-- Updated grievance category check constraint
ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_category_check;
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_category_check 
  CHECK (category IN (
    'TRANSACTION_FAILURE', 'REPAYMENT_MISALLOCATION', 'UNAUTHORIZED_DEBIT',
    'COLLECTIONS_CONDUCT', 'INTEREST_CALCULATION', 'DOCUMENTATION', 'TECHNICAL', 'OTHER'
  ));

-- Updated grievance status check constraint
ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_status_check;
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_status_check 
  CHECK (status IN (
    'SUBMITTED', 'ACKNOWLEDGED', 'UNDER_INVESTIGATION', 'ESCALATED_TO_GRO',
    'RESOLVED', 'REOPENED', 'REJECTED', 'CLOSED'
  ));

-- Grievance Governance Configuration Table
CREATE TABLE IF NOT EXISTS grievance_governance_config (
  id VARCHAR(64) PRIMARY KEY,
  officer_name VARCHAR(255),
  officer_designation VARCHAR(255),
  officer_email VARCHAR(255),
  officer_phone VARCHAR(50),
  office_address TEXT,
  rbi_cor_number VARCHAR(100),
  is_ombudsman_eligible BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(50) NOT NULL DEFAULT 'PENDING_BOARD_APPOINTMENT',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 4. Truth in Ombudsman Escalation

Under the Reserve Bank - Integrated Ombudsman Scheme, 2021, an institution may only represent that its customers have access to the Banking/NBFC Ombudsman if:
1. The company holds a formally granted Certificate of Registration (CoR) from the Department of Non-Banking Supervision, RBI.
2. The customer has received a final rejection or the statutory 30-day resolution period has expired.

In the development sandbox:
- `is_ombudsman_eligible` is set to `false`.
- When a user navigates to the Ombudsman escalation tab or triggers escalation, the interface displays:
  > *"Notice: lendenclub-p2p-platform is currently running in a local technology sandbox. External statutory escalation to the RBI Integrated Ombudsman Scheme requires an active RBI Certificate of Registration (CoR). Formal regulatory escalation routes will be operationalized upon regulatory approval."*

---

## 5. Verification & Test Evidence

The grievance redressal engine was verified in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Default Governance Verification:** Config initializes with status `PENDING_BOARD_APPOINTMENT` and `is_ombudsman_eligible: false`.
- **Statutory Resolution vs Internal SLA:** Ticket confirms statutory resolution deadline = 30 days, internal acknowledgment = 48 hours.
- **Closure Validation:** Attempting to close a ticket without documented resolution summary throws an error.
- **Reopen Lifecycle:** Successfully transitions a resolved ticket to `REOPENED` within 14 days when contested by the complainant.
- **Fail-Safe Escalation:** Evaluates Ombudsman eligibility and returns truth-in-status sandbox disclosure.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `08_grievance_dashboard.png`: Displays active tickets, Paragraphs 51–53 statutory deadlines, governance configuration status, and Ombudsman fail-safe notice.
