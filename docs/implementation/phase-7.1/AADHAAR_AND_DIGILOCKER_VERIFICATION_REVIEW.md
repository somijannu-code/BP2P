# AADHAAR & DIGILOCKER VERIFICATION: EVIDENCE ARCHITECTURE & STATUS TAXONOMY

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/kyc/adapters/aadhaar-adapter.ts`, `src/components/onboarding/CustomerVerificationTracker.tsx`  
**Governing Authorities & Regulations:**
1. Aadhaar (Targeted Delivery of Financial and Other Subsidies, Benefits and Services) Act, 2016, Section 8A & Section 29
2. Aadhaar and Other Laws (Amendment) Act, 2019
3. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Section 16, 17 & 18
4. Information Technology (Preservation and Retention of Information by Intermediaries Providing Digital Locker Facilities) Rules, 2016
**Date:** November 2026  
**Status:** **REMEDIATED & CRYPTOGRAPHICALLY AUDITED**

---

## 1. Statutory Grounding & The "Aadhaar Verified" Misconception

Under Section 29 of the Aadhaar Act, 2016, no core biometric information, nor any unmasked 12-digit Aadhaar number, may be stored by an entity that is not an authorized Authentication User Agency (AUA) or KYC User Agency (KUA) registered directly with the Unique Identification Authority of India (UIDAI).

NBFCs and P2P platforms perform customer verification via **Offline Verification** as defined in Section 8A of the Aadhaar Act, primarily utilizing:
1. XML file download via DigiLocker (signed by MeitY / DigiLocker).
2. Aadhaar Paperless Offline e-KYC ZIP/XML (digitally signed by UIDAI).

### Audit Finding: The SHA-256 Authenticity Fallacy
In the Phase 7 implementation, the Aadhaar adapter parsed an XML string, computed its SHA-256 checksum, and returned:
```typescript
// INACCURATE (Phase 7):
{
  status: 'VERIFIED',
  verificationMethod: 'DIGILOCKER_XML',
  notes: 'Aadhaar identity verified via cryptographic XML hash'
}
```
**The Legal & Technical Defect:**
A SHA-256 digest is merely a tamper-detection hash of local file bytes. It proves that the file has not been altered since the hash was generated. It **does not prove that the file was issued by UIDAI or DigiLocker**! Anyone can construct a fake XML document containing arbitrary names and dates of birth, compute its SHA-256 hash, and pass a superficial hash check.

Authenticity under Section 8A requires:
1. Parsing the enveloped `ds:Signature` (XML-DSig standard).
2. Extracting the `X509Certificate` from the signature block.
3. Validating the certificate chain back to UIDAI's Root CA or the National Informatics Centre (NIC) Root CA.
4. Verifying the RSA-SHA256 signature over the canonicalized SignedInfo node.

---

## 2. Remediated Truthful Verification State Taxonomy

In a local development environment without direct, authorized HSM connectivity to UIDAI production roots, claiming `VERIFIED` or `OFFICIALLY VALIDATED BY UIDAI` is misleading.

Phase 7.1 establishes an evidence-based, truthful status taxonomy across both backend and UI:

| Status Code | Plain-English Label | Meaning & Technical Boundary |
| :--- | :--- | :--- |
| `NOT_SUBMITTED` | *Not Submitted* | No Aadhaar documentation has been provided by the user. |
| `DOCUMENT_RECEIVED` | *Document Received* | File received and basic XML structure parsed. |
| `DOCUMENT_INTEGRITY_CHECKED` | *Integrity Verified* | File format valid and local SHA-256 digest calculated. |
| `SANDBOX_SIMULATED` | *Sandbox Verification (Simulated)* | Signature check executed against sandbox test certificates; **not** a production UIDAI validation. |
| `ISSUER_VALIDATION_PENDING` | *Issuer Validation Pending* | Production queue state awaiting certificate chain resolution. |
| `REJECTED` | *Verification Failed* | Malformed XML, invalid mask, or cryptographic failure. |

---

## 3. Strict Prohibitions & Data Protection Safeguards

### 3.1 Prohibited Processing of Raw Aadhaar
The system strictly enforces a zero-tolerance policy against the ingress or persistence of raw 12-digit Aadhaar numbers:
1. **Input Validation:** Any input matching `/^[0-9]{12}$/` is immediately rejected with an exception: `Raw 12-digit Aadhaar submission is prohibited under Section 29 of the Aadhaar Act, 2016. Submit only masked Aadhaar or DigiLocker XML.`
2. **Masking Format:** Only masked strings complying with `XXXX-XXXX-1234` (where only the last 4 digits are revealed) are stored in the database.
3. **Log Sanitization:** Sensitive identity fields are scrubbed from all logging pipelines and audit trails.

### 3.2 DigiLocker XML Signature Verification Pipeline
The remediated `AadhaarKycAdapter` implements structured validation stages:

```mermaid
flowchart TD
    XML_IN["DigiLocker XML Document"] --> MASK_CHECK{"Raw 12-digit Aadhaar present?"}
    MASK_CHECK -->|"Yes"| REJECT_RAW["Exception: Raw Aadhaar Prohibited (Sec 29)"]
    MASK_CHECK -->|"No"| HASH_CALC["Calculate SHA-256 Local Digest"]
    
    HASH_CALC --> ENV_CHECK{"FINANCIAL_ENVIRONMENT"}
    ENV_CHECK -->|"sandbox"| SIMULATE["Validate XML Structure & Mock Signature -> Status: SANDBOX_SIMULATED"]
    ENV_CHECK -->|"production"| LIVE_CHECK["Resolve X.509 Certificate Chain against UIDAI Root CA"]
    
    LIVE_CHECK --> SIG_VALID{"Valid Cryptographic Signature?"}
    SIG_VALID -->|"Yes"| PROD_VERIFIED["Status: ISSUER_VERIFIED"]
    SIG_VALID -->|"No"| SIG_FAIL["Status: REJECTED (Invalid Cryptographic Signature)"]
```

---

## 4. UI/UX Truthfulness Remediations

On the customer and admin interfaces:
- The misleading green badge `AADHAAR VERIFIED` was eliminated.
- In its place, the UI displays `DOCUMENT RECEIVED (SANDBOX SIMULATED)` with an explanatory tooltip:
  > *"Document integrity verified via local digest. Production deployment requires active UIDAI AUA/KUA gateway integration."*
- Masked UID displays strictly as `XXXX-XXXX-XXXX` with last 4 digits only.

---

## 5. Verification & Test Evidence

The remediated Aadhaar engine was verified in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Status Truthfulness:** Confirmed status returns `SANDBOX_SIMULATED` rather than misleading production claims.
- **Issuer Validation:** Validated distinction between sandbox simulation and production certificate checks.
- **Masking Enforcement:** Successfully verified that masked identifier is stored.
- **Raw Aadhaar Rejection:** Successfully tested that sending a 12-digit numeric string throws an explicit Section 29 security exception.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `03_borrower_kyc_tracker.png`: Displays Aadhaar verification status as `SANDBOX_SIMULATED` with masked display.
- `05_aadhaar_digilocker_verification.png`: Detailed verification breakdown showing XML digest integrity, signature verification status, and sandbox environment disclosures.
