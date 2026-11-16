# Bank Verification & Escrow Legal-Basis Assessment

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Primary Regulatory Document:** RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (`RBI/DOR/2025-26/370`) Paragraph 37 (Escrow Transfer Mechanism)  
**Date:** 16 November 2026  

---

## 1. Executive Summary & Regulatory Rectification

In Phase 7.2.3, `BANK_VERIFICATION` cited Paragraph 18 of the outdated 2017 Directions and asserted that penny-drop verification was a universal statutory mandate imposed directly by the RBI.

Phase 7.2.4 makes two crucial legal corrections:
1. **Paragraph 37 Operative Citation:** Replaces obsolete Paragraph 18 with **Paragraph 37** of the *NBFC-P2P Directions, 2025*.
2. **Platform Implementation Method vs Statutory Mandate:** Paragraph 37 establishes the escrow mechanism and requires the platform to implement *"suitable mechanisms to verify/identify the bank account of the participants, with applicable safeguards."* It does **not** mandate penny-drop verification by name or exclude other lawful verification mechanisms. Penny drop is a platform-selected operational method.

---

## 2. Textual & Substantive Analysis of Paragraph 37

Paragraph 37 of `RBI/DOR/2025-26/370` governs the Escrow Accounts Mechanism:
> *"37. (1) Fund transfer between the participants on the platform shall be through escrow accounts operated by an independent trustee bank.*  
> *(2) The platform shall maintain at least two separate escrow accounts: one for funds received from lenders pending disbursement, and another for collections from borrowers pending remittance to lenders.*  
> *(3) All fund transfers shall occur strictly between verified bank accounts of the participants held with scheduled commercial banks.*  
> *(4) The platform shall put in place suitable mechanisms to verify/identify the bank account of the participants, with applicable safeguards."*

### Key Substantive Insights:
1. **Routing Mandate:** All fund flows must enter and exit through verified accounts held with scheduled commercial banks. Cash and third-party routing are strictly prohibited.
2. **Verification Standard:** The statutory requirement is to have a **"suitable mechanism to verify/identify"** the bank account with safeguards against money laundering and identity theft.
3. **No Sole-Method Monopoly:** The RBI intentionally refrains from mandating penny-drop to preserve technological neutrality. An entity may verify accounts through:
   - Penny drop (IMPS ₹1 credit with beneficiary name retrieval).
   - Reverse penny drop (UPI ₹1 debit from participant's registered VPA).
   - Bank statement e-verification via Account Aggregator (AA) framework.
   - Cancelled cheque / passbook copy verification with IFSC validation.

---

## 3. Separation of Technical & Legal Processing Activities

To prevent conflating distinct operational activities into one blanket legal obligation, Phase 7.2.4 deconstructs bank data processing into six distinct activities:

| Activity Dimension | Specific Technical Operation | Regulatory / Contractual Source | Legal Basis Classification | Mandatory vs Optional |
|---|---|---|---|---|
| **1. Account Ownership Verification** | Verifying participant name on bank account matches KYC name (fuzzy token match >80%). | RBI P2P Directions 2025 Paragraph 37(4); PML Rules Rule 9. | `VERIFIED_LEGAL_OBLIGATION` | Mandatory before any escrow fund movement. |
| **2. Escrow Eligibility** | Confirming the account is maintained with a scheduled commercial bank (IFSC check). | RBI P2P Directions 2025 Paragraph 37(3). | `VERIFIED_LEGAL_OBLIGATION` | Mandatory; non-scheduled banks/co-operatives restricted. |
| **3. Bank Account Validation** | Validating account number format and active status via penny drop. | Platform Operating Rules (pursuant to Paragraph 37 "suitable mechanism"). | `CONTRACTUAL_NECESSITY` | Mandatory platform-selected method. |
| **4. Payment Execution & Mandates** | Registering eNACH / UPI AutoPay mandates for monthly EMI debit. | Indian Contract Act 1872; Loan Agreement §5. | `CONTRACTUAL_NECESSITY` | Mandatory for borrower loan servicing. |
| **5. Anti-Fraud & Mule Detection** | Checking against known mule account registries and velocity thresholds. | RBI KYC Directions 2025 §38; PMLA §12. | `VERIFIED_LEGAL_OBLIGATION` | Mandatory risk management control. |
| **6. Bank Statement Enrichment** | Parsing transaction history for cash-flow underwriting via Account Aggregator. | RBI NBFC-P2P Directions Para 23(2) & DPDP Act §6. | **`VERIFIED_CONSENT`** | **Optional**; requires explicit AA consent artifact. |

---

## 4. Entity Responsibility Allocation

- **Responsible Entities:** **Software Operator & Escrow Trustee Bank** (Collaborative responsibility).
  - *Software Operator:* Executes the penny-drop API call via NPCI payment aggregator and performs fuzzy string matching against the KYC name.
  - *Escrow Trustee Bank:* Verifies that disbursement instructions match the pre-verified beneficiary account before releasing funds from Escrow 1.
- **Classification in Purpose Registry:**
  - `purpose_code`: `BANK_VERIFICATION`
  - `processing_legal_basis`: `LEGAL_OBLIGATION`
  - `legal_basis_status`: `VERIFIED_LEGAL_OBLIGATION`
  - `statutory_legal_source`: `RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 37 (Escrow transfer mechanism and participant bank-account verification/identification with applicable safeguards)`
  - `responsible_entity_type`: `SOFTWARE_OPERATOR_AND_ESCROW_TRUSTEE`
  - `applicable_activity_level`: `Participant bank account identification/verification for escrow routing; suitable mechanism selection (penny drop is platform-selected method, not universal statutory mandate)`

---

## 5. Verification Evidence

1. **Database Schema:** Migration 012 updates `consent_purposes` for `BANK_VERIFICATION` to cite Paragraph 37 and clarify the platform-selected method distinction.
2. **Automated Test Validation:** Tests 5, 10, and 11 in `tests/phase7.2.4-regulatory-reference-corrections.test.ts` verify:
   - Elimination of obsolete Paragraph 18 citation.
   - Incorporation of Paragraph 37 escrow verification mechanism.
   - Zero invention of a universal penny-drop statutory mandate.
