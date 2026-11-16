# Database Security, PII Protection & Cryptographic Architecture
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  

---

## 1. Regulatory Context & Legal Compliance

In Indian fintech, consumer data protection is governed by strict statutory frameworks:
1. **UIDAI Aadhaar Act, 2016 (Section 29) & Aadhaar Regulations:**
   Prohibits the storage of raw 12-digit Aadhaar numbers in any database unless an authorized Aadhaar Data Vault (ADV) certified by UIDAI is operated. Storage of unmasked Aadhaar numbers is a non-bailable criminal offense.
2. **RBI Master Directions on Information Technology Framework for NBFCs:**
   Mandates data encryption in transit and at rest for all personally identifiable financial information (PIFI).
3. **Digital Personal Data Protection Act (DPDP Act), 2023:**
   Imposes data minimization and purpose limitation mandates for citizen identity records.

---

## 2. Data Classification Matrix

| Classification Level | Examples | Storage Requirement | Masking / Transformation |
|---|---|---|---|
| **Restricted (PII)** | Aadhaar Number | **NEVER STORE RAW** | Mask to `XXXX-XXXX-1234` |
| **Restricted (Financial)** | Bank Account Number, IFSC | Encrypted at Rest | AES-256-GCM Envelope Encryption |
| **Confidential** | Permanent Account Number (PAN) | Masked + Blind Indexed | Mask to `BNZPR****K`, Blind Index (HMAC-SHA256) |
| **Internal** | Credit Bureau Score, FOIR, KYC logs | Plaintext with RBAC | Accessible only to authorized underwriting roles |
| **Public** | Loan Product T&C, Interest Ranges | Plaintext | Publicly queryable |

---

## 3. Cryptographic Implementation (`src/lib/security/crypto.ts`)

### 3.1 UIDAI Section 29 Compliant Aadhaar Masking
Under UIDAI regulations, platforms receiving DigiLocker or offline XML e-KYC must immediately redact the first 8 digits of the Aadhaar number, leaving only the last 4 digits visible:

```typescript
SecurityCrypto.maskAadhaar('543210987654') // Output: "XXXX-XXXX-7654"
SecurityCrypto.maskAadhaar('1234-5678-9012') // Output: "XXXX-XXXX-9012"
```
The raw 12 digits are discarded from memory immediately after verification. The database column `kyc_verifications.masked_aadhaar` stores only the masked format.

### 3.2 PAN Masking & Deterministic Blind Indexing
PAN numbers are essential for deduplication (preventing a borrower or lender from registering duplicate accounts under multiple mobile numbers) and tax deduction (TDS).

Storing raw PAN in plaintext exposes user identity. Storing only encrypted PAN prevents database-level uniqueness lookups (`SELECT * WHERE pan = ?`).

The platform resolves this using a **HMAC-SHA256 Blind Index**:
1. **Blind Index Generation:**
   $$\text{BlindIndex} = \text{HMAC-SHA256}(\text{NormalizedPAN}, \text{APP\_SECRET\_KEY})$$
   - Generates a fixed 64-character deterministic hexadecimal string.
   - Case-insensitive (`bnzpr1234k` produces the exact same hash as `BNZPR1234K`).
   - Irreversible: the raw PAN cannot be derived from the blind index.
2. **Masked PAN Display:**
   For UI and statement presentation, PAN is masked to the 5-character prefix and 1-character suffix (`BNZPR****K`).

### 3.3 AES-256-GCM Envelope Encryption
For sensitive data that must be recovered in plaintext (e.g. beneficiary bank account number during trustee escrow transfer):
1. **Cipher:** `AES-256-GCM` (Galois/Counter Mode).
2. **Initialization Vector (IV):** 16-byte cryptographically secure random bytes generated per encryption call (`crypto.randomBytes(16)`). No IV is ever reused.
3. **Authentication Tag:** 16-byte GCM authentication tag verifies data integrity and prevents ciphertext tampering.

```typescript
export interface EncryptedPayload {
  ivHex: string;
  ciphertextHex: string;
  authTagHex: string;
}
```

---

## 4. Database Access Control & Least Privilege (RBAC)

In live PostgreSQL environments:
- **Application User (`p2p_app`):** Granted `SELECT`, `INSERT`, `UPDATE` on business tables. Denied `DROP`, `ALTER`, or `TRUNCATE`.
- **Migration User (`p2p_migrator`):** Used strictly by CI/CD during migration execution; granted `DDL` permissions.
- **Reporting User (`p2p_read_only`):** Restricted strictly to `SELECT` on non-PII tables for business intelligence and regulatory reporting.
