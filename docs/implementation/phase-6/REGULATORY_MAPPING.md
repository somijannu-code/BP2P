# Phase 6 Regulatory Mapping & Statutory Limits Matrix

**Regulatory Baseline:** Reserve Bank of India (RBI) Non-Banking Financial Company - Peer to Peer Lending Platform (Reserve Bank) Directions, 2017 (Updated November 2019 / Master Directions 2024–2025).  
**Secondary Directive:** RBI Guidelines on Digital Lending (DLG), September 2, 2022.  
**Legal Framework:** Information Technology Act, 2000 (Section 10A); Indian Contract Act, 1872; UIDAI Aadhaar Act, 2016 (Section 29).  

---

## 1. Statutory Limits & Exposure Matrix (Correction of Previous Conflation)

| Regulatory Limit Domain | Authoritative RBI Provision | Statutory Cap (INR) | Statutory Cap (Integer Paise) | Software Invariant & Location | Verification Test Case |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Aggregate Borrower Borrowing Cap** | RBI NBFC-P2P Directions §6(1)(ii) | **₹10,00,000** (₹10 Lakh) | `100,000,000` paise | `BorrowerApplicationService.STATUTORY_MAX_BORROWER_CAP_PAISE` | `borrower/application.test.ts` |
| **Single Lender per Borrower Exposure Cap** | RBI NBFC-P2P Directions §6(2) | **₹50,000** (Fifty Thousand) | `5,000,000` paise | `ParticipantSubledgerService.MAX_SINGLE_BORROWER_PAISE` | `subledger.test.ts`, `marketplace.test.ts` |
| **Aggregate Lender Exposure Cap** | RBI NBFC-P2P Directions §6(1)(i) | **₹50,00,000** (₹50 Lakh) | `500,000,000` paise | `ParticipantSubledgerService.MAX_AGGREGATE_LENDER_EXPOSURE_PAISE` | `subledger.test.ts` |
| **High Net-Worth CA Certification** | RBI NBFC-P2P Directions §6(1)(i) Proviso | **> ₹10,00,000** | `100,000,001` paise | `LenderProfile.netWorthCertificateVerified` | `subledger.test.ts` |
| **Maximum Loan Tenure** | RBI NBFC-P2P Directions §6(3) | **36 Months** | 36 calendar months | `LoanApplicationService.MAX_PERMITTED_TENURE_MONTHS` | `underwriting/engine.test.ts` |

---

## 2. Root Cause Analysis of Previous Limit Display Issue

### The Bug:
In Phase 4 origination code:
- `src/lib/borrower/application.ts` set `STATUTORY_MAX_BORROWER_CAP_PAISE = 5000000n` (₹50,000).
- `src/lib/underwriting/engine.ts` rule `KO-REG-001` knocked out loans requested above ₹50,000 as exceeding statutory caps.
- `src/components/borrower/LoanApplicationWizard.tsx` displayed text stating "Under statutory NBFC-P2P norms, a borrower can borrow a maximum of ₹50,000 across all P2P platforms".

### The Legal Correction:
1. Under §6(1)(ii) of RBI Directions, the aggregate limit for a borrower across all P2P platforms is **₹10,00,000 (Rupees ten lakh)**.
2. The **₹50,000** limit is strictly §6(2): the maximum exposure that any **single lender** may have to the same borrower across all platforms.
3. Therefore:
   - A verified borrower may request loans up to **₹10,00,000**.
   - Multiple co-funding lenders syndicate the loan on the manual marketplace, with each individual lender contributing up to **₹50,000**.
   - Example: A ₹3,00,000 loan requires at least 6 distinct peer lenders (e.g., 6 lenders $\times$ ₹50,000).

---

## 3. Delinquency & Operational Asset Categorization

| Days Past Due (DPD) | Operational Classification | Servicing Action | Collections Case Priority |
| :--- | :--- | :--- | :--- |
| **0 DPD** | `CURRENT` | Standard automated eNACH debit presentation | None |
| **1 – 30 DPD** | `SMA_0` (Special Mention Account 0) | Automated friendly SMS/Email sandbox notification; mandate re-presentation attempt | LOW (Automated Queue) |
| **31 – 60 DPD** | `SMA_1` (Special Mention Account 1) | Manual tele-calling contact attempt by assigned operations staff | MEDIUM (Assigned Agent) |
| **61 – 90 DPD** | `SMA_2` (Special Mention Account 2) | Formal breach notice dispatched via sandbox channel; restructuring or PTP negotiation | HIGH (Senior Collector) |
| **> 90 DPD** | `NPA_PROXY` (Non-Performing Loan Proxy) | Formal legal recall notice; credit bureau default reporting (CIBIL/Equifax); legal recovery queue | CRITICAL (Recovery Head) |

*Note: These DPD buckets represent internal P2P servicing operations and credit risk monitoring categories. They do not constitute statutory commercial bank asset classification.*

---

## 4. Fair Practices Code & Customer Treatment Rules

In compliance with RBI Master Directions §11 and Digital Lending Guidelines §5:
1. **No Harassment:** Contact with delinquent borrowers is strictly restricted to between 08:00 and 19:00 hours IST.
2. **No Third-Party Disclosures:** Debt details, amounts, or delinquency notices must never be disclosed to relatives, friends, employers, or third parties.
3. **No Coercive Actions:** Intimidation, threatening language, or unauthorized physical visits are strictly prohibited.
4. **Audit Trail:** Every contact attempt, borrower response, call recording reference, and promise-to-pay is immutably logged with timestamp and staff ID.
5. **No Staff Balance Modification:** Collection personnel cannot adjust, waive, or alter loan balances or ledger entries through the collections console.
