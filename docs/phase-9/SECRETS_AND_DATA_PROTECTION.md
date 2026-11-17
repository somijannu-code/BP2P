# Secrets Management, Configuration & Data Protection Specification

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Regulatory Standards:** Aadhaar Act 2016 §29, IT Act 2000 §43A & SPDI Rules 2011, DPDP Act 2023, RBI IT Framework  
**Date:** 2026-11-17  
**Status:** Pre-Production Security Baseline  

---

## 1. Secrets Management & Environment Configuration

### Strict Secrets Invariants:
1. **Zero Hardcoded Credentials:** No production credentials, private keys, API keys, or database passwords exist in source code, committed configuration files, documentation, or unit tests.
2. **Template Hygiene (`infrastructure/docker/.env.example`):** The repository template provides dummy variable names with descriptive format guidance. Example values use explicit development indicators (e.g., `dev_insecure_jwt_secret_min_32_chars_long_for_testing!`).
3. **Fail-Closed Startup Validation (`EnvironmentSecurityValidator`):** On startup in production mode (`NODE_ENV=production`), the application validates presence, key length (JWT >= 32 chars, AES-256 key == 64 hex chars), and rejects placeholder dev secrets.
4. **Environment Isolation:** Development, sandbox testing, and production environments maintain isolated configurations. Production keys are injected strictly at runtime via container secret mounts.

---

## 2. Customer PII & Identity Protection Architecture

### 2.1 Aadhaar Data Vault & Masking (Aadhaar Act Section 29)
- **Mandate:** Storage of full 12-digit Indian Aadhaar numbers in operational or reporting databases is strictly illegal unless operating an authorized Aadhaar Vault under UIDAI regulations.
- **Implementation:** `SecurityCrypto.maskAadhaar(rawAadhaar)` immediately strips the first 8 digits upon OCR extraction or input, outputting format `XXXX-XXXX-9012`.
- **Database Schema:** Column `aadhaar_masked VARCHAR(14)` in table `customer_kyc_verifications` stores only the masked format. The raw 12-digit input is discarded from memory immediately after verification.

### 2.2 PAN Storage, Masking & Deterministic Blind Indexing
- **Masking:** Displays `ABCDE****F` across all UI dashboards, statements, and operational consoles (`SecurityCrypto.maskPan`).
- **Storage:** PAN is encrypted at rest using AES-256-GCM authenticated encryption.
- **Queryability without Decryption:** To perform duplicate checks (e.g., preventing multiple loan applications by the same individual across platforms under RBI Paragraph 27), the system computes an HMAC-SHA256 blind index (`pan_blind_index = HMAC_SHA256(PAN, BLIND_INDEX_SALT)`). Queries execute as `SELECT * FROM participants WHERE pan_blind_index = $1`, completely eliminating bulk plaintext exposure in memory.

---

## 3. Cryptographic Document Vault (`DocumentVaultService`)

### 3.1 Encryption at Rest (AES-256-GCM)
- Every KYC file (PDF/JPEG/PNG up to 10MB) is encrypted using AES-256-GCM prior to disk or object store write.
- **IV Generation:** Unique, cryptographically random 12-byte (96-bit) IV generated per document via `crypto.randomBytes(12)` in compliance with NIST SP 800-38D.
- **Tamper Detection:** Generates a 128-bit (16-byte) Authentication Tag (`authTag`). Any bit modification in ciphertext or metadata results in decryption failure with an authentication exception.

### 3.2 Tokenized, Short-Lived Access Control
- Documents are never served through direct public URLs or unauthenticated file endpoints.
- Access requires a short-lived, HMAC-SHA256 signed access token (`expiresIn: 15 minutes`) cryptographically binding:
  - `documentId`
  - `requesterUserId`
  - `requesterRole`
  - `expirationTimestamp`
- Replay after expiration or cross-user token exchange throws `TOKEN_EXPIRED` or `TENANT_ACCESS_DENIED`.

---

## 4. Hardware Security Module (HSM) & Cloud KMS Limitation Disclosure

> [!WARNING]
> **Production Key Management Limitation Disclosure:**  
> In this local development sandbox, `DocumentVaultService.getKeyManagementStatus()` reports `status: 'NOT_INTEGRATED'` and `isProductionReady: false`.  
> Vault encryption keys are derived in software from local environment secrets.  
> **Production Release Blocker:** Transitioning from sandbox to live production strictly requires integrating a FIPS 140-2 Level 3 Hardware Security Module (HSM) or managed Cloud KMS (AWS KMS / GCP Cloud KMS) for master key envelope encryption.

---

## 5. Automated Log Sanitization & Sensitive Data Redaction

All application logging pipes through `EnvironmentSecurityValidator.sanitizeForLog()`, enforcing regex redaction:
- **PAN:** `/[A-Z]{5}[0-9]{4}[A-Z]/g` -> `ABCDE****F`
- **Aadhaar:** `/\b\d{4}\s?\d{4}\s?(\d{4})\b/g` -> `XXXX-XXXX-$1`
- **Authorization Tokens:** `/Bearer\s+[A-Za-z0-9-_=.]+/gi` -> `Bearer [REDACTED]`
- **Passwords & Secrets:** Any JSON key matching `*password*`, `*secret*`, `*token*`, or `*privatekey*` -> `[REDACTED]`.
