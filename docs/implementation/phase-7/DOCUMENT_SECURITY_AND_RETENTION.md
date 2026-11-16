# DOCUMENT SECURITY, ENCRYPTION & STATUTORY RETENTION SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/security/document-vault.ts` (`DocumentVaultService`)  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Context & Legal Requirements

Financial document storage, access controls, and retention are governed by:
- **Prevention of Money Laundering Act, 2002 (PMLA) Section 12(1)**:
  - Every reporting entity must maintain all records of transactions for **at least 5 years from the date of transaction**.
  - Maintain all customer identification records (KYC documents, OVDs, verification logs) for **at least 5 years after the business relationship has ended or the account has been closed**.
- **Information Technology Act, 2000 (Section 43A) & Reasonable Security Practices Rules (SPDI Rules 2011)**: Mandating encryption and security safeguards for sensitive personal data.
- **Aadhaar Act, 2016 Section 29**: Strict prohibition against storing raw 12-digit Aadhaar numbers or core biometric data.
- **Digital Personal Data Protection Act, 2023 Section 8(7)**: Data erasure obligations subject to statutory retention overrides.

---

## 2. Document Vault Architecture

The document vault (`src/lib/security/document-vault.ts`) isolates sensitive KYC files, contract agreements, and financial statements from application logs and standard databases:

```mermaid
flowchart TD
    A[Client File Upload: OVD / Bank Statement / CA Cert] --> B[MIME-Type & Magic Byte Validation]
    B --> C[File Size Enforcement: Max 10MB]
    C --> D[Simulated Antivirus / Antimalware Scan]
    D --> E[Compute SHA-256 Digest of File Content]
    E --> F[AES-256-GCM Envelope Encryption]
    F --> G[Store Encrypted Payload in Vault Storage]
    F --> H[Record Metadata & Digest in kyc_documents]
    H --> I[Issue Short-Lived Tokenized Access URL]
```

### 2.1 File Validation Invariants
1. **Permitted File Formats**: Strictly limited to `application/pdf`, `image/jpeg`, and `image/png`. Executable formats (`.exe`, `.sh`, `.bat`), scripts (`.js`, `.py`), or macro-enabled documents (`.xlsm`) are rejected immediately with HTTP 415 `UNSUPPORTED_MEDIA_TYPE`.
2. **File Size Ceiling**: Capped at **10 MB (10,485,760 bytes)** per file to prevent Denial of Service (DoS) attacks on storage buffers.
3. **Malware Scanning Simulation**: Every uploaded payload is verified clean prior to encryption and persistence.

---

## 3. Cryptographic Storage & Tokenized Access

### 3.1 Encryption at Rest (AES-256-GCM)
- Every stored file payload is encrypted using authenticated AES-256 in Galois/Counter Mode (GCM).
- An initialization vector (IV, 96 bits) and authentication tag (128 bits) are stored alongside the ciphertext.
- Master keys are managed via hardware security modules (HSM) or cloud KMS in production; simulated via secure environment variables in local sandbox mode.

### 3.2 Short-Lived Tokenized Access URLs
- Direct file URLs or public S3 bucket links are never exposed to clients or admin browsers.
- Download access is granted through **time-bounded HMAC-signed tokens**:
  - Expiration: **15 minutes (900 seconds)**.
  - Authorized Roles: Only the document owner (`BORROWER` / `LENDER`) or authorized administrative staff (`COMPLIANCE`, `UNDERWRITING`, `AUDITOR`) with active session credentials.
  - Audit Logging: Every document access event records `viewer_id`, `document_id`, `timestamp`, and `ip_address`.

---

## 4. Statutory 5-Year Record Retention Policy

Under PMLA Section 12(1) and RBI KYC Master Directions §58, the platform enforces an automated statutory retention calendar:

```mermaid
timeline
    title PMLA 5-Year Statutory Retention Timeline
    Account Active : All KYC, contracts & transaction ledgers retained indefinitely
    Account Closure : Borrower pays off final loan OR Lender withdraws all capital
    Year 1 - Year 5 : Strict statutory lock; right-to-erasure legally blocked
    Year 5 + 1 Day : Automated archival evaluation; customer can request permanent deletion
```

### Statutory Override Over DPDP Erasure
If a customer submits a Data Subject Erasure Request under the DPDP Act 2023, the `PrivacyGovernanceService` checks:
$$\text{RetentionLock} = \begin{cases} 
\text{ACTIVE}, & \text{if Active Loans Exist} \\
\text{LOCKED}, & \text{if Closed Date} < 5 \text{ Years Ago} \\
\text{ELIGIBLE}, & \text{if Closed Date} \ge 5 \text{ Years Ago and No Pending Disputes}
\end{cases}$$

If $\text{RetentionLock} \ne \text{ELIGIBLE}$, the erasure request is rejected with legal notice citing **PMLA Section 12(1)** and **DPDP Act Section 8(7)**.
