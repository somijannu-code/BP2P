# REGULATORY CLAIMS & CONSUMER DISCLOSURE AUDIT

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** User Interface, Footers, Modals & Marketing Statements  
**Status:** **AUDITED, REMEDIATED & ENFORCED**  

---

## 1. Executive Summary & Audit Mandate

In fintech platforms operating under regulatory sandboxes or during phased pre-production development, customer-facing interfaces must maintain absolute truthfulness regarding regulatory status, banking partner integrations, and financial returns.

Under:
- **Consumer Protection Act, 2019**: Sections 2(28) and 10 regarding misleading advertisements and unfair trade practices.
- **RBI Master Directions – NBFC-P2P (2017 / 2024 Amendments)**: Paragraph 12 regarding transparency and mandatory risk disclosures.
- **Advertising Standards Council of India (ASCI) Guidelines for Financial Services**: Mandatory prominent risk warnings and prohibition of guaranteed return representations.

The Phase 6.1 independent audit conducted an adversarial sweep of all frontend components, API response payloads, and documentation to identify and eliminate unverified, misleading, or deceptive claims.

---

## 2. Inventory of Remediated Regulatory & Product Claims

| # | Prior / Disallowed Claim | Identified Location | Legal & Factual Issue | Phase 6.1 Remediation Applied |
| :--- | :--- | :--- | :--- | :--- |
| **1** | *"RBI Registered NBFC-P2P"* or *"Licensed by Reserve Bank of India"* | Global Navbar, Footer | The repository is a local development testbed, not an entity holding a Certificate of Registration (CoR) from RBI. | Replaced with: **"LenDenClub P2P Platform • Sandbox Development Testbed (Not a Live RBI Regulated Entity)"** |
| **2** | *"ICICI Bank Production Escrow Live"* | Escrow Integration Screen, Header | Implies live banking APIs and live money movement. Integrations are currently sandbox/mock adapters. | Replaced with: **"ICICI Trustee Escrow (Sandbox Testbed Adapter • Zero Real Money Movement)"** |
| **3** | *"Instant Sanction & Disbursal in 2 Minutes"* | Borrower Application Wizard, Dashboard | In Model A, loans require manual review, underwriting scorecards, and explicit lender syndication. Instant disbursal is legally impossible. | Replaced with: **"Transparent 10-Stage Manual Origination & Verification Workflow"** |
| **4** | *"Guaranteed 12% to 15% Annualized Returns"* | Lender Marketplace, Promo Banners | Expressly prohibited by RBI P2P Master Directions; P2P lending carries capital risk with zero return guarantee. | Replaced with: **"Simulated Weighted Average Yield • Capital at Risk • Model A Non-Guaranteed Debt"** |
| **5** | *"Tamper-Proof Cryptographic Signature"* | NOC Viewer, Settlement Confirmation | The generated hash is an internal SHA-256 digest, not an IT Act Section 10A CCA-licensed PKI digital signature. | Replaced with: **"SHA-256 Document Integrity Digest (Database Match) • Section 10A IT Act Disclaimer"** |
| **6** | *"Fractional Matching Peer Portfolio (FMPP) Auto-Invest"* | Old Navigation, `/api/fmpp/invest` | Violates Model A operating rules and RBI August 2024 directions prohibiting automated pooling/sweeps. | **Decommissioned completely.** Route returns HTTP 403 Forbidden with Model A explanation. |
| **7** | *"Live NACH eMandate Active"* | Repayments Console, Mandates Tab | Presentation of debits is simulated; no live NPCI Sponsor Bank clearing is wired. | Replaced with: **"Sandbox NACH Simulation Mode (Pre-Approved Mock Presentation)"** |
| **8** | *"Real-Time CIBIL / Experian Credit Bureau Verification"* | Borrower Underwriting Tab | Calls are handled via internal mock bureau scorecards. | Replaced with: **"Sandbox Credit Bureau Simulator (Pre-Configured Scorecard Profiles)"** |
| **9** | *"Unmasked Borrower Bank Account Details"* | Statement Modal, Servicing View | Violates DPDP Act 2023 and P2P confidentiality directions. | **Masked to standard format**: `XXXXXXXXXXXX1234` and `XXXXX1234X`. |
| **10** | *"Instant Marketplace Listing"* | Borrower Application Success Screen | Suggests immediate listing without manual credit review. | Replaced with: **"Application Submitted for Manual Credit Committee Review"** |

---

## 3. Mandatory Statutory Risk Disclosures (Implemented)

In compliance with Paragraph 12 of the RBI NBFC-P2P Master Directions, the following affirmative risk disclosures have been permanently embedded in customer-facing interfaces:

### Lender Interface Disclosure (`ManualMarketplaceView.tsx` & `LenderServicingDashboard.tsx`)
> **Statutory RBI Risk Warning (Paragraph 12, NBFC-P2P Directions)**:  
> *"Peer-to-peer lending is not a deposit product. Investment involves risk of capital loss. The platform does not guarantee any return on investment nor does it provide credit guarantee or insurance. Reserve Bank of India does not accept any responsibility or guarantee about the present position as to the financial soundness of the platform or for the correctness of any of the statements or representations made or opinions expressed. Slices are capped at ₹50,000 per borrower."*

### Borrower Interface Disclosure (`BorrowerDashboard.tsx`)
> **Borrower Transparent Journey Disclaimer**:  
> *"All loan applications are evaluated against our deterministic credit risk matrix. Submitting an application does not guarantee funding. Loan fulfillment depends on explicit lender syndicate participation under Model A manual marketplace rules. Repayments are strictly tracked and reported to credit information companies."*

---

## 4. Decommissioning of Non-Compliant Prototype Routes

### Route: `/api/fmpp/invest`
- **Previous Function**: Accepted arbitrary investment amounts and automatically allocated funds across a pool of borrowers without explicit individual selection.
- **Regulatory Conflict**: Expressly prohibited under RBI's August 2024 amended directions banning auto-invest sweeps and platform-managed pooled portfolios.
- **Phase 6.1 Action**: The endpoint was permanently severed and converted into an explicit rejection barrier:
  ```json
  {
    "error": "Forbidden",
    "code": "MODEL_A_INVARIANT_ENFORCED",
    "message": "FMPP / Auto-Invest pooling is decommissioned. LenDenClub operates strictly under Model A (Manual Marketplace with explicit lender affirmative consent for each individual loan slice).",
    "regulatory_reference": "RBI Master Direction - NBFC-P2P August 2024 Amendments"
  }
  ```

---

## 5. UI Remediation Inspection Checklist

- [x] **Global Footer**: Displays *"LenDenClub Institutional P2P Platform • Sandbox Testbed Mode • Zero Real Money Movement"*.
- [x] **Marketplace**: Affirmative Consent modal requires explicit click-through before any slice commitment.
- [x] **NOC Certificate**: Features explicit green banner: *"Sandbox NOC • Tamper-Evident SHA-256 Digest • IT Act Section 10A Disclaimer"*.
- [x] **Account Masking**: All bank account numbers, PANs, and Aadhaar numbers rendered with masked tokens.
- [x] **Return Representation**: Yields labeled as *"Target Yield (Unhedged, Non-Guaranteed)"*.
