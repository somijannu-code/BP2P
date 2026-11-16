# Income-Tax Act, 2025 Section 262 & RBI KYC (2025) PAN Reference Correction

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Primary Legal Sources:** Income-tax Act, 2025 (Gazette `2025/265620.pdf`, commenced 1 April 2026) Section 262; RBI Master Direction – KYC Directions, 2025 (`RBI/DOR/2025-26/361`) Paragraph 17 & Subparagraph 17(10)  
**Date:** 16 November 2026  

---

## 1. Executive Summary & Forensic Modernization

A critical legal accuracy issue in earlier phases was the ongoing citation of the **Income Tax Act, 1961 Section 139A** and Rule 114B of the Income Tax Rules, 1962.

Effective **1 April 2026**, the historic Income-tax Act, 1961 was repealed and superseded by the **Income-tax Act, 2025**. Under this modernized statutory framework, provisions governing the Permanent Account Number (PAN) are codified in **Section 262**.

Phase 7.2.4 replaces all obsolete 1961 Act citations with Section 262 of the Income-tax Act, 2025, and resolves two significant legal misconceptions regarding PAN collection and verification in peer-to-peer lending platforms.

---

## 2. Analysis of Operative Legal Provisions

### 2.1 Income-tax Act, 2025 Section 262 (Permanent Account Number)
- **Commencement Date:** 1 April 2026.
- **Statutory Text & Scope:** Section 262 provides for the allotment, quotation, and authentication of the Permanent Account Number in respect of transactions specified by the Central Board of Direct Taxes (CBDT) and for persons entering into financial contracts above prescribed monetary limits.
- **Does Section 262 Create a Direct Statutory Mandate on the Software Platform?**
  - Section 262 imposes an obligation on the *person entering into the transaction* to quote PAN, and on the *financial institution* receiving the document to ensure quotation.
  - It does **not** directly command an unlicensed software platform to harvest PAN from every website visitor or registered user.
  - It creates a compliance condition for financial transactions exceeding statutory thresholds (e.g. loans or investments exceeding ₹50,000).

### 2.2 RBI Master Direction - KYC Directions, 2025 Paragraph 17(10)
Paragraph 17 of the 2025 KYC Directions (`RBI/DOR/2025-26/361`) governs Customer Due Diligence procedures for individual customers. 

Subparagraph **17(10)** establishes:
> *"In case the customer submits PAN, the Regulated Entity (RE) shall verify the same through the verification facility provided by the issuing authority."*

#### Critical Legal Demarcation:
1. **Conditional Verification vs Universal Collection:** Subparagraph 17(10) establishes a **conditional verification duty**: *if* the customer submits a PAN, the reporting entity *must verify it* using the issuing authority's facility (Protean / NSDL e-Gov).
2. **No Universal PAN Collection Obligation:** The KYC Directions do **NOT** establish a universal mandate that every customer must provide a PAN to access financial platforms. Where an individual does not possess a PAN, statutory alternatives (such as Form 60 under Income Tax Rules, or other Officially Valid Documents like masked Aadhaar XML or Voter ID) are legally recognized.
3. **Rejection of Manufactured Universality:** Phase 7.2.4 explicitly repudiates earlier developer claims that "every P2P customer is universally required by law to provide PAN".

---

## 3. Technical Deconstruction: Format Validation vs Verification

Phase 7.2.4 strictly separates three distinct operational stages of PAN processing:

```mermaid
flowchart LR
    Step1["Stage 1: Client Input & Regex Format Check<br/>('[A-Z]{5}[0-9]{4}[A-Z]{1}')<br/>Status: Local Platform Validation"] --> Step2["Stage 2: Quotation under IT Act 2025 §262<br/>(Transaction > ₹50k or Form 60 fallback)<br/>Status: Statutory Condition"]
    Step2 --> Step3["Stage 3: Issuing Authority Verification<br/>(Protean / NSDL e-Gov API under Para 17(10))<br/>Status: RE Verification Duty"]
```

1. **Stage 1: Algorithmic Format Validation (Local):**
   - Validates that the submitted string conforms to the 10-character alphanumeric structure.
   - Evaluates fourth character entity type (`P` for Individual, `C` for Company, `F` for Partnership, etc.).
   - This is an **internal platform data-integrity check**, not a statutory verification.
2. **Stage 2: Quotation under Section 262:**
   - Required for participants executing loans or investments above prescribed limits.
   - For individuals without PAN, platform allows Form 60 declaration.
3. **Stage 3: Issuing Authority Verification (Paragraph 17(10)):**
   - Live query to Protean / NSDL e-Gov API to verify name match, status (`OPERATIVE`), and date of birth.
   - This is the statutory requirement under Paragraph 17(10) binding the **Licensed NBFC-P2P**.

---

## 4. Sandbox vs Live Provider Status

In accordance with sandbox boundaries:
- **Sandbox Environment:** Operates using synthetic test vectors in `src/lib/kyc/adapters/pan-adapter.ts`. Real customer PANs are strictly prohibited.
- **Production Gate:** Live calls to the Protean API (`LIVE_PAN_VERIFICATION_ENABLED`) are permanently blocked by `RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION')` until the RBI Certificate of Registration is verified in production.
- **Classification in Purpose Registry:**
  - `processing_legal_basis`: `LEGAL_OBLIGATION`
  - `legal_basis_status`: `VERIFIED_LEGAL_OBLIGATION` (Conditional upon submission under Paragraph 17(10))
  - `responsible_entity_type`: `LICENSED_NBFC_P2P`
  - `regulatory_status`: `SANDBOX_PROVISIONAL`

---

## 5. Verification Evidence

1. **Database Schema:** Migration 012 updates `consent_purposes` for `PAN_VERIFICATION` to cite Income-tax Act, 2025 Section 262 and RBI KYC 2025 Paragraph 17(10).
2. **Automated Test Validation:** Tests 7, 8, and 9 in `tests/phase7.2.4-regulatory-reference-corrections.test.ts` verify:
   - Modernization to Income-tax Act, 2025 Section 262.
   - Verification is conditional under Paragraph 17(10).
   - Zero invention of a universal PAN collection obligation.
