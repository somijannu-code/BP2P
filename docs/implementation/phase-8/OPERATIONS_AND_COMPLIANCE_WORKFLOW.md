# OPERATIONS AND COMPLIANCE WORKFLOW (18 OPERATIONAL WORKFLOWS)

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Governance Framework:** RBI Maker-Checker Invariants, Fair Practices Code (FPC), PMLA AML Rules, Integrated Ombudsman Scheme (2021)

---

## 1. Governance Architecture & Operational Roles

The operations and compliance workspace enforces strict four-eyes principle (Maker-Checker) segregation and role-based access control (RBAC). No single administrative user possesses the authority to both originate and approve financial transactions or compliance exemptions.

```mermaid
flowchart TD
    subgraph Ops_Origination ["Origination & Review (Workflows 1–4)"]
        W1["1. Application Intake"] --> W2["2. Maker Recommendation"]
        W2 --> W3["3. Segregation Guard (Self-Approval Blocked)"]
        W3 --> W4["4. Independent Checker Approval"]
    end

    subgraph Ops_Compliance ["KYC, AML & Due Diligence (Workflows 5–8)"]
        W5["5. KYC Review Queue"] --> W6["6. Sanctions & PEP AML Screening"]
        W6 --> W7["7. Ongoing CDD Monitoring"]
        W7 --> W8["8. Marketplace Listing Administration"]
    end

    subgraph Ops_Servicing ["Servicing, Delinquency & Fair Practices (Workflows 9–15)"]
        W9["9. Portfolio Accruals"] --> W10["10. Delinquency Bucketing"]
        W10 --> W11["11. Fair Practices Code Separation"]
        W11 --> W12["12. PTP Tracking & Calling Windows"]
        W12 --> W13["13. Repayment Exception Allocation"]
        W13 --> W14["14. Settlement Quote Approval"]
        W14 --> W15["15. Cryptographic NOC Verification"]
    end

    subgraph Ops_Governance ["Reconciliation, Grievance & Audit (Workflows 16–18)"]
        W16["16. 5-Way Escrow Reconciliation"]
        W17["17. Grievance & Ombudsman Queue"]
        W18["18. Immutable Regulatory Audit Trail"]
    end
```

---

## 2. Detailed Breakdown of the 18 Operational Workflows

### 1. Loan Origination & Application Intake Review
- **Role:** Operations Maker (`OPERATIONS`)
- **Action:** Monitors the queue of applications evaluated by `UnderwritingEngine`. Reviews applicant credit score, declared outside debts, bank account verification status, and calculated FOIR.
- **UI Screen:** Verified in `17_maker_checker_approval.png`.

### 2. Maker Recommendation Workflow
- **Role:** Operations Maker
- **Action:** Selects task, enters operational diligence notes, and submits a formal recommendation: `RECOMMEND_APPROVAL`, `RECOMMEND_REJECTION`, or `REQUEST_ADDITIONAL_INFO`.
- **Database State:** `loan_origination_tasks.status = 'PENDING_CHECKER'`, `maker_id = 'ops_maker_01'`, `maker_decision = 'APPROVE'`.

### 3. Maker-Checker Segregation & Conflict of Interest Defense
- **Security Invariant:** Self-approval is cryptographically and logically prohibited.
- **Rule Verification:** If `current_user_id == task.maker_id`, any attempt to call `POST /api/v1/admin/tasks/[id]/approve` is rejected immediately with HTTP 403 Forbidden: `Maker-Checker violation: Reviewer cannot approve their own origination recommendation.`
- **Automated Test:** Formally verified in Suite 32 (`Domain 3: Operations & Compliance Journey`).

### 4. Independent Checker Approval Workflow
- **Role:** Operations Checker / Credit Head (`ADMIN`)
- **Action:** A distinct authorized user inspects the maker's notes, independently reviews underwriting metrics, and executes the binding decision: `APPROVE` or `REJECT`.
- **State Transition:** `loan_applications.status = 'APPROVED'`. Listing is queued for manual marketplace syndication.

### 5. Customer KYC Review & Identity Verification Queue
- **Role:** Compliance Officer (`COMPLIANCE`)
- **Action:** Evaluates flagged onboarding applications (e.g., name match score between 70% and 85%, blurred document uploads, or manual bureau discrepancies).
- **Console:** Verified in `13_compliance_workspace.png`.

### 6. Sanctions & Politically Exposed Persons (PEP) AML Screening
- **Role:** AML Compliance Specialist (`COMPLIANCE`)
- **Action:** Reviews automated screening matches against domestic and international sanctions databases. Flags PEP associations, establishes Source of Funds, and requires Enhanced Due Diligence (EDD) where applicable.
- **Database Table:** `aml_screening_cases` (`screening_outcome = 'CLEAR' | 'EDD_REQUIRED' | 'REJECTED'`).

### 7. Ongoing Customer Due Diligence (CDD) Monitoring
- **Role:** Compliance Officer
- **Action:** Periodic monitoring of active borrowers and lenders against updated adverse media, sanctions updates, and aggregate P2P exposure limits.

### 8. Manual Marketplace Listing Administration & Freeze Controls
- **Role:** Operations Manager (`OPERATIONS`)
- **Action:** Ability to pause, unpause, or cancel active loan listings on the manual marketplace.
- **Safety Control:** If new adverse information emerges prior to 100% funding, the listing can be frozen immediately, refunding committed lender slices to respective escrow balances.

### 9. Servicing Portfolio Monitoring & Accrual Oversight
- **Role:** Servicing Operations Officer (`OPERATIONS`)
- **Action:** Monitors active servicing accounts, daily interest accruals, amortisation run status, and Fineract 1.10 core banking sync lag.
- **Console:** Verified in `12_operations_dashboard.png`.

### 10. Delinquency Bucketing & Case Assignment
- **Role:** Collections Manager (`COLLECTIONS`)
- **Action:** Daily automated classification of loans into regulatory delinquency buckets:
  - 1–30 DPD: SMA-0
  - 31–60 DPD: SMA-1
  - 61–90 DPD: SMA-2
  - > 90 DPD: NPA
- **Console:** Verified in `14_delinquency_management.png`.

### 11. Fair Practices Separation (FPC Invariant)
- **Architectural Boundary:** Collections officers have read-only access to debtor ledgers.
- **Invariant:** Recovery agents are strictly blocked from editing loan balances, creating unauthorized waivers, or modifying bank account routing. Any settlement or waiver requires independent approval by Operations Checker.

### 12. Promise to Pay (PTP) Tracking & Compliance Calling Windows
- **Statutory Gate:** In compliance with RBI Fair Practices Code:
  - Debtor contact is strictly restricted to **08:00 to 19:00 IST**.
  - System blocks outbound call logging outside permitted statutory hours.
  - PTP commitments recorded with promised date and amount.

### 13. Repayment Exception & Allocation Adjustment Workflow
- **Role:** Financial Operations Specialist (`OPERATIONS`)
- **Action:** Handles unallocated or partial bank credits, bounced NACH mandates, and manual NEFT/RTGS repayment identification.
- **Enforcement:** All adjustments adhere strictly to the 4-leg waterfall rules.

### 14. Prepayment & Settlement Quote Approval
- **Role:** Operations Checker (`ADMIN`)
- **Action:** Reviews settlement quotes exceeding standard waiver thresholds. Validates that 100% of unaccrued future interest is waived and no penal foreclosure fees are levied on individual borrowers.

### 15. Cryptographic NOC Issuance Verification
- **Role:** Operations Officer (`OPERATIONS`)
- **Action:** Verifies mathematical validity of generated SHA-256 debt clearance digests prior to releasing formal customer-facing NOC documents.

### 16. Servicing 5-Way Escrow Reconciliation Engine
- **Role:** Financial Controller (`ADMIN`)
- **Action:** Executes daily multi-way reconciliation across 5 ledger sources:
  1. Servicing Account Schedules
  2. Double-Entry General Ledger
  3. ICICI Trustee Escrow Statements
  4. Fineract Core Banking Outbox
  5. Gateway Settlement Reports
- **Integrity Rule:** In sandbox mode, reports `INTERNAL_RECORDS_MATCHED`. Does not falsely report `BANK_SETTLEMENT_VERIFIED`.
- **Console:** Verified in `15_reconciliation.png`.

### 17. Customer Grievance & Ombudsman Queue Management
- **Role:** Grievance Redressal Officer (`GRO`)
- **Statutory Mandate:** Reserve Bank - Integrated Ombudsman Scheme, 2021.
- **Workflow:**
  - Tracks customer tickets by category, priority, and date of receipt.
  - Enforces mandatory **21-day statutory resolution clock**.
  - Escalates to Platform Ombudsman if unresolved within 14 days.
- **Console:** Verified in `16_grievance_management.png`.

### 18. Immutable Regulatory Audit Trail & Export Inspection
- **Role:** Chief Compliance Officer / External RBI Auditor (`COMPLIANCE` / `ADMIN`)
- **Action:** Read-only inspection of `compliance_audit_logs`. Every sensitive action (login, KYC decision, underwriting override, slice commitment, repayment allocation, NOC issuance) is preserved with immutable timestamps and SHA-256 integrity hashes.
