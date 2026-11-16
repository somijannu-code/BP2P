# COMPLIANCE & AML OPERATIONS CONSOLE SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/components/admin/ComplianceAmlWorkspace.tsx` & `/api/v1/admin/compliance/*`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Overview & Operational Purpose

The Compliance & AML Operations Console provides a unified command center for compliance officers, AML investigators, and senior management to:
1. Review and resolve **Maker-Checker Dual Control** cases.
2. Inspect the **Sanctions and PEP Screening Ledger**.
3. Manage **Customer Grievance Redressal Tickets** within statutory SLA bounds.
4. Verify **Regulatory Authority Registers & Governing Statutes**.

The console is embedded directly within the administrative operations suite (`InstitutionalOperationsLanding.tsx`) under the `COMPLIANCE` section.

---

## 2. Live Operational Metrics Bar

The console connects to `/api/v1/admin/compliance/metrics` to stream real database counts:
- **Pending Maker-Checker Cases**: Total active items awaiting Checker approval.
- **High-Risk Onboardings**: Number of participants classified as `HIGH` risk tier.
- **Sanctions Watchlist Alerts**: Unresolved matches from UNSC / UAPA screening.
- **Open Grievances**: Count of unresolved customer grievance tickets.
- **Ombudsman SLA Escalations**: Tickets exceeding or nearing the 30-day resolution window.

```mermaid
graph LR
    DB[(PostgreSQL / SQLite)] --> API[/api/v1/admin/compliance/metrics]
    API --> UI[ComplianceAmlWorkspace: Top Metrics Bar]
    UI --> Cards[Interactive Metric Cards with Quick-Filters]
```

---

## 3. Four-Tab Operational Workflow Architecture

The console is partitioned into four specialized operational views:

### 3.1 Tab 1: Maker-Checker Dual-Control Queue
- **Purpose**: Strict segregation of duties for high-impact compliance decisions.
- **Columns**: Case ID, Applicant Name, Case Type (`KYC_VERIFICATION`, `PEP_CLEARANCE`, `SANCTIONS_POTENTIAL_HIT`, `RISK_TIER_OVERRIDE`), Risk Score, Assigned Maker, Recommendation, Status, Actions.
- **Checker Decision Action**:
  - Independent Checker enters decision note.
  - Clicks **Approve Decision** or **Reject Decision**.
  - Calls `POST /api/v1/admin/compliance/cases/[id]/decision`.
  - **Self-Approval Guard**: If the current logged-in user matches `maker_id`, the action buttons are disabled with warning: `"Segregation of Duties Enforced: Maker cannot approve own case"`.

### 3.2 Tab 2: Sanctions & PEP Screening Ledger
- **Purpose**: Comprehensive audit ledger of all automated watchlist searches.
- **Data Displayed**:
  - Applicant Identity and Query Name.
  - Watchlist Source: `UNSC_1267_1988_1718`, `MHA_UAPA_SCHEDULE_IV`, or `PEP_DOMESTIC_FOREIGN`.
  - Match Status: `NO_MATCH` (Green), `POTENTIAL_MATCH` (Amber), `CONFIRMED_MATCH` (Red).
  - Confidence Score: $0\% - 100\%$.
  - Matched Aliases and Sanctions Reference.
- **Actions**: Trigger manual re-screen or initiate false-positive resolution case.

### 3.3 Tab 3: Customer Grievance Redressal Queue
- **Purpose**: End-to-end complaint tracking under RBI P2P Directions §13 and Integrated Ombudsman Scheme 2021.
- **Data Displayed**:
  - Ticket ID (`GRV-YYYYMMDD-XXXX`).
  - Complainant Name & Category (`COLLECTIONS_CONDUCT`, `ESCROW_DISBURSEMENT`, `KYC_ONBOARDING`, etc.).
  - Date Logged & Elapsed Days Counter (Highlights red if $> 20$ days elapsed).
  - Assigned Grievance Officer.
  - Current Status: `SUBMITTED`, `ACKNOWLEDGED`, `UNDER_INVESTIGATION`, `RESOLVED`, `ESCALATED_TO_RBI_OMBUDSMAN`.
- **Actions**: Post customer updates, attach investigation evidence, and record formal resolution notes.

### 3.4 Tab 4: Regulatory Sources & Compliance Master Register
- **Purpose**: Live institutional register displaying all applicable RBI, PMLA, and DPDP regulations, current compliance status, and internal control mappings.
- **Items Covered**:
  - RBI Master Direction — NBFC-P2P Directions 2025 (`RBI/DOR/2025-26/370`).
  - RBI Master Direction — KYC Directions 2025 (`RBI/DOR/2025-26/361`).
  - Prevention of Money Laundering Act, 2002 (PMLA) & Rules 2005.
  - Digital Personal Data Protection Act, 2023 (DPDP Act).
  - RBI Master Direction — IT Governance, Risk and Controls 2023.
  - Credit Information Companies (Regulation) Act, 2005 (CICRA).
  - RBI Integrated Ombudsman Scheme, 2021 (RB-IOS 2021).

---

## 4. Role-Based Access Control (RBAC) Protection

Access to the console is strictly guarded in `src/lib/auth/rbac.ts`:
- Permitted Roles: `COMPLIANCE`, `COMPLIANCE_OFFICER`, `GRO`, `ADMIN`, `SUPER_ADMIN`.
- Read-Only Roles: `AUDITOR`.
- Strictly Denied: `BORROWER`, `LENDER`, `COLLECTIONS_AGENT`, `UNDERWRITING_AGENT`.
