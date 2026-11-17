# Consolidated Pre-Production Release Blocker Register

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Domain Authority:** Reserve Bank of India (RBI/DOR/2025-26/370), PMLA 2002, DPDP Act 2023, CERT-In Directions 2022  
**Date:** 2026-11-17  
**Status:** Pre-Production Gating Baseline  

---

## 1. Executive Summary & Production Gate Rule

> [!CAUTION]
> **Production Gate Strict Rule:**  
> The LenDenClub P2P platform cannot transition to commercial production until **every item** designated as a **Production Blocker (YES)** below is fully resolved with signed, documentary evidence. Automated test passes or sandbox verification **do not** authorize live deployment.

---

## 2. Release Blocker Register (20 Mandatory Pre-Production Checkpoints)

| Item # | Blocker Item & Domain | Regulatory / Governance Source | Owner Role | Documentary Evidence Required | Status | Blocks Prod? | Blocks Sandbox? | Approval Authority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RB-01** | **RBI Certificate of Registration (CoR)** | RBI NBFC-P2P Directions 2025, Paragraph 12; Section 45-IA RBI Act 1934 | Managing Director / Legal Counsel | Official RBI Certificate of Registration document issued by Department of Supervision | **BLOCKED** | **YES** | NO | Reserve Bank of India |
| **RB-02** | **Minimum Net Owned Fund (NOF) ₹2 Crore** | RBI NBFC-P2P Directions 2025, Paragraph 13 | Chief Financial Officer (CFO) | Statutory Auditor Certificate confirming Net Owned Funds >= ₹2,00,00,000 | **PENDING** | **YES** | NO | Board of Directors / Statutory Auditor |
| **RB-03** | **Confirmed Operating Model (P2P vs LSP)** | RBI Directions 2025 Chapter II; RBI Digital Lending Guidelines 2022 | Head of Regulatory Strategy | Board Resolution formalizing NBFC-P2P or Regulated Entity LSP arrangement | **PENDING** | **YES** | NO | Board of Directors |
| **RB-04** | **Dual Escrow Trustee Bank Agreement** | RBI NBFC-P2P Directions 2025, Paragraph 37 | Head of Treasury / Operations | Tripartite Escrow Agreement executed with SEBI-registered Trustee (e.g. ICICI Trustee) | **BLOCKED** | **YES** | NO | Trustee Bank & Board |
| **RB-05** | **Bank Provider Production Credentials** | RBI IT Framework 2023 | Chief Technology Officer (CTO) | Production API credentials, mTLS certificates, IP whitelist confirmation | **BLOCKED** | **YES** | NO | Partner Bank Security Team |
| **RB-06** | **eNACH Sponsor-Bank Agreement** | NPCI eNACH Regulations / RBI Directions | Head of Banking Alliances | NPCI-certified Sponsor Bank mandate processing agreement | **PENDING** | **YES** | NO | Sponsor Bank & NPCI |
| **RB-07** | **Live KYC, PAN & CKYCR Provider Onboarding** | RBI KYC Directions 2025 Section 15–16; IT Act 2025 §262 | Head of Compliance / CISO | SLA with UIDAI-authorized AUA/KUA, Income Tax PAN facility, CERSAI CKYCR | **BLOCKED** | **YES** | NO | UIDAI, CERSAI & Compliance Head |
| **RB-08** | **Credit Information Company (CIC) Membership** | Credit Information Companies (Regulation) Act, 2005 §15; RBI Para 39 | Chief Risk Officer (CRO) | Formal Member Agreement executed with CIBIL, Experian, CRIF High Mark, or Equifax | **BLOCKED** | **YES** | NO | CIC Secretariat & CRO |
| **RB-09** | **FIU-IND Registration & Reporting Channel** | Prevention of Money Laundering Act (PMLA) 2002 Section 12 | Principal Officer (PMLA) | FIU-IND FINnet 2.0 portal entity registration confirmation and designated officer letter | **BLOCKED** | **YES** | NO | Financial Intelligence Unit – India |
| **RB-10** | **Legal Review of Participant Agreements** | Indian Contract Act 1872; RBI Para 34 & 39 | General Counsel | Written Legal Opinion confirming non-pooling Model A compliance in master borrower/lender contracts | **PENDING** | **YES** | NO | External Legal Counsel |
| **RB-11** | **Electronic Execution & Stamp Duty Review** | Information Technology Act 2000 §10A; State Stamp Acts | Head of Legal Operations | Verified NeSL / eSign integration architecture compliant with state digital stamping laws | **PENDING** | **YES** | NO | General Counsel |
| **RB-12** | **Privacy & DPDP Legal Readiness Review** | Digital Personal Data Protection Act, 2023 (Phased Commencement) | Data Protection Officer (DPO) | Comprehensive DPDP Compliance Matrix confirming Purpose Legal Basis and §12 Erasure workflows | **PENDING** | **YES** | NO | Data Protection Officer |
| **RB-13** | **AML Sanctions Screening Source Coverage** | UNSC 1267/1988/1718; MHA UAPA Schedule IV; RBI KYC §41 | Chief Anti-Money Laundering Officer | Daily automated API sync and fail-safe alerting contract with live sanctions aggregator | **BLOCKED** | **YES** | NO | Head of Compliance |
| **RB-14** | **Independent Penetration Testing & VAPT** | RBI Cyber Security Framework for NBFCs | Chief Information Security Officer (CISO) | Clean VAPT Attestation Report issued by a CERT-In empanelled auditing firm | **BLOCKED** | **YES** | NO | CERT-In Empanelled Auditor & CISO |
| **RB-15** | **CERT-In Incident Response SLA Protocol** | CERT-In Cyber Security Directions 2022 | Incident Commander / SecOps | Tested 6-hour incident escalation drill and registered 24x7 Point of Contact | **PENDING** | **YES** | NO | CISO & CERT-In Liaison |
| **RB-16** | **Business Continuity & Disaster Recovery Plan** | RBI IT Governance & DR Guidelines 2023 | SRE Lead / Head of Infrastructure | Documented BCP/DR plan signed by Board, with annual mock drill protocol | **PENDING** | **YES** | NO | Board Risk Committee |
| **RB-17** | **Grievance Redressal Officer (GRO) Appointment**| RBI NBFC-P2P Directions 2025, Paragraphs 51–53 | Head of Human Resources / Legal | Formal Board resolution appointing Grievance Redressal Officer; web portal publication | **BLOCKED** | **YES** | NO | Board of Directors |
| **RB-18** | **Maker-Checker Staffing & Access Binding** | Internal Risk Policy & RBI IT Framework | Head of Credit Operations | Dual-control staffing matrix assigning dedicated maker and checker roles | **PENDING** | **YES** | NO | Head of Operations |
| **RB-19** | **Production Cloud KMS / HSM Integration** | FIPS 140-2 Level 3 / RBI Encryption Mandates | Lead Cryptographic Engineer | AWS KMS / GCP Cloud KMS HSM envelope encryption configured and active | **BLOCKED** | **YES** | NO | CISO & Lead Architect |
| **RB-20** | **External 5-Way Reconciliation Agreement** | RBI Escrow Directions Paragraph 37 | Lead Financial Controller | SLA with Trustee Bank confirming daily MT940 / automated statement transmission | **BLOCKED** | **YES** | NO | Head of Treasury |

---

## 3. Categorization of Blockers by Domain

### A. Statutory & Regulatory Approvals (RBI / UIDAI / FIU)
- **RB-01 (RBI CoR)**, **RB-02 (NOF ₹2 Cr)**, **RB-07 (UIDAI/CKYCR)**, **RB-08 (CIC Membership)**, **RB-09 (FIU-IND Registration)**, **RB-17 (Grievance Officer Appointment)**.

### B. Legal & Contractual Prerequisite Agreements
- **RB-03 (Model A Operating Resolution)**, **RB-04 (Dual Escrow Tripartite)**, **RB-06 (eNACH Sponsor Bank)**, **RB-10 (Participant Master Agreements)**, **RB-11 (Digital Stamp Duty Review)**, **RB-12 (DPDP Privacy Matrix)**.

### C. Technical & Security Prerequisites
- **RB-05 (Production Credentials/mTLS)**, **RB-13 (Live Sanctions Aggregator)**, **RB-14 (CERT-In Empanelled VAPT)**, **RB-19 (FIPS 140-2 Cloud KMS/HSM Integration)**.

### D. Governance, SRE & Operations Infrastructure
- **RB-15 (CERT-In 6-Hour SLA Readiness)**, **RB-16 (BCP/DR Board Approval)**, **RB-18 (Maker-Checker Staffing Allocation)**, **RB-20 (Trustee MT940 Statement Protocol)**.
