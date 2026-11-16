# Phase 7.2.1 — Known Limitations and Unverified Items Register

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Audit Stage:** Phase 7.2.1 Transparency & Sandbox Disclosures  
**Evaluation Date:** 16 November 2026  
**Auditing Standard:** Truth in Status Disclosures & Sandbox-First Operating Rules

---

## 1. Purpose of this Document

In strict compliance with institutional fintech audit standards and repository guidelines, this register provides an unvarnished, transparent catalog of all system boundaries, simulated providers, mock components, and unverified production dependencies.

No simulation is represented as live operational execution, and no unverified external dependency is claimed as production-ready.

---

## 2. Catalog of Unverified Items & Sandbox Limitations

| Item ID | Subsystem / Capability | Current Runtime Mode | Why Not Verified in Sandbox | Production Requirement for Live Deployment | Sandbox Classification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **LIM-01** | RBI Certificate of Registration (CoR) | `PRE_REGISTRATION_SANDBOX` | The legal entity has not yet received a formal CoR from the Reserve Bank of India under Section 45-IA | Official CoR issued by RBI DNBS Regional Office, Board Resolution approving commencement, and independent legal sign-off | `UNVERIFIED` (Pre-Registration) |
| **LIM-02** | Hardware Security Module (HSM) / Cloud KMS | `DEV_LOCAL_SOFTWARE_DERIVATION` | FIPS 140-2 Level 3 hardware appliances (AWS KMS / GCP Cloud KMS / Thales Luna) cannot run locally without paid cloud subscriptions | AWS KMS CMK / GCP Cloud KMS key ring with envelope encryption and automated key rotation | `UNVERIFIED` (Status: NOT_INTEGRATED) |
| **LIM-03** | Live Escrow Bank Integration | `SANDBOX_SIMULATED` | Dual-escrow accounts with ICICI Trusteeship Services Limited require an active commercial agreement and RBI CoR | Live dual-escrow API credentials, bilateral trustee mandate, and IP-whitelisted VPN gateway | `NOT_LIVE_TESTED` |
| **LIM-04** | Live UIDAI AUA/KUA Connection | `SANDBOX_SIMULATED` | Only licensed Authentication User Agencies (AUAs) can connect to the live UIDAI CIDR gateway | Sub-AUA agreement with licensed AUA, UIDAI terminal certificate, and Aadhaar Data Vault | `NOT_LIVE_TESTED` |
| **LIM-05** | Live NSDL / Income Tax PAN API | `SANDBOX_SIMULATED` | Live PAN database inquiries require Protean/NSDL e-Gov B2B API contracts and token fees | Commercial B2B contract with Protean eGov Technologies Limited with cryptographic signing | `NOT_LIVE_TESTED` |
| **LIM-06** | Live CERSAI CKYCR Registry | `SANDBOX_SIMULATED` | CERSAI access is restricted to reporting entities holding valid RBI/SEBI/IRDAI registrations | CERSAI reporting entity credentials, digital signature certificates (DSC), and SFTP gateway | `NOT_LIVE_TESTED` |
| **LIM-07** | Live NeSL Digital Contract eSign | `SANDBOX_SIMULATED` | NeSL Information Utility digital contract execution requires institutional registration | Commercial contract with National E-Governance Services Limited (NeSL) and CDAC eSign | `NOT_LIVE_TESTED` |
| **LIM-08** | Live NPCI NACH / eNACH Engine | `SANDBOX_SIMULATED` | Live mandate registration requires sponsor bank integration with NPCI | Sponsor bank sponsorship (e.g. ICICI Bank / HDFC Bank) and NPCI MMS certification | `NOT_LIVE_TESTED` |
| **LIM-09** | Live Credit Bureau CICRA Pulls | `SANDBOX_SIMULATED` | Direct credit pulls (CIBIL/Experian/Equifax/CRIF) require CIC membership under CICRA 2005 | Formal membership with all four Credit Information Companies and monthly batch SFTP reporting | `NOT_LIVE_TESTED` |
| **LIM-10** | Live UNSC / MHA Real-Time Fetch | `SANDBOX_SIMULATED` | Sandbox operates in an isolated offline container without live internet scraping of UN/MHA sites | Automated daily batch ETL job consuming official XML/PDF feeds with alerting on refresh failure | `NOT_LIVE_TESTED` |
| **LIM-11** | ICAI UDIN Online Verification | `LOCAL_FORMAT_CHECK` | The Institute of Chartered Accountants of India (ICAI) does not offer a public B2B API for automated UDIN queries | Manual verification on `udin.icai.org` by compliance maker-checker until official ICAI API opens | `PARTIALLY VERIFIED` (Format Only) |
| **LIM-12** | Reserve Bank Integrated Ombudsman | `PENDING_BOARD_APPOINTMENT` | RB-IOS 2021 participation is contingent on NBFC-P2P CoR issuance and RBI threshold notification | Board appointment of Principal Nodal Officer (PNO) and integration with RBI CMS portal | `NOT APPLICABLE` (Pre-CoR) |

---

## 3. Risk Mitigation & Sandbox Protection Invariants

To ensure that none of these limitations introduce financial or regulatory exposure during development:
1. **Central Execution Gates:** `FinancialExecutionGate` and `RegulatoryExecutionGate` enforce a strict fail-closed boundary. Any attempt to invoke live financial operations in the sandbox environment throws `FinancialSecurityException` or `RegulatorySecurityException`.
2. **Integer Paise Financial Ledger:** All calculations use integer minor units (paise) with double-entry balancing ($Total Debits \equiv Total Credits$).
3. **No External PII Exfiltration:** Zero customer personal data or synthetic credentials are transmitted to external endpoints.
4. **Transparent Status Reporting:** Every API response, audit screen, and documentation deliverable explicitly declares its simulated or pre-registration status.
