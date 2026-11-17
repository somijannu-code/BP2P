# PHASE 10.1: CRYPTOGRAPHIC & SECURITY STANDARD CLASSIFICATION

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Focus Checkpoint:** Release Blocker `RB-19` (KMS / HSM Document Vault Envelope Encryption)  
**Status:** FOUR-WAY DECONFLICTION FORMALIZED (GATE PRESERVED FAIL-CLOSED)

---

## 1. Executive Summary & Problem Statement

In previous documentation iterations, Release Blocker `RB-19` (summarized in Phase 10 as `RB-06`) was labeled with authorities such as *"FIPS 140-2 Level 3 / RBI Encryption Mandates"*.

This description conflated Indian statutory requirements with U.S. National Institute of Standards and Technology (NIST) engineering standards and cloud vendor hardware certifications. To ensure legal accuracy and regulatory audit defensibility, this document establishes a rigorous **four-way separation of cryptographic authority**.

---

## 2. Four-Way Authority & Standard Deconfliction

```
+---------------------------------------------------------------------------------------------------------+
|                                  FOUR-WAY CRYPTOGRAPHIC CLASSIFICATION                                  |
+------------------------------------+--------------------------------------------------------------------+
| Classification Dimension           | Governing Entity & Precise Scope                                   |
+------------------------------------+--------------------------------------------------------------------+
| 1. Statutory / Regulatory Baseline | RBI IT Governance Directions 2023; IT Act 2000 §43A & SPDI Rules  |
| 2. Internal Engineering Standard   | LenDenClub Architectural Security Standard (NIST FIPS 140-2 L3)    |
| 3. Vendor Certification Requirement| Third-Party NIST CMVP Certificate held by Cloud Provider (AWS/GCP) |
| 4. Infrastructure Dependency       | Managed Cloud KMS CMK, IAM Role Custody & Envelope Encryption Keys |
+------------------------------------+--------------------------------------------------------------------+
```

### 2.1. Dimension 1: Statutory and Regulatory Obligations (RBI & Indian Law)
- **Governing Directives:**
  - **RBI Master Direction on Information Technology Governance, Risk, Controls and Assurance Practices, 2023** (Chapter IV: Information Security, §14 Cryptography & Key Management).
  - **Reserve Bank of India Cyber Security Framework for NBFCs** (Annex A: Encryption at Rest & Key Management).
  - **Information Technology Act, 2000** (Section 43A) & **SPDI Rules, 2011** (Reasonable Security Practices).
  - **Digital Personal Data Protection Act, 2023** (Section 8: Reasonable Security Safeguards to Prevent Personal Data Breach).
- **Statutory Mandate Scope:**
  - Indian regulations prescribe **principle-based cryptographic safeguards**: all sensitive personal data, customer banking credentials, and financial transaction logs must be strongly encrypted at rest using industry-accepted algorithms (e.g., AES-256-GCM), with secure key generation, custody segregation, and automated key lifecycle rotation.
  - **Legal Finding:** The text of the RBI Directions does **not** specify "FIPS 140-2 Level 3" by name. Treating FIPS 140-2 as an explicit Indian statutory mandate was a legal misclassification.

---

### 2.2. Dimension 2: Internal Security Engineering Standard (LenDenClub Policy)
- **Engineering Benchmark:** **NIST FIPS 140-2 Level 3 (or FIPS 140-3)**
- **Technical Adoption Rationale:**
  - To exceed statutory requirements and guarantee institutional-grade defense-in-depth, LenDenClub engineering adopted **NIST FIPS 140-2 Level 3 Hardware Security Module (HSM) custody** as its internal gold standard.
  - Level 3 mandates physical tamper-resistant mechanisms, zero plain-text key export, identity-based authentication, and physical separation of sensitive cryptographic keys from general compute instances.

---

### 2.3. Dimension 3: Vendor Certification Requirements
- **Third-Party CMVP Validation:**
  - The underlying cryptographic hardware deployed in production (e.g., AWS CloudHSM, Google Cloud HSM, Thales Luna HSM) must hold an active validation certificate issued by the **NIST Cryptographic Module Validation Program (CMVP)** conforming to FIPS 140-2 Level 3 or FIPS 140-3.
  - This is a vendor procurement constraint, verified via the cloud provider’s official compliance documentation.

---

### 2.4. Dimension 4: Production Infrastructure Dependencies
- **Runtime Enablers:**
  - Production deployment requires active provisioning of:
    1. Dedicated Cloud KMS Key Ring and Customer Managed Key (CMK) ARN.
    2. Least-privilege IAM service execution roles for encryption and decryption.
    3. Operational envelope encryption workflow (data encrypted with local DEK, DEK encrypted with CMK).
    4. Automated 365-day cryptographic key rotation policy.
- **Current Staging State:**
  - `DocumentVaultService.getKeyManagementStatus()` reports `status: 'NOT_INTEGRATED'` and `isProductionReady: false`.
  - In staging, master keys are derived via software in memory, explicitly preventing live document upload.

---

## 3. Preservation of Fail-Closed Gate & Zero Production Bypass

The clarification of FIPS as an internal engineering standard does **not** weaken the release gate:

```typescript
// Verified in tests/phase10-release-gates.test.ts (Gate 6)
const kmsStatus = DocumentVaultService.getKeyManagementStatus();
assert.strictEqual(kmsStatus.status, 'NOT_INTEGRATED');
assert.strictEqual(kmsStatus.isProductionReady, false);
```

Production document storage remains permanently gated until managed Cloud KMS / HSM custody is provisioned, validated, and signed off by the CISO.

---

## 4. Conclusion & Acceptance Status

The cryptographic classification is updated with four-way precision. FIPS 140-2 Level 3 is properly documented as an internal architectural benchmark, preserving all fail-closed gates without compromising regulatory clarity.

**Status: DECONFLICTION FORMALIZED & VERIFIED.**
