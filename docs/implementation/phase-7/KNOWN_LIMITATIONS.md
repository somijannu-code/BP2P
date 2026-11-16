# KNOWN LIMITATIONS & PRODUCTION PREREQUISITES (PHASE 7)

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Environment:** Google Antigravity Local Development Sandbox  
**Audit Scope:** Codebase, Database Schema, Adapters, and Security Invariants  
**Status:** **DISCLOSED & CATALOGED**  

---

## 1. Regulatory Status & Authority Limitations

1. **Certificate of Registration (CoR) Not Yet Granted**:
   - The platform codebase implements full architectural alignment with the **RBI NBFC-P2P Master Directions 2025**.
   - However, in this development sandbox, no formal legal Certificate of Registration (CoR) has been issued by the Reserve Bank of India.
   - Operating Mode: All workflows execute under `REGULATORY_ENVIRONMENT=sandbox`. Live financial activity is strictly prohibited and fails closed.

2. **Absence of Live Regulatory Filing Transmissions**:
   - The platform provides data mapping for quarterly regulatory reporting, but automated machine-to-machine submissions to the RBI XBRL / ORFS / DWH portal are mocked.

---

## 2. External Provider & Adapter Limitations

| Integration Point | Current Sandbox State | Production Prerequisite |
| :--- | :--- | :--- |
| **NSDL / Protean PAN API** | Local format, checksum, and 4th-character entity simulator. | Commercial API lease agreement with Protean eGov Technologies Ltd. |
| **NPCI Penny Drop (IMPS)** | Local IFSC validator, UTR generator, and fuzzy name matcher. | Direct banking API contract with an authorized sponsor bank (e.g., ICICI/HDFC/Axis). |
| **UIDAI Digilocker XML** | Zero raw 12-digit Aadhaar storage, masked string generator, SHA-256 XML digest simulator. | Onboarding as an authorized Requester Organization with MeitY and Digilocker. |
| **CERSAI CKYCR Registry** | Search and retrieval simulator of 14-digit CKYC numbers. | Institutional CKYCR reporting credentials and SFTP / API access from CERSAI. |
| **Credit Bureaus (CIBIL/Experian)** | Deterministic synthetic CIR generator and multi-platform exposure calculator. | Direct membership agreements with all four CICs under CICRA 2005. |
| **Sanctions & PEP Watchlists** | In-memory indexing of UN 1267/1988/1718, MHA UAPA, and domestic PEP profiles. | Integration with commercial real-time AML screening providers (e.g., World-Check, Dow Jones, LexisNexis). |

---

## 3. Cryptographic Key Management & Storage Boundaries

1. **Local Filesystem Document Vault**:
   - In local development mode, encrypted documents are stored on the local disk filesystem (`/Users/apple/Downloads/lendenclub-p2p-platform/.vault`).
   - In production, documents must be transitioned to cloud object storage (e.g. AWS S3, Google Cloud Storage) with server-side envelope encryption and Hardware Security Module (HSM) master key management.
2. **Encryption Key Material**:
   - Master AES-256 keys are currently loaded from environment variables (`DOCUMENT_VAULT_ENCRYPTION_KEY`). In production, keys must be managed dynamically by AWS KMS or HashiCorp Vault with strict key rotation policies.

---

## 4. Operational & Organizational Prerequisites

1. **Board-Approved Policies**:
   - Customer Acceptance Policy (CAP).
   - Customer Identification Procedure (CIP).
   - Risk Management and AML/CFT Policy.
   - Customer Grievance Redressal Policy.
2. **Statutory Appointments**:
   - Principal Officer (PO) under PMLA Section 13.
   - Designated Director under PMLA Rules.
   - Grievance Redressal Officer (GRO) under RBI P2P Directions §13.
   - Data Protection Officer (DPO) under DPDP Act 2023.
3. **Internal Audit & VAPT**:
   - Prior to commercial launch, a CERT-In empanelled auditor must perform comprehensive Vulnerability Assessment and Penetration Testing (VAPT) on all onboarding APIs and administrative portals.
