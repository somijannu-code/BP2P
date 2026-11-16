# PHASE 7 SECURITY, THREAT MODEL & HARDENING REVIEW

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Reviewer:** DevSecOps & Application Security Specialist  
**Status:** **AUDITED & HARDENED**  

---

## 1. Threat Modeling (STRIDE Methodology)

The onboarding, KYC, AML, and compliance surfaces were analyzed against the STRIDE threat model:

| Threat Category | Identified Attack Vector | Platform Countermeasure & Defense | Verification Status |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Fraudulent applicant submitting synthetic or stolen PAN / Aadhaar. | NSDL checksum verification, entity 4th character check, IMPS penny-drop fuzzy name match ($\ge 70\%$). | **VERIFIED** |
| **Tampering** | Modifying consent records post-hoc or altering KYC document files. | Cryptographic SHA-256 consent text hashing, AES-256-GCM file encryption, and immutable database append-only audit rows. | **VERIFIED** |
| **Repudiation** | Customer claiming they never consented to bureau pull or Model A risk terms. | Cryptographically timestamped consent rows capturing IP address, user-agent, text digest, and explicit affirmative opt-in. | **VERIFIED** |
| **Information Disclosure** | Leakage of full Aadhaar numbers, unmasked PANs, or credit reports. | UIDAI Section 29 compliance (zero raw 12-digit Aadhaar storage), PAN masking (`ABCDE****F`), bank account masking (`XXXX1234`), and tokenized short-lived download URLs. | **VERIFIED** |
| **Denial of Service** | Flooding document vault with massive files or malicious executables. | Strict 10MB file size ceiling, MIME magic byte validation (`application/pdf`, `image/jpeg`, `image/png`), and executable rejection. | **VERIFIED** |
| **Elevation of Privilege** | Maker approving their own compliance case or unauthorized staff accessing compliance console. | Database CHECK constraint (`chk_maker_checker_distinct`), server-side RBAC validation, and API-level dual-control segregation of duties. | **VERIFIED** |

---

## 2. Invariant & Boundary Hardening Audits

### 2.1 UIDAI Aadhaar Protection Invariant
- **Rule**: Storing 12-digit raw Aadhaar numbers is an offense punishable under Section 42 of the Aadhaar Act, 2016.
- **Audit Result**: Passed. Static code analysis and runtime regex scans confirm zero occurrences of 12-digit Aadhaar strings in schema tables or application state. Only `XXXX-XXXX-1234` format and Digilocker SHA-256 XML hashes are stored.

### 2.2 Maker-Checker Dual-Control Hardening
- **Rule**: The officer who recommends an onboarding decision or reviews an AML alert (`maker_id`) cannot approve that decision as `checker_id`.
- **Audit Result**: Passed. Enforced at two independent defense layers:
  1. **Database Layer**: `CONSTRAINT chk_maker_checker_distinct CHECK (checker_id IS NULL OR checker_id != maker_id)`.
  2. **Application Layer**: In `/api/v1/admin/compliance/cases/[id]/decision`, the handler asserts `case.maker_id !== session.userId`.

### 2.3 Broken Object Level Authorization (BOLA / IDOR) Prevention
- In `/api/v1/onboarding/applications` and `/api/v1/compliance/grievances`, all participant operations are scoped to the authenticated caller's session token (`session.participantId`).
- A borrower cannot view or modify another applicant's onboarding draft or grievance ticket.

---

## 3. Cryptographic & Vault Security Architecture

1. **Payload Encryption**:
   - AES-256-GCM with unique 96-bit random IV per document.
   - Authentication tag (128 bits) verified upon decryption; tamper attempts result in instant decryption failure.
2. **Access Token Generation**:
   - Short-lived HMAC-SHA256 access tokens with 15-minute validity window.
   - Tied to user identity and specific document UUID.
3. **Audit Immutability**:
   - All compliance cases, grievance transitions, and consent grants write forward-only event rows.

---

## 4. Residual Risks & Production Prerequisites

1. **Local Testbed Secrets**:
   - In local development sandbox mode, AES encryption keys and session secrets are loaded from environment defaults. In production, these must be replaced with AWS KMS / GCP Cloud KMS / Azure Key Vault integration.
2. **Virus Definition Updates**:
   - Local antivirus simulation must be replaced with production ClamAV or commercial malware scanning daemon on the document ingestion pipeline.
