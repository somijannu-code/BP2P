# OPEN COMPLIANCE RISKS & REGULATORY STATUS REGISTER

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Review Baseline:** Carried forward from Phase 7.2.4 Legal & Compliance Audit

---

## 1. Compliance Philosophy & Non-Premature Resolution Invariant

In rigorous regulatory engineering, architectural readiness must not be conflated with statutory authorization. While the LenDenClub codebase implements the technical mechanisms required by RBI directions, DPDP Act 2023, and PMLA rules, statutory permissions require external institutional execution.

This document transparently registers all open compliance risks, their current operational mitigations, and the external dependencies required before commercial launch. **None of these items are claimed as prematurely resolved.**

---

## 2. Open Compliance Risks Register

| Risk ID | Compliance Domain | Statutory Reference | Risk Description | Current Sandbox Mitigation | Production Resolution Requirement |
|---|---|---|---|---|---|
| **CR-01** | RBI Certificate of Registration | Section 45-IA, RBI Act 1934; Para 4, P2P Directions | Platform does not possess a formal Certificate of Registration (CoR) as an NBFC-P2P from the RBI. | `RegulatoryExecutionGate.isRbiRegistrationGranted = false`. All live disbursement is locked fail-closed. | Formal submission of Form P2P and grant of in-principle approval / CoR by RBI Department of Non-Banking Supervision (DNBS). |
| **CR-02** | Tripartite Trustee Escrow | Para 37, Master Directions 2025 (RBI/DOR/2025-26/370) | Dual escrow accounts (Collection & Disbursement) require an executed Tripartite Agreement between Platform, ICICI Bank, and ICICI Trusteeship. | Escrow flows operate via `EscrowSimulator` with internal double-entry balancing and simulated bank statements. | Execution of formal Tripartite Agreement, opening of designated escrow bank accounts, and host-to-host SFTP/API integration. |
| **CR-03** | DPDP Act Subordinate Rules | Digital Personal Data Protection Act, 2023 | While the primary DPDP Act was enacted in August 2023, detailed subordinate rules, Data Protection Board procedures, and standard consent notices are pending central government notification. | Platform implements granular purpose-specific consent matrices, revocation options, and SHA-256 audit digests. | Update platform consent notices and grievance escalation pathways once final DPDP Rules are officially gazetted. |
| **CR-04** | Credit Information Access | Credit Information Companies (Regulation) Act, 2005 | P2P platforms must be registered users of all 4 CICs (CIBIL, Experian, Equifax, CRIF High Mark) to access bureau data and report monthly borrower repayments. | Simulated bureau engine returning Grade A/B/C scores and synthetic tradelines. | Application for CIC user membership upon receipt of RBI CoR, implementation of TUDF (TransUnion Data Format) reporting outbox. |
| **CR-05** | UIDAI AUA / KUA Sub-License | Aadhaar Act, 2016 (as amended) | Direct online biometric/OTP Aadhaar authentication requires formal Authorization/KYC User Agency (AUA/KUA) approval from UIDAI. | KYC workflows prioritize CKYC registry lookup and offline XML verification with paperless verification. | Integration through an authorized licensed KUA gateway provider (e.g., Protean, NSDL, or licensed telecom aggregator). |
| **CR-06** | Cross-Platform Aggregate Exposure Tracking | Para 24(1) & 24(2), Master Directions | The ₹50 Lakh aggregate investment limit and ₹50,000 single-borrower limit apply across *all* P2P platforms in India, not merely LenDenClub. | Platform enforces ₹50k borrower cap and ₹10L/₹50L platform limit internally, and collects self-declaration of outside exposure. | Industry-wide inter-P2P database or credit bureau registry integration to query aggregate borrower/lender P2P exposure in real time. |
| **CR-07** | Integrated Ombudsman Integration | Reserve Bank - Integrated Ombudsman Scheme, 2021 | NBFCs with customer interface must integrate with the RBI Complaint Management System (CMS) portal for escalated complaints. | Internal 21-day statutory grievance clock enforced with Ombudsman escalation queues in `ComplianceAmlWorkspace`. | Configuration of official RBI CMS portal integration credentials upon NBFC licensing. |

---

## 3. Operational Risk Controls Summary

1. **Fail-Closed Gate:** No developer, test, or administrative action can trigger an external bank debit while `isRbiRegistrationGranted == false`.
2. **Clear Truth-in-Advertising:** All marketing, UI portals, and API responses disclose the pre-disbursement development testbed nature of the software.
3. **Audit Trail Completeness:** All regulatory consent tokens, underwriting decisions, and maker-checker audit logs are immutably archived.
