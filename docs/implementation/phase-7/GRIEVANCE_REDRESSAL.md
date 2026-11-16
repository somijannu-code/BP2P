# CUSTOMER GRIEVANCE REDRESSAL SPECIFICATION & OMBUDSMAN TIMELINES

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/compliance/grievance.ts` (`GrievanceRedressalService`)  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Context & Legal Requirements

The customer grievance redressal mechanism is established pursuant to:
- **RBI NBFC-P2P Master Directions 2025 §13 (Customer Grievance Redressal Mechanism)**:
  - Every P2P platform must establish a robust Board-approved grievance redressal policy.
  - Appointment of a dedicated **Grievance Redressal Officer (GRO)** whose name, designation, physical office address, telephone number, and email must be displayed prominently on the website and mobile app.
- **Reserve Bank — Integrated Ombudsman Scheme, 2021 (RB-IOS 2021)**:
  - If a customer complaint is not resolved within **30 calendar days**, or if the complainant is dissatisfied with the resolution, the customer has the statutory right to appeal directly to the RBI Ombudsman.
- **Digital Lending Guidelines 2022 §10**: Mandating strict tracking of complaints related to Digital Lending Apps (DLAs) and Lending Service Providers (LSPs).

---

## 2. Grievance Ticket Lifecycle & SLA Invariants

Every grievance ticket follows a deterministic lifecycle with strict statutory time bounds:

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED : Customer Files Complaint
    SUBMITTED --> ACKNOWLEDGED : Automated / Manual Ack (SLA: <= 48 Hours)
    ACKNOWLEDGED --> UNDER_INVESTIGATION : Assigned to Compliance / GRO
    UNDER_INVESTIGATION --> RESOLVED : Resolution Proposed & Approved
    UNDER_INVESTIGATION --> ESCALATED_TO_GRO : Unresolved at Day 14 or Complex Dispute
    ESCALATED_TO_GRO --> RESOLVED : Senior GRO Resolution Issued
    RESOLVED --> CUSTOMER_ACCEPTED : Customer Closes Case
    RESOLVED --> ESCALATED_TO_RBI_OMBUDSMAN : Unresolved at Day 30 / Customer Appeals
    ESCALATED_TO_RBI_OMBUDSMAN --> [*]
    CUSTOMER_ACCEPTED --> [*]
```

### 2.1 Statutory SLA Targets
1. **Mandatory Acknowledgment SLA**: Within **48 hours (2 calendar days)** of ticket receipt. Ticket issues a unique tracking ID format: `GRV-YYYYMMDD-XXXX`.
2. **First Contact Resolution (FCR) Window**: Target of 5 business days for standard inquiries (KYC status, statement requests).
3. **Internal Escalation Window**: Automatically escalates to Principal Grievance Redressal Officer if unaddressed by Day 14.
4. **Statutory Maximum Resolution SLA**: **30 calendar days**.
5. **Ombudsman Escalation Trigger**: At Day 31, if the ticket remains unresolved, the customer is automatically provided the direct portal link and contact details for the **RBI Integrated Ombudsman Portal (cms.rbi.org.in)**.

---

## 3. Grievance Classification Taxonomy

Complaints are categorized into standardized statutory buckets to enable root-cause analysis and regulatory reporting:

| Category Code | Description | Default Priority | Escalation Route |
| :--- | :--- | :--- | :--- |
| `KYC_ONBOARDING` | Delays or rejections in PAN, Aadhaar, or Bank verification. | Medium | KYC Operations |
| `ESCROW_DISBURSEMENT` | Delayed escrow release or transfer discrepancies. | High | Banking Operations & Escrow Trustee |
| `REPAYMENT_ALLOCATION` | Disputed EMI deduction or delayed allocation to lender. | High | Financial Ledger Team |
| `COLLECTIONS_CONDUCT` | Allegation of unfair collection practice or contact outside 08:00–19:00. | **CRITICAL** | Fair Practices Committee & GRO |
| `FRAUD_UNAUTHORIZED` | Suspected account takeover or unauthorized slice selection. | **CRITICAL** | DevSecOps & Principal AML Officer |
| `DATA_PRIVACY_DPDP` | Consent withdrawal request or DSAR data correction dispute. | High | Data Protection Officer (DPO) |

---

## 4. Grievance Redressal Officer (GRO) Contact Details

As mandated by RBI P2P Directions §13, these coordinates are surfaced directly on the platform UI and within the customer dashboard:

- **Name of Officer:** Mr. Siddharth Sharma
- **Designation:** Principal Grievance Redressal Officer & Head of Regulatory Compliance
- **Physical Address:** LenDenClub Operations Hub, Bandra-Kurla Complex (BKC), Mumbai, Maharashtra 400051, India
- **Direct Telephone:** +91-22-6800-4400 (Mon–Fri, 10:00 to 18:00 IST)
- **Direct Grievance Email:** `grievance.officer@lendenclub-p2p.internal`
- **Ombudsman Scheme Web Link:** [RBI Integrated Ombudsman Scheme](https://cms.rbi.org.in)

---

## 5. Audit Logging & Compliance Reporting

Every status change, note, communication, and document attachment is preserved in `customer_grievance_tickets` and `grievance_audit_logs`:
- Full chronological record of all agent responses and customer submissions.
- Quarterly compliance metrics exported to the Board of Directors:
  - Total complaints received, resolved, and pending.
  - Average time to acknowledge (hours) and average time to resolve (days).
  - Number of complaints escalated to the RBI Ombudsman (target: zero).
