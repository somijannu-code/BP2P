# Regulatory Open Questions & Legal Counsel Review Register

**Document Reference:** `docs/product-spec/phase-2/REGULATORY_OPEN_QUESTIONS.md`  
**Classification:** Legal Risk Register & Statutory Interpretation Requests  
**Target Audience:** Senior Financial Services Legal Counsel, Regulated Entity Board of Directors, Chief Compliance Officer  
**Baseline Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  

---

## 1. Executive Summary & Purpose

Software architecture and automated business logic can enforce mathematical boundaries, but they cannot create legal precedent. In implementing the November 28, 2025 Master Directions, several operational edge cases arise where statutory drafting leaves room for interpretation.

This document compiles the **seven critical statutory open questions** that require a formal written legal opinion from qualified Indian financial services legal counsel before production go-live.

---

## 2. Register of Open Regulatory Questions

### Question 1: Basket-Level Approval vs. Multi-Click Individual Approvals
- **Statutory Text (Directions 2025, Sec 9(1)):** *"The platform shall not undertake any lending activity on behalf of the lender without the lender having specifically approved the individual borrower."*
- **The Architecture Question:** When a lender deploys ₹50,000 diversified into 50 micro-slices of ₹1,000 each:
  - **Option A (Basket Approval):** The UI presents a comprehensive diversification basket listing all 50 anonymized borrower IDs, risk grades, loan purposes, and APRs. The lender reviews the summary and clicks a single affirmative *"Approve & Allocate Basket"* button.
  - **Option B (Granular Multi-Click):** The UI forces the lender to click "Approve" 50 separate times across 50 consecutive screens.
- **Impact on Product:** Option B creates severe user friction and drop-off, making granular diversification practically unviable for retail participants.
- **Specific Legal Question for Counsel:** *Does presenting a granular, itemized multi-borrower allocation schedule with an affirmative single-click authorization satisfy Section 9(1), or does the RBI require distinct, individual click events for every single recipient?*

---

### Question 2: Scope & Validity Period of CA Net Worth Certificate
- **Statutory Text (Directions 2025, Sec 7(1)(b)):** *"Investments beyond ₹10,00,000 shall be subject to obtaining a certificate from a practicing Chartered Accountant certifying the lender has a minimum net worth of ₹50,00,000."*
- **The Architecture Question:**
  1. What is the statutory validity period of an uploaded CA Net Worth certificate? (e.g., Valid for the current Financial Year, or valid for 12 months from issuance?)
  2. Does a lender whose exposure fluctuates above and below ₹10,00,000 require re-certification for every subsequent investment, or does a single valid certificate unlock the platform ceiling up to ₹50,00,000 for its duration?
- **Specific Legal Question for Counsel:** *What formal template, UDIN (Unique Document Identification Number) verification standard, and validity duration must the platform enforce for the CA Net Worth Certificate?*

---

### Question 3: Boundary of Platform Liability for Cross-Platform Aggregate Exposure
- **Statutory Text (Directions 2025, Sec 7(1)(a) & Sec 7(2)(b)):** *"The aggregate exposure of a lender to all borrowers at any point of time, across all P2P platforms, shall be subject to a cap of ₹50,00,000... The aggregate loans taken by a borrower at any point of time, across all P2P platforms, shall be subject to a cap of ₹10,00,000."*
- **The Architecture Question:** In India today, there is no real-time central statutory registry or shared API between competing P2P NBFCs to query an investor's live aggregate exposure across all licensed platforms.
  - For borrowers, credit bureaus (CIBIL/Experian) capture active tradelines, but reporting has a 15–30 day lag.
  - For lenders, credit bureaus do not track asset-side P2P lending investments.
- **Specific Legal Question for Counsel:** *Does an electronic self-declaration under digital signature/OTP legally discharge the platform's regulatory duty of verification for lender exposure across outside platforms, or is the platform legally exposed if a lender willfully misrepresents their outside investments?*

---

### Question 4: Treatment of Escrow 1 Float Interest & Pre-Disbursement Yield
- **Statutory Text (Directions 2025, Sec 8(1)):** Funds reside in Trustee Escrow 1 pending 100% loan fulfillment and cooling-off. Escrow accounts are typically non-interest bearing or yield marginal bank savings interest.
- **The Architecture Question:**
  - If a lender deposits funds into Escrow 1 on Monday, the loan achieves 100% commitment on Wednesday, and disbursement occurs on Saturday: Does the borrower pay interest starting from Saturday (disbursement date)?
  - If bank escrow float generates any interest, to whom does that interest belong? (Under banking law, escrow interest cannot be retained as platform operational revenue).
- **Specific Legal Question for Counsel:** *What is the legally mandated accounting and disbursement protocol for interest accruals on funds sitting within the Trustee Escrow pool prior to disbursement?*

---

### Question 5: Co-Branding & LSP Transparency (Under Model B)
- **Statutory Text (RBI Guidelines on Digital Lending):** Platforms acting as Lending Service Providers (LSPs) must prominently display the name of the Regulated Entity (RE).
- **The Architecture Question:** If executive management selects **Model B** (operating as technology provider to a partner NBFC-P2P):
  - Can the consumer-facing mobile app and domain remain branded as our primary commercial brand (e.g., `brand.in`), provided the partner NBFC is cited in the footer, terms, and KFS?
  - Or must the app store listing and primary UI display the partner NBFC's legal name as the primary publisher?
- **Specific Legal Question for Counsel:** *What are the specific visual hierarchy and trademark licensing requirements for an LSP-operated mobile application under current RBI Digital Lending rules?*

---

### Question 6: Permissibility of Auto-Reinvestment Instructions for Realized EMI
- **Statutory Text (Directions 2025, Sec 8 & 9):**
- **The Architecture Question:** When a borrower repays an EMI into Escrow 2, the lender's share is calculated. Can the lender configure an account rule: *"Automatically route realized principal returns into Escrow 1 for recommendation into new Grade A loans"*, provided the lender still executes an explicit affirmative approval click before each new loan is disbursed?
- **Specific Legal Question for Counsel:** *Does routing realized collections into Escrow 1 for subsequent lender-approved re-deployment violate the requirement that borrower repayments be transferred to the lender's bank account?*

---

### Question 7: Waiver of Cooling-Off / Look-Up Period
- **Statutory Text (RBI Digital Lending Directions 2025):** Mandates a look-up period (minimum 3 days for loans with tenure $\ge 7$ days) during which the borrower may exit without penalty.
- **The Architecture Question:** For small personal emergency loans (e.g., ₹25,000 for emergency medical hospitalization), borrowers frequently demand immediate same-day disbursement.
- **Specific Legal Question for Counsel:** *Can an applicant voluntarily execute an informed, electronic waiver of the remaining cooling-off period to authorize immediate disbursement, or is the 3-day window mandatory and un-waivable under RBI directions?*

---

## 3. Governance Escalation Protocol

1. **Formal Submission:** This document will be delivered to external regulatory counsel alongside the Phase 2 specification suite.
2. **Written Legal Opinion:** Counsel's formal memorandum will be archived in `docs/legal/regulatory-opinions/` and linked to the permanent architecture decision records.
3. **Phase 3 Gate:** Architectural decisions dependent on these seven items remain marked `DECISION PENDING` and will not be implemented in code until formal legal sign-off is recorded.
