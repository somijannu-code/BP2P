# Exposure Limit Legal Reference Matrix: RBI NBFC-P2P Directions, 2025

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 8.1.1 — Final RBI Paragraph Mapping Correction  
**Chapter:** Chapter III – Prudential Norms (Paragraphs 26–30)  
**Official Reference:** `RBI/DOR/2025-26/370` / `DOR.FIN.REC.No.289/03.10.124/2025-26`  
**Gazette Date:** 28 November 2025  
**Status:** MAPPED & VERIFIED  

---

## 1. Executive Summary

This matrix establishes the definitive statutory mapping for all concentration and exposure limits applicable to NBFC-P2P platforms under the **RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025**. 

Every limit is grounded in the exact textual provision of Chapter III (*Prudential Norms*), detailing the statutory text, numeric threshold, backend engine enforcement, database constraints, and user-facing disclosures.

---

## 2. Comprehensive Exposure Limits Matrix

| Parameter / Limit | Exact Statutory Citation | Official RBI Gazette Text | Numeric Ceiling | Backend Enforcement Point | Database Invariant / Constraint | Frontend View & Description |
|:---|:---:|:---|:---:|:---|:---|:---|
| **Aggregate Lender Exposure Cap** | **Paragraph 26** | *"The aggregate exposure of a lender to all borrowers at any point of time, across all NBFC-P2P platforms, shall be subject to a cap of ₹50,00,000/- provided that the amount lent by the lenders on NBFC-P2P platforms is consistent with their net-worth."* | **₹50,00,000** (500,000,000 paise) | `P2PSubledgerService.allocateLenderSlice()`: Throws `Statutory Cap Breach (RBI Paragraph 26)` if total proposed exposure exceeds ₹50 Lakhs | `lender_profiles.active_platform_investments_paise` + `declared_outside_p2p_exposure_paise` | Lender Dashboard & Consent Modal: "Statutory Aggregate Exposure Limit (₹50L)" |
| **CA Net Worth Certificate Mandate** | **Paragraph 26** | *"In case, the amount lent by a lender is more than ₹10,00,000/- across P2P platforms, the lender shall produce a certificate to NBFC-P2P platforms from a practicing Chartered Accountant certifying minimum networth of ₹50,00,000."* | **₹10,00,000** (100,000,000 paise) | `P2PSubledgerService.allocateLenderSlice()`: Rejects exposure $>₹10\text{L}$ if `has_valid_ca_net_worth_cert === false` | `lender_profiles.has_valid_ca_net_worth_cert` (`BOOLEAN NOT NULL DEFAULT FALSE`) | Lender Profile & Verification Tracker: "CA Net Worth Certificate (Mandatory for >₹10L)" |
| **Aggregate Borrower Exposure Cap** | **Paragraph 27** | *"The aggregate loans taken by a borrower at any point of time, across all NBFC-P2Ps, shall be subject to a cap of ₹10,00,000/-."* | **₹10,00,000** (100,000,000 paise) | `BorrowerApplicationService.STATUTORY_MAX_BORROWER_CAP_PAISE`: Rejects requested principal $>₹10\text{L}$ | `loans.principal_amount_paise <= 100000000` | Loan Application Wizard: Range slider constrained strictly between ₹5,000 and ₹10,00,000 |
| **Single Lender-to-Borrower Exposure Cap** | **Paragraph 28** | *"The exposure of a single lender to the same borrower, across all NBFC-P2Ps, shall not exceed ₹50,000/-."* | **₹50,000** (5,000,000 paise) | `P2PSubledgerService.allocateLenderSlice()`: Throws if `sliceAmountPaise > 5000000n` | Database UNIQUE constraint `uq_loan_lender_allocation (loan_id, lender_id)` | Manual Marketplace View: "3. Statutory ₹50,000 Single-Borrower Cap (RBI Paragraph 28)" |
| **Maximum Loan Maturity / Tenure** | **Paragraph 29** | *"The maturity of the loans shall not exceed 36 months."* | **36 Months** | `BorrowerApplicationService.MAX_PERMISSIBLE_TENURE_MONTHS`: Rejects requested tenure $>36\text{ months}$ | `loan_applications.requested_tenure_months CHECK (requested_tenure_months <= 36)` | Loan Application Wizard & Marketplace: Tenure selector bounded at 36 months maximum |
| **Limit Adherence Certification** | **Paragraph 30** | *"An NBFC-P2P shall obtain a certificate from the borrower or lender, as applicable, that the limits prescribed above are being adhered to."* | Mandatory Affirmative Declaration | `MarketplaceService.commitInvestmentWithConsent()` & `BorrowerApplicationService.submitApplication()` | `customer_consent_records` (`purpose_code = 'LIMIT_ADHERENCE_DECLARATION'`) | Consent modal checkbox: "I affirmatively certify that my total exposure across all P2P platforms conforms to statutory caps" |

---

## 3. Implementation Verification & Alignment

1. **Agreement between Backend and Frontend:**
   - Both backend service invariants and client-side validation logic enforce the identical ₹50,000 single-borrower slice limit and ₹10,00,000 aggregate borrower cap.
   - Range sliders in `LoanApplicationWizard.tsx` do not permit selecting amounts exceeding ₹10,00,000.
   - Investment input fields in `ManualMarketplaceView.tsx` reject inputs exceeding ₹50,000 per loan slice.
2. **Database Constraint Redundancy:**
   - Even if application validation were bypassed, the PostgreSQL unique constraint `uq_loan_lender_allocation (loan_id, lender_id)` prevents a lender from accumulating multiple slices on a single borrower loan.
3. **Statutory Integrity:**
   - All code comments and user-facing modal explanations have been updated from obsolete citations (§6(2) or Para 24) to the exact Paragraphs 26, 27, 28, 29, and 30 of `RBI/DOR/2025-26/370`.
