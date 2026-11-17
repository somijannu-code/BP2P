# RBI NBFC-P2P Directions, 2025: Final Paragraph Mapping Corrections

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 8.1.1 — Final RBI Paragraph Mapping Correction  
**Parent Phase:** Phase 8.1 — Final Integration Evidence & Regulatory Reference Correction  
**Official Statutory Gazette:** [RBI Master Directions - NBFC-P2P (ID: 12934)](https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12934)  
**Regulatory Reference:** `RBI/DOR/2025-26/370` / `DOR.FIN.REC.No.289/03.10.124/2025-26`  
**Date of Regulatory Notification:** 28 November 2025  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Status:** FULLY RECTIFIED & VERIFIED  

---

## 1. Executive Summary & Objective

During the independent verification review of Phase 8.1, three specific paragraph misattributions were identified regarding the operative **Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025** (`RBI/DOR/2025-26/370`, dated 28 November 2025).

Phase 8.1.1 is a targeted statutory-accuracy correction that rectifies these three mappings across platform documentation, backend contracts, UI descriptions, and automated regression suites without expanding platform scope or modifying working financial calculation engines.

---

## 2. Detailed Root-Cause Analysis & Rectifications

### Correction A: Certificate of Registration (CoR) Requirement
* **Identified Inaccuracy:** Phase 8.1 documentation and previous comments cited **Paragraph 4** as the statutory requirement for obtaining a Certificate of Registration (CoR) before commencing or carrying on P2P lending.
* **Statutory Reality:** In the 2025 Master Direction:
  - **Paragraph 4** is titled *"Applicability of other directions"* and governs the applicability of external frameworks such as the Scale Based Regulation (SBR) framework and dividend distribution norms.
  - **Paragraph 12** (under Chapter II – *Role of Board, Registration and Permissible Activities*, Part B – *Registration*) is the true, direct statutory prohibition:
    > *"12. No NBFC-P2P shall commence or carry on the business of a Peer to Peer Lending Platform without obtaining a Certificate of Registration (CoR) from the Reserve Bank."*
* **Remediation Executed:**
  - Corrected all CoR statutory references to cite **Paragraph 12**.
  - Confirmed that `RegulatoryExecutionGate` and `FinancialExecutionGate` enforce `isRbiRegistrationGranted() === false` fail-closed in the sandbox environment.

---

### Correction B: Concentration and Exposure Limits (Paragraphs 26–30)
* **Identified Inaccuracy:** Phase 8.1 documentation cited **Paragraph 24** as the source of the ₹50 Lakh aggregate lender exposure cap and ₹50,000 single-borrower limit.
* **Statutory Reality:** In the 2025 Master Direction, Chapter III (*Prudential Norms*) allocates distinct, individual paragraphs to each concentration limit:
  1. **Paragraph 26 (Aggregate Lender Exposure & CA Net Worth Certification):**
     > *"26. The aggregate exposure of a lender to all borrowers at any point of time, across all NBFC-P2P platforms, shall be subject to a cap of ₹50,00,000/- provided that the amount lent by the lenders on NBFC-P2P platforms is consistent with their net-worth. In case, the amount lent by a lender is more than ₹10,00,000/- across P2P platforms, the lender shall produce a certificate to NBFC-P2P platforms from a practicing Chartered Accountant certifying minimum networth of ₹50,00,000."*
  2. **Paragraph 27 (Aggregate Borrower Exposure Cap):**
     > *"27. The aggregate loans taken by a borrower at any point of time, across all NBFC-P2Ps, shall be subject to a cap of ₹10,00,000/-."*
  3. **Paragraph 28 (Single Lender to Same Borrower Exposure Cap):**
     > *"28. The exposure of a single lender to the same borrower, across all NBFC-P2Ps, shall not exceed ₹50,000/-."*
  4. **Paragraph 29 (Maximum Loan Maturity / Tenure):**
     > *"29. The maturity of the loans shall not exceed 36 months."*
  5. **Paragraph 30 (Limit Adherence Certification):**
     > *"30. An NBFC-P2P shall obtain a certificate from the borrower or lender, as applicable, that the limits prescribed above are being adhered to."*
* **Remediation Executed:**
  - `src/lib/borrower/application.ts`: Updated `STATUTORY_MAX_BORROWER_CAP_PAISE` to cite **Paragraph 27** and `MAX_PERMISSIBLE_TENURE_MONTHS` to cite **Paragraph 29**.
  - `src/lib/financial/subledger.ts`: Updated `allocateLenderSlice` to cite **Paragraph 28** for the ₹50,000 single-borrower limit and **Paragraph 26** for the ₹50 Lakh aggregate lender exposure cap and CA net worth certificate threshold.
  - `src/components/lender/ManualMarketplaceView.tsx`: Updated statutory disclaimer to cite **Paragraph 28** for the single-borrower cap.

---

### Correction C: Individual Lender Approval vs Lender Risk Declaration
* **Identified Inaccuracy:** Phase 8.1 described **Paragraph 46** as the source of the Model A manual marketplace and individual affirmative lender consent mandate.
* **Statutory Reality:** The 2025 Directions clearly separate the transaction-level approval requirement from the statutory risk disclosure:
  1. **Paragraph 34 (Individual Lender Approval before Disbursement):**
     > *"34. No loan shall be disbursed unless the lenders and the borrowers have been matched / mapped as per the board approved policy framed in terms of sub-paragraph (3) of paragraph 32, the individual lender(s) have approved the individual recipient(s) of the loan, and all concerned participants have signed the loan contract."*
     - This provision provides the direct statutory foundation for **Model A manual marketplace selection**. It strictly forbids disbursing loan funds without explicit affirmative approval of the individual borrower recipient by the individual lender, thereby outlawing blind auto-invest pooling and algorithmic auto-allocation.
  2. **Paragraph 46 (Lender Risk Declaration under Fair Practices Code):**
     > *"46. An NBFC-P2P shall be required to obtain explicit declaration from the lenders stating that they have understood all the risks associated with the lending transactions and that the NBFC-P2P platform does not assure return of principal / payment of interest. The declaration shall also state that there exists a likelihood of loss of entire principal in case of default by a borrower. The NBFC-P2P platform shall not provide any assurance or guarantee for the recovery of loans. Further, the NBFC-P2P platform shall not promote peer to peer lending as an investment product with features like tenure linked assured minimum returns, liquidity options, etc."*
     - This provision governs the mandatory lender risk declaration acknowledging that P2P lending is unsecured, lacks any return or principal guarantees, carries the risk of total loss, and cannot be marketed as an assured investment product.
* **Remediation Executed:**
  - `src/app/api/fmpp/invest/route.ts`: Updated error response to explicitly differentiate **Paragraph 34** (individual lender approval requirement before disbursement) from **Paragraph 46** (lender risk declaration).
  - `src/lib/marketplace/service.ts`: Updated commitment comments to cite Paragraph 34 for affirmative approval of recipient and Paragraph 46 for risk declaration.

---

## 3. Summary of Statutory Corrections

| Provision / Domain | Inaccurate Phase 8.1 Citation | Accurate 2025 Master Direction Citation | Exact Textual Requirement |
|:---|:---:|:---:|:---|
| **Certificate of Registration (CoR)** | Paragraph 4 | **Paragraph 12** | *"No NBFC-P2P shall commence or carry on the business of a Peer to Peer Lending Platform without obtaining a Certificate of Registration (CoR) from the Reserve Bank."* |
| **Aggregate Lender Exposure Cap** | Paragraph 24(1)(i) | **Paragraph 26** | Cap of ₹50,00,000 across all platforms; mandatory CA Net Worth certificate ($\ge ₹50\text{L}$) for investments $>₹10\text{L}$. |
| **Aggregate Borrower Exposure Cap** | Paragraph 24(2) | **Paragraph 27** | Cap of ₹10,00,000 on total borrowings across all NBFC-P2P platforms. |
| **Single-Borrower Exposure Cap** | Paragraph 24(1)(ii) | **Paragraph 28** | Single lender exposure to the same borrower shall not exceed ₹50,000. |
| **Maximum Loan Tenure** | Unspecified | **Paragraph 29** | Maturity of loans shall not exceed 36 months. |
| **Limit Adherence Certificate** | Unspecified | **Paragraph 30** | Mandatory certificate from borrower or lender verifying compliance with limits. |
| **Individual Lender Approval (Model A)** | Paragraph 46 | **Paragraph 34** | *"No loan shall be disbursed unless... the individual lender(s) have approved the individual recipient(s) of the loan..."* |
| **Lender Risk Declaration** | Paragraph 46 *(Conflated)* | **Paragraph 46** | Explicit declaration that lender understands risks, platform does not assure return or principal, and total loss is possible. |
