# KNOWN LIMITATIONS & UNVERIFIED ITEMS REGISTER

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.2 Independent Regulatory Accuracy Audit  
**Date:** November 2026  
**Status:** **AUTHORITATIVE AUDIT DISCLOSURE**

---

## 1. Audit Disclosure Standard

In accordance with Section 15 of the Phase 7.2 audit instructions, items where direct production evidence or live external provider connectivity cannot be established must be classified as **`UNVERIFIED`** or **`PARTIALLY VERIFIED`** rather than claiming complete operational readiness.

This register delineates the operational boundaries of the local development sandbox.

---

## 2. Item-by-Item Audit Classification Matrix

| Capability / Control | Audit Classification | Verified Implementation | Missing / Unverified Production Element | Operational Impact |
| :--- | :--- | :--- | :--- | :--- |
| **P2P Financial Ledger (Model A)** | **`VERIFIED`** | Integer paise precision, double-entry balance, manual listing, explicit lender consent, zero pooling. | None for sandbox scope. | Fully verified local financial engine. |
| **RBI Execution Gate** | **`VERIFIED`** | Rejects unapproved production execution without verified CoR and Board approvals. | None. | Hard gate fully verified. |
| **DPDP Phased Schedule** | **`VERIFIED`** | Evaluates 24 provision groups under G.S.R. 843(E); Sec 6(9) in force; Sec 5, 8, 11 future commencement. | None. | Statutory schedule fully verified. |
| **Aadhaar Data Protection** | **`VERIFIED`** | Raw 12-digit input strictly rejected; masked storage; truthful status labels. | None for data protection rules. | Data-minimisation fully verified. |
| **CA Net-Worth Check** | **`VERIFIED`** | ₹10L trigger, ₹50L certified net worth, 18-char UDIN regex check, 12-month policy expiry. | Direct automated API check against `udin.icai.org` (ICAI lacks public B2B API). | Syntactic validation verified; portal lookup manual. |
| **AML Fail-Safe Invariants** | **`VERIFIED`** | Stale/failed sources fail safe into `REVIEW_REQUIRED`; PEP non-rejection EDD mandate. | Complete real-time feed from commercial AML vendors (World-Check/LexisNexis). | Local fail-safe logic fully verified. |
| **PMLA Dual Retention Clocks** | **`VERIFIED`** | Separate transaction (5 yr) and identity (5 yr post-closure) clocks; leap-year math; legal holds. | Automated multi-decade archival cold storage tier. | Relational engine fully verified. |
| **Document Vault Cryptography** | **`PARTIALLY VERIFIED`** | Authentic AES-256-GCM, 12-byte CSPRNG IV, 16-byte auth tag, tamper detection, signed access tokens. | **Cloud KMS / HSM Integration:** Keys derived in software from local environment secrets. | `PRODUCTION_KEY_MANAGEMENT_STATUS: NOT_INTEGRATED`. |
| **DigiLocker XML Validation** | **`PARTIALLY VERIFIED`** | Local SHA-256 digest, XML format parsing, masked identity extraction. | Live X.509 XML-DSig signature verification against UIDAI Root CA. | Truthfully labeled `SANDBOX_SIMULATED`. |
| **PAN Authority Verification** | **`PARTIALLY VERIFIED`** | Preliminary regex validation, 4th char entity decoding, token sort name matching (100%). | Direct B2B API connection to Protean (NSDL) / Income Tax Department live database. | Truthfully labeled `SANDBOX_SIMULATED`. |
| **Credit Bureau Inquiries** | **`PARTIALLY VERIFIED`** | Underwriting engine evaluates CIBIL/Experian score ranges, DTI, delinquency rules on test profiles. | Licensed commercial API connectivity to TransUnion CIBIL, Equifax, Experian, CRIF. | Simulated in sandbox testbed. |
| **SEBI Trustee Escrow Operations** | **`PARTIALLY VERIFIED`** | Dual-escrow ledger tracking, 3-way daily reconciliation, zero platform debit authority. | Live SFTP/API instruction pipeline with ICICI Trusteeship Services and Escrow Bank. | Synthetic execution in sandbox. |
| **CKYCR Registry Access** | **`UNVERIFIED`** | Database schema supports 14-digit CKYC number and search status. | Live CERSAI CKYCR SFTP credentials, digital signature certificates, and nodal registration. | Live integration unverified. |
| **Cross-Platform P2P Bureau** | **`UNVERIFIED`** | Platform evaluates cross-platform self-declarations and enforces ₹50L ceiling. | Automated national inter-P2P platform exposure bureau (does not exist in India). | Legally dependent on customer self-affirmation. |
| **RBI Ombudsman Escalation** | **`NOT APPLICABLE`** | Internal 48-hr SLA and 30-day resolution tracking verified; escalation gate fails safe. | Platform holds no CoR; therefore, external RB-IOS escalation cannot be operationalized in sandbox. | Disabled in sandbox mode. |

---

## 3. Mandatory External Production Prerequisites

Prior to transitioning `FINANCIAL_ENVIRONMENT=production`:
1. **Grant of Certificate of Registration (CoR)** from RBI under Section 45-IA.
2. **Integration of FIPS 140-2 Level 3 Cloud KMS / HSM** for Document Vault envelope encryption.
3. **Execution of Tripartite Escrow Agreement** with SEBI-registered Trustee and Scheduled Commercial Bank.
4. **Acquisition of Commercial API Credentials** for UIDAI Sub-KUA / DigiLocker, Protean PAN, and all four Credit Information Companies (CIBIL, Equifax, Experian, CRIF).
5. **Registration on FIU-IND FINnet 2.0 Portal** and Board appointment of Principal Officer.
