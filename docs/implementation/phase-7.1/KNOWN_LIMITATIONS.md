# KNOWN LIMITATIONS & SANDBOX BOUNDARY DISCLOSURES

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Scope:** Technical, Regulatory, Cryptographic and Operational Boundaries  
**Date:** November 2026  
**Status:** **TRANSPARENTLY DISCLOSED**

---

## 1. Purpose of this Disclosure

In accordance with institutional engineering integrity and regulatory disclosure standards, this document establishes a transparent catalog of the technical, operational, and regulatory limitations of the platform in its current development state.

These disclosures delineate the strict boundary between the local development sandbox and a fully licensed commercial production deployment.

---

## 2. Technical & Architectural Boundaries

### 2.1 Sandbox-Only Financial Execution
- **Current State:** The system runs under `FINANCIAL_ENVIRONMENT=sandbox` with hard execution gates `LIVE_ESCROW_ENABLED=false`.
- **Limitation:** All money movements, escrow transfers, bank disbursements, and EMI collections are executed as synthetic ledger state transitions in the local database.
- **Safety Guarantee:** Live banking rails (NEFT, RTGS, IMPS, UPI AutoPay, NACH) cannot be invoked, preventing accidental financial exposure.

### 2.2 Simulated External Identity & KYC Gateways
- **Current State:** The platform utilizes high-fidelity sandbox adapters for PAN verification (`PanKycAdapter`), DigiLocker XML offline verification (`AadhaarKycAdapter`), and bank penny-drop validation (`PennyDropAdapter`).
- **Limitation:** Verification signatures are evaluated against sandbox test certificates rather than live UIDAI Root CA or Income Tax Department (ITD) production HSMs.
- **Audit Truthfulness:** All UI screens and API payloads explicitly label these verifications as `SANDBOX_SIMULATED`.

### 2.3 Simulated Credit Bureau Inquiries
- **Current State:** Credit scores, bureau trade-lines, delinquency history, and DTI ratios are generated from structured sandbox test profiles (`src/lib/integrations/sandbox-providers.ts`).
- **Limitation:** The platform is not connected to live Credit Information Companies (TransUnion CIBIL, Equifax, Experian, CRIF High Mark), which require licensed corporate membership.

### 2.4 Cryptographic Secret Derivation vs Hardware Security Module (HSM)
- **Current State:** The Document Vault implements authentic AES-256-GCM authenticated encryption with 12-byte CSPRNG IVs, but symmetric keys are derived in software from `process.env.ENCRYPTION_SECRET`.
- **Limitation:** Production deployment requires transitioning to a FIPS 140-2 Level 3 Hardware Security Module (HSM) or managed Cloud KMS (AWS KMS, Google Cloud KMS) with automated envelope encryption.

---

## 3. Regulatory & Institutional Boundaries

### 3.1 Pre-Licensing Status (Absence of RBI CoR)
- **Current State:** The platform operates as an advanced engineering reference implementation and regulatory testbed.
- **Limitation:** The entity does not hold an active Certificate of Registration (CoR) as an NBFC-P2P from the Reserve Bank of India under Section 45-IA of the RBI Act.
- **Enforcement:** The platform displays prominent sandbox notices and prohibits live customer marketing.

### 3.2 Grievance Officer & Ombudsman Escalation Boundaries
- **Current State:** The default Grievance Redressal Officer (GRO) configuration is set to `status: 'PENDING_BOARD_APPOINTMENT'` with `is_ombudsman_eligible: false`.
- **Limitation:** Customers cannot file complaints with the RBI Integrated Ombudsman Scheme (RB-IOS, 2021) until an active CoR is granted and the platform is formally brought under the Ombudsman jurisdiction.

### 3.3 Cross-Platform Exposure Verification
- **Current State:** Under Paragraph 26 of `RBI/DOR/2025-26/370`, a lender's aggregate exposure across all P2P platforms is capped at ₹50 Lakhs.
- **Limitation:** Because India currently lacks a centralized, real-time inter-platform P2P exposure repository, the platform relies on legally binding customer self-affirmation for investments outside `lendenclub-p2p-platform`.

### 3.4 DPDP Phased Commencement Status
- **Current State:** The platform proactively implements Section 5 notices, Section 8 security safeguards, and Section 11 DSAR access exports.
- **Limitation:** Under Gazette Notification `G.S.R. 843(E)`, comprehensive Data Principal rights and Data Protection Board of India (DPBI) private dispute adjudication do not commence until **13 May 2027**. Only Section 6(9) consent withdrawal is currently enforceable as of November 2026.

---

## 4. Production Remediation Checklist

To decommission these limitations for production deployment:
1. Complete formal RBI CoR application and receive Stage 2 approval.
2. Sign tripartite Escrow Agreement with SEBI Trustee and Sponsor Bank.
3. Establish licensed connectivity to UIDAI AUA/KUA and Protean PAN gateways.
4. Execute membership agreements with all four Credit Information Companies (CICs).
5. Migrate Document Vault keys to Cloud KMS HSM with annual rotation policies.
6. Designate official Grievance Redressal Officer, Principal Officer (FIU-IND), and Data Protection Officer (DPO) via Board resolution.
