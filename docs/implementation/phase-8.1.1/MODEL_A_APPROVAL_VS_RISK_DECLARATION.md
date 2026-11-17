# Model A Individual Lender Approval vs Lender Risk Declaration

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 8.1.1 — Final RBI Paragraph Mapping Correction  
**Governing Provisions:** Paragraph 34 vs Paragraph 46 of RBI Master Direction 2025 (`RBI/DOR/2025-26/370`)  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Status:** FULLY DISENGAGED & FORMALLY STRUCTURED  

---

## 1. Executive Summary

A critical finding of the Phase 8.1 review was the conflation of the **Model A individual lender approval requirement** with the **statutory lender risk declaration**. Both were previously described under Paragraph 46.

In the **RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025**, the Reserve Bank of India establishes two distinct, independent legal regimes:
1. **Paragraph 34:** Transaction-level individual lender approval before loan disbursement.
2. **Paragraph 46:** Platform-level and product-level explicit lender risk declaration under the Fair Practices Code.

This document formally distinguishes between the two requirements and details their implementation in LenDenClub's Model A architecture.

---

## 2. Textual and Legal Comparison

| Attribute | Paragraph 34: Individual Lender Approval | Paragraph 46: Explicit Lender Risk Declaration |
|:---|:---|:---|
| **RBI Master Direction Chapter** | **Chapter IV – Corporate Governance & Operational Instructions** | **Chapter V – Fair Practices Code** |
| **Statutory Text** | *"No loan shall be disbursed unless the lenders and the borrowers have been matched / mapped as per the board approved policy framed in terms of sub-paragraph (3) of paragraph 32, the individual lender(s) have approved the individual recipient(s) of the loan, and all concerned participants have signed the loan contract."* | *"An NBFC-P2P shall be required to obtain explicit declaration from the lenders stating that they have understood all the risks associated with the lending transactions and that the NBFC-P2P platform does not assure return of principal / payment of interest. The declaration shall also state that there exists a likelihood of loss of entire principal in case of default by a borrower. The NBFC-P2P platform shall not provide any assurance or guarantee for the recovery of loans. Further, the NBFC-P2P platform shall not promote peer to peer lending as an investment product with features like tenure linked assured minimum returns, liquidity options, etc."* |
| **Legal Nature** | **Condition Precedent to Disbursement:** Transactional condition that must be satisfied before any loan funds can move from Escrow 1 to the borrower. | **Informed Consent & Risk Disclosure:** Mandatory regulatory declaration regarding the fundamental nature of P2P lending. |
| **Target of Action** | Approval of the **individual recipient** of the loan by the individual lender. | Acknowledgment of **unsecured credit risk**, lack of guarantees, and absence of assured returns. |
| **Operational Workflow** | **Model A Manual Selection:** The lender inspects the specific anonymized borrower listing (BL-XXXX) and explicitly confirms the commitment slice. | **Fair Practices Disclosure:** The lender checks the statutory risk warning box on the platform and signs the standardized risk declaration. |
| **Regulatory Prohibition** | Prohibits **automated investment pooling, auto-invest sweeps, and algorithmic matching** where the platform decides who receives funds. | Prohibits **marketing P2P as a fixed deposit / guaranteed investment product** or promising liquidity options or guaranteed returns. |
| **Database Table** | `loan_allocations` & `lender_approvals` | `customer_consent_records` (`purpose_code = 'LENDER_MODEL_A_DECLARATION'`) |

---

## 3. Architecture Enforcement in LenDenClub

### A. Paragraph 34 Enforcement: Model A Manual Marketplace
1. **No Discretionary Allocation:**
   - LenDenClub operates strictly as a Model A marketplace facilitator.
   - The `/api/fmpp/invest` endpoint is disabled with HTTP 403 `FMPP_AUTO_INVEST_PROHIBITED`.
2. **Individual Matching & Bilateral Approval:**
   - Every loan commitment requires a distinct API call `POST /api/v1/lender/investments/commit` with `explicitAffirmativeConsent = true`.
   - The subledger service (`P2PSubledgerService.allocateLenderSlice`) records an explicit record in `lender_approvals` capturing the signer's IP address, timestamp, and contract version (`V2025_P2P_STD`).
   - Disbursement from Escrow 1 cannot execute unless all allocated lenders have individual approvals recorded.

### B. Paragraph 46 Enforcement: Explicit Risk Declaration & Fair Practices
1. **Mandatory Affirmative Checkbox:**
   - Prior to committing funds, the lender must affirmatively check the statutory declaration:
     *"I declare that I have understood all risks associated with P2P lending. I understand that LenDenClub does not assure or guarantee return of principal or payment of interest, that loans are unsecured, and that default may result in total loss of principal."*
2. **Prohibition of Assured Returns or Liquidity Options:**
   - The platform strictly displays returns as **"Simulated Portfolio APR"** or **"Target Internal Rate of Return (IRR)"**, with prominent disclaimers that returns are indicative and subject to borrower default.
   - Secondary market liquidity options, guaranteed buybacks, and tenure-linked assured returns are completely absent from platform features.
