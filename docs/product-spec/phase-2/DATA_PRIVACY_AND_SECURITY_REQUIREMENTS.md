# Data Privacy & Security Requirements Specification

**Document Reference:** `docs/product-spec/phase-2/DATA_PRIVACY_AND_SECURITY_REQUIREMENTS.md`  
**Classification:** Information Security, DPDP Act & UIDAI Compliance Architecture  
**Governing Standard:** Digital Personal Data Protection (DPDP) Act 2023, Aadhaar Act 2016 (Section 29), RBI Master Direction on IT Governance (2023), OWASP API Security Top 10 (2023)  
**Design Mandate:** Zero-Trust Architecture; Field-Level Envelope Encryption; Strict India Data Residency

---

## 1. Regulatory Baseline & Privacy Framework

Under the **Digital Personal Data Protection (DPDP) Act, 2023** and RBI IT Governance Directions, the platform acts as a **Data Fiduciary** handling sensitive financial personal data. The platform must maintain strict data minimization, purpose limitation, notice and consent management, and breach notification capabilities.

---

## 2. Data Classification Taxonomy

All platform data is classified into four security tiers:

| Tier | Category | Examples | Storage Standard | Access Permission |
|:---:|:---|:---|:---|:---|
| **Tier 1** | **Restricted Identity Data (UIDAI / PII)** | Masked Aadhaar (`XXXX-XXXX-1234`), PAN, Bank Account Number, IFSC | **AES-256-GCM Field-Level Encryption** + Blind HMAC Index | Authorized Compliance / Ops ONLY; strictly masked in UI |
| **Tier 2** | **Confidential Financial Data** | Credit Bureau Reports, Bank Statements, Ledger Journals, Income | **Database Encryption at Rest (TDE)** + KMS Managed Keys | Credit Underwriters, Finance Officers, Respective Customer |
| **Tier 3** | **Internal Operational Data** | Loan Status, Risk Grades, Anonymized Listings, Application Logs | Transparent Disk Encryption + Private VPC | Internal Service Workers, Support, Authenticated Lenders |
| **Tier 4** | **Public Data** | Marketing Content, Regulatory Disclosures, General FAQs | HTTPS / CDN Public Cache | Unrestricted Public Access |

---

## 3. Strict Aadhaar & PAN Security Protocol

### 3.1 Aadhaar Act Section 29 Compliance
- **Prohibition of 12-Digit Storage:** The platform **must never** store, transmit, or cache full 12-digit Aadhaar numbers in any operational database, log file, or cache tier.
- **Masking Mandate:** All database columns, UI screens, and PDF renders display only the last 4 digits: `XXXX-XXXX-1234`.
- **Reference Tokenization:** For full Aadhaar eKYC, the platform stores only:
  1. The Digilocker / UIDAI Transaction Reference Token (`ref_id`).
  2. The SHA-256 hash of the verified Aadhaar XML payload.
  3. The verification timestamp and cert thumbprint.

### 3.2 PAN & Bank Account Field-Level Encryption (Envelope Encryption)
To protect financial identifiers:
1. **Envelope Encryption:** Each customer record is encrypted with a unique Data Encryption Key (DEK). The DEK is encrypted using a Master Key (KEK) stored in an India-hosted Key Management Service (AWS KMS Mumbai or HashiCorp Vault).
2. **Blind Indexing for Exact Matching:** To allow fast database lookups without decrypting data in memory, a deterministic HMAC-SHA256 hash of the normalized PAN is stored in an indexed column:
   ```sql
   CREATE TABLE participants (
     id BIGSERIAL PRIMARY KEY,
     pan_encrypted BYTEA NOT NULL,        -- AES-256-GCM encrypted ciphertext
     pan_blind_index VARCHAR(64) UNIQUE,  -- HMAC-SHA256(pan, secret_salt)
     pan_masked VARCHAR(10) NOT NULL      -- "ABCDE****F"
   );
   ```

---

## 4. API Security, Authentication & Session Management

```mermaid
flowchart LR
    Client["Next.js Web / Mobile Client"] -->|HTTPS + TLS 1.3| WAF["Cloudflare Enterprise WAF"]
    WAF -->|DDoS & Bot Mitigation| Gateway["P2P Orchestration Gateway"]
    Gateway -->|JWT / JOSE Verification| Auth["Stateless Auth Interceptor"]
    Auth -->|Check RBAC Claims| Controller["Zod Payload Validation"]
    Controller -->|Rate Limit Check| Redis["Redis Token Bucket"]
    Controller -->|Sanitized Request| Services["Core Business Services"]
```

### 4.1 Stateless Authentication & Asymmetric Tokens
- **Algorithm:** Asymmetric RS256 or Ed25519 (EdDSA) using the `jose` library.
- **Token Claims:** Access tokens include `userId`, `role` (`LENDER`, `BORROWER`, `ADMIN`), `sessionId`, and `exp`.
- **Lifetimes:**
  - Access Token: 15-minute short expiry.
  - Refresh Token: 7-day rolling expiry stored in secure, `HttpOnly`, `SameSite=Strict` cookie.
- **Revocation:** Redis blacklist tracks revoked `sessionId` tokens upon logout or password reset.

### 4.2 API Rate Limiting (Redis Sliding-Window)
- Public Authentication & OTP Endpoints: 3 requests / minute / IP.
- Financial Mutation Endpoints (`/api/invest`, `/api/disburse`): 10 requests / minute / authenticated user.
- Marketplace Discovery Endpoints: 60 requests / minute / user.

---

## 5. Employee Access, Multi-Factor Authentication & Audit Trails

1. **Mandatory Multi-Factor Authentication (MFA):** 100% of employee sessions require Hardware Security Key (FIDO2 / WebAuthn) or TOTP authenticator. SMS OTP is prohibited for administrative access.
2. **Principle of Least Privilege:** Employees only receive the minimal database read permissions required for their specific workflow role (e.g., Credit Analyst can view credit reports, but cannot access bank disbursement tools).
3. **Immutable Audit Logging:**
   - All access to Tier 1 and Tier 2 customer data triggers an immutable audit log.
   - Logs are shipped in real time to write-once-read-many (WORM) storage.
   - Audit logs are retained for **7 years** in compliance with PMLA and RBI Directions.

---

## 6. Data Residency & Sovereignty

In strict compliance with the **RBI Circular on Storage of Payment System Data** and the **DPDP Act, 2023**:
1. **100% India-Hosted:** All production servers, databases, backups, Redis instances, and object storage buckets must reside physically within Indian data centers (e.g., AWS Mumbai `ap-south-1` or Google Cloud Mumbai/Delhi).
2. **Zero Cross-Border Mirroring:** Customer PII, loan agreements, and financial ledger data are strictly prohibited from replicating to overseas cloud regions.
3. **Secure Vendor Agreements:** All cloud and SaaS vendors must execute legally binding Data Processing Agreements (DPAs) confirming exclusive Indian hosting and adherence to Indian regulatory inspection authority.
