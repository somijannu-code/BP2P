# Institutional Admin & Operations Portal Specification

**Document Reference:** `docs/product-spec/phase-2/ADMIN_AND_OPERATIONS_REQUIREMENTS.md`  
**Classification:** Enterprise RBAC, Operational Workflows & Fiduciary Controls  
**Governing Standard:** RBI Master Direction on Information Technology Governance, Risk, Controls and Assurance Practices (2023) & RBI NBFC-P2P Directions, 2025  
**Design Mandate:** Strict Maker-Checker Principle; Immutable Financial Ledgers; Role-Based Least Privilege

---

## 1. Role-Based Access Control (RBAC) Matrix (14 Roles)

The institutional operations portal segregates duties across 14 specialized roles. No single individual possesses end-to-end unilateral authority to modify loan parameters and disburse capital.

| # | Role Title | Department | Primary Responsibilities | Maker-Checker Scope | Unilateral Financial Authority? |
|:---:|:---|:---|:---|:---:|:---:|
| **1** | **Super Administrator** | IT / Systems | User provisioning, role assignment, system health monitoring, SSO setup | Restricted to IT admin; **Zero financial mutation rights** | **NO** |
| **2** | **Compliance Officer** | Legal & Reg | Regulatory rule updates, CA certificate approval for $>₹10L$ lenders, COSMOS filing sign-off | Final Checker for regulatory exceptions | **NO** |
| **3** | **KYC Officer** | Operations | Inspect flagged Digilocker/PAN name mismatches, review address proofs | Maker: Flags KYC as `VERIFIED` or `REJECTED` | **NO** |
| **4** | **Credit Analyst** | Risk | Review borderline borrower applications, inspect bank statements, assess FOIR | Maker: Recommends Approval / Counter-Offer / Rejection | **NO** |
| **5** | **Credit Manager** | Risk | Approve credit analyst recommendations, authorize risk grade overrides | Checker: Countersigns and locks credit decision | **NO** |
| **6** | **Loan Operations Officer** | Operations | Monitor marketplace funding progress, verify eSign packet completeness | Maker: Prepares disbursement instruction batch | **NO** |
| **7** | **Finance Officer** | Finance | Authorize release of disbursement batch to Bank Trustee, manage platform fee transfers | Checker: Countersigns disbursement instructions | **YES (Dual-Auth)** |
| **8** | **Reconciliation Officer**| Finance | Daily three-way matching (Bank vs Gateway vs Fineract), aging exception tracking | Maker/Checker on reconciliation variance notes | **NO** |
| **9** | **Collections Manager** | Collections | Oversee delinquency queues, assign recovery accounts, approve payment plans | Checker on settlement compromises & restructuring | **NO** |
| **10**| **Recovery Agent** | Collections | Telephonic follow-ups (08:00–19:00 IST), record call notes and promise-to-pay | Maker: Submits call disposition & payment promise | **NO** |
| **11**| **Customer Support Agent**| Support | Ingest customer queries, reset MFA sessions, issue help tickets | Restricted to customer profile lookup; Zero data edit | **NO** |
| **12**| **Grievance Officer** | Compliance | Handle customer escalation tickets, interface with RBI Ombudsman, monitor SLA | Checker: Direct authority to resolve customer complaints | **NO** |
| **13**| **Auditor** | Internal Audit | Comprehensive read-only audit log inspection, review ledger journal entries | Read-only across 100% of tables and audit logs | **NO** |
| **14**| **Read-Only Management**| Executive | View executive dashboards, portfolio performance, default metrics, P&L | Read-only aggregate business intelligence | **NO** |

---

## 2. The Strict Ledger Invariant

> **CARDINAL RULE FOR ADMIN PORTAL:**  
> Under no circumstances can any user role (including Super Administrator) **edit, alter, or delete** any posted financial journal entry, transaction log, or ledger row. Financial errors must be corrected strictly through offsetting, balanced reversing journal entries signed off by both the Finance Officer and Compliance Officer.

---

## 3. Core Operational Workflows & Maker-Checker Controls

```mermaid
flowchart TD
    subgraph "Workflow 1: Credit Assessment & Listing Approval"
        CA["Credit Analyst<br/>(Maker: Evaluates Application)"] -->|Recommends Approval| CM["Credit Manager<br/>(Checker: Countersigns)"]
        CM -->|Approved| MKT["Loan Listed on Marketplace"]
        CM -->|Rejected| REJ["Adverse Action Notice to Borrower"]
    end

    subgraph "Workflow 2: Loan Disbursement Release"
        LO["Loan Operations Officer<br/>(Maker: Verifies 100% eSign)"] -->|Generates Batch| FO["Finance Officer<br/>(Checker: Validates Escrow Balance)"]
        FO -->|Dual-Auth Release| TR["Bank Trustee API: Disburse to Borrower"]
    end

    subgraph "Workflow 3: High-Value Lender CA Certificate Approval"
        KO["KYC Officer<br/>(Maker: Reviews CA Net Worth PDF)"] -->|Validates Membership| CO["Compliance Officer<br/>(Checker: Confirms Net Worth > ₹50L)"]
        CO -->|Unlocks Investment Cap| LND["Lender Limit Raised to ₹50,00,000"]
    end
```

---

## 4. Operational Screen Specifications

### 4.1 KYC & Identity Verification Queue (`/admin/kyc`)
- **Queue Filters:** `All`, `Pending Review`, `Flagged Name Mismatch`, `High-Risk Device`.
- **Display Pane:** Side-by-side comparison of Aadhaar XML name, PAN name, and Penny-Drop bank account name with calculated similarity score.
- **Actions:** `Approve KYC`, `Reject KYC (with reason code)`, `Request Fresh Statement`.

### 4.2 Credit Underwriting Workbench (`/admin/credit`)
- **Applicant Header:** Anonymized ID, Requested Loan, Tenure, Calculated FOIR, Bureau Score.
- **Rule Engine Output:** Granular display of all 5 scorecard dimensions, knock-out test results, and suggested risk grade (`Grade A` to `Grade D`).
- **Maker Actions:** Submit recommendation to Credit Manager with written underwriter notes.

### 4.3 Disbursement Operations & Escrow Monitor (`/admin/disbursements`)
- **Batch Table:** Scheduled disbursements with verified bank account numbers, IFSC codes, net disbursement amounts, and multiparty eSign verification hashes.
- **Controls:** Dual-key release button requiring hardware token / TOTP MFA from both Loan Operations Maker and Finance Checker.

### 4.4 Escrow Three-Way Reconciliation Desk (`/admin/reconciliation`)
- **Daily Dashboard:** Live comparison of Bank Trustee Account balance, Gateway transaction sum, and Apache Fineract ledger balance.
- **Variance Grid:** Flags any transaction un-reconciled $> 24$ hours. Tracks aging, dispute reference, and resolving journal entry.

### 4.5 Collections & Recovery CRM (`/admin/collections`)
- **Delinquency Worklists:** Filterable by DPD bucket (`SMA-0`, `SMA-1`, `SMA-2`, `NPA`).
- **Dialer Interface:** One-click WebRTC dialer active strictly between 08:00 and 19:00 IST. Automatically captures call audio and logs timestamped agent disposition notes.

### 4.6 Grievance Redressal Desk (`/admin/grievances`)
- **Ticket Table:** Customer Name, Role (Lender/Borrower), Date Lodged, Category (Escrow Delay, Fee Dispute, Repayment Mismatch), SLA Countdown (Target: 24h ack, 30d resolution).
- **Escalation Trigger:** Flags warning to Principal Grievance Officer at Day 7, Day 14, and Day 21. Direct export to RBI CMS format if customer escalates to RBI Ombudsman.

---

## 5. Security & Employee Activity Audit Logging

1. **Mandatory Multi-Factor Authentication (MFA):** All admin portal sessions mandate TOTP (Google Authenticator / YubiKey) login.
2. **Session Inactivity Timeout:** Admin sessions terminate automatically after 15 minutes of inactivity.
3. **Comprehensive Audit Logs:** Every click, view, search, export, and status change writes an immutable log:
   ```json
   {
     "log_id": "aud_1029384",
     "employee_id": "emp_4402",
     "employee_role": "CREDIT_MANAGER",
     "action": "APPROVE_LOAN_APPLICATION",
     "target_entity": "loan_application_7718",
     "ip_address": "10.0.12.44",
     "user_agent": "Mozilla/5.0 ...",
     "timestamp": "2026-11-16T13:00:00Z",
     "previous_state": "PENDING_APPROVAL",
     "new_state": "APPROVED_FOR_LISTING"
   }
   ```
