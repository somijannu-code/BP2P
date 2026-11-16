# Contractual Necessity Assessment & 9-Part Test

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.3  
**Legal Framework:** Indian Contract Act, 1872 Sections 10, 37 & 73; DPDP Act, 2023 Section 7(b); Comparative Data Protection Jurisprudence  
**Audited Date:** 16 November 2026  

---

## 1. Doctrinal Framework: The 9-Part Necessity Test

Under modern data protection law, `CONTRACTUAL_NECESSITY` cannot be asserted merely because a commercial operator drafted a standard-form clause into its terms. A Data Fiduciary must satisfy a strict 9-part necessity test:

1. **Existence of Bilateral Contract:** Is there an authentic, legally binding contract with the customer?
2. **Specific Requested Service:** What exact contractual service has the customer requested?
3. **Objective Necessity:** Is the personal data processing objectively necessary to perform that requested service?
4. **Feasibility Without Processing:** Can the contractual service reasonably be performed without this specific data processing?
5. **Proportionality:** Is the data processing strictly proportionate to the contractual commitment?
6. **Least Intrusive Alternative:** Is there a less intrusive alternative to achieve the contractual objective?
7. **Merely Convenient vs Necessary:** Is the processing merely commercially convenient or desirable for the platform?
8. **Optional vs Mandatory Component:** Is the processing related to an optional feature rather than the core bargain?
9. **More Accurate Legal Basis:** Does another legal basis (such as statutory obligation or explicit consent) apply more accurately?

---

## 2. Application of the 9-Part Test to Platform Purposes

### 2.1 Purpose: `TERMS_OF_SERVICE`

| Question | Assessment & Evidence | Finding |
|---|---|---|
| 1. Contract Exists? | Yes. Registered user executes the Platform Master Terms of Service. | Satisfied |
| 2. Requested Service? | Operating an authenticated peer-to-peer lending/borrowing user account, tracking investments/loans, executing escrow-routed financial transactions. | Satisfied |
| 3. Objectively Necessary? | Yes. Maintaining user credentials, contact coordinates, account status, and transaction history is essential to operate the account. | Satisfied |
| 4. Feasible Without? | No. The platform cannot maintain accounts, reconcile escrow allocations, or provide dashboard access without processing user profile data. | Satisfied |
| 5. Proportionality? | Processing is limited to core account identifiers and transaction records. | Satisfied |
| 6. Less Intrusive? | No less intrusive mechanism exists to manage an authenticated financial account. | Satisfied |
| 7. Merely Convenient? | No. It is the core subject matter of the platform agreement. | Satisfied |
| 8. Optional vs Core? | Core. Operating the user account is the fundamental bargain. | Satisfied |
| 9. More Accurate Basis? | No. The service agreement between platform and user governs this relationship. | Satisfied |
| **CONCLUSION** | **PASSES ALL 9 CRITERIA. VALID AS `VERIFIED_CONTRACTUAL_NECESSITY`.** | **VERIFIED** |

---

### 2.2 Purpose: `COMMUNICATION_CHANNELS` (Essential Notices)

| Question | Assessment & Evidence | Finding |
|---|---|---|
| 1. Contract Exists? | Yes. Platform User Agreement §8 (Service Communications) & Loan Agreement. | Satisfied |
| 2. Requested Service? | Servicing active loans, delivering mandatory 2FA OTPs, sending repayment due alerts, providing KFS disclosures, sending demand/recovery notices under RBI Fair Practices Code. | Satisfied |
| 3. Objectively Necessary? | Yes. The borrower and lender must receive timely notice of repayments, disbursements, defaults, and security events. | Satisfied |
| 4. Feasible Without? | No. Financial servicing cannot operate blind without payment reminders, transaction receipts, or default notices. | Satisfied |
| 5. Proportionality? | Strictly limited to mobile number, email, and dispatch logs for servicing alerts. | Satisfied |
| 6. Less Intrusive? | Direct SMS/email to verified coordinates is the least intrusive recognized standard. | Satisfied |
| 7. Merely Convenient? | No. Servicing notifications are required under the contract and by RBI Fair Practices. | Satisfied |
| 8. Optional vs Core? | **CRITICAL LIMITATION:** Essential servicing alerts are core. Marketing/promotional updates are NOT core and are strictly stripped out into `MARKETING_OPT_IN`. | **Conditioned** |
| 9. More Accurate Basis? | Contractual performance & RBI Fair Practices mandate. | Satisfied |
| **CONCLUSION** | **PASSES FOR ESSENTIAL SERVICING ONLY. VALID AS `VERIFIED_CONTRACTUAL_NECESSITY` (Marketing Strictly Excluded).** | **VERIFIED** |

---

### 2.3 Purpose: `MARKETPLACE_ANONYMOUS_LISTING`

| Question | Assessment & Evidence | Finding |
|---|---|---|
| 1. Contract Exists? | Yes. Borrower Loan Application & Marketplace Listing Terms §4. | Satisfied |
| 2. Requested Service? | Borrower explicitly requests the platform to list their borrowing requirement on the Model A marketplace to attract individual lenders. | Satisfied |
| 3. Objectively Necessary? | Yes. In a manual P2P marketplace, lenders cannot review or fund a loan request unless its terms, risk tier, and loan purpose are published. | Satisfied |
| 4. Feasible Without? | No. Without listing, no lender can view or fund the loan slices. | Satisfied |
| 5. Proportionality? | Strictly proportional: Borrower's personal identity (name, Aadhaar, full address) is hidden; only anonymized risk metrics and financial terms are listed. | Satisfied |
| 6. Less Intrusive? | Anonymous presentation (mandated by RBI Paragraph 40) is the least intrusive method to enable marketplace funding. | Satisfied |
| 7. Merely Convenient? | No. It is the precise contractual mechanism chosen by the borrower to obtain P2P financing. | Satisfied |
| 8. Optional vs Core? | Core to the borrowing workflow. If a borrower does not want marketplace listing, they terminate the loan application. | Satisfied |
| 9. More Accurate Basis? | Contractual performance of requested borrowing service (governed by RBI Para 40 transparency rules). | Satisfied |
| **CONCLUSION** | **PASSES ALL 9 CRITERIA. VALID AS `VERIFIED_CONTRACTUAL_NECESSITY`.** | **VERIFIED** |

---

### 2.4 Rejected Purposes: Why Other Purposes Failed the Contractual Necessity Test

1. **`PRIVACY_POLICY` (FAILED):**
   - A privacy policy is not a contract for services; it is a statutory notice under DPDP Act Section 5.
   - Acknowledgment cannot be justified as contractual necessity. Reclassified as **`INTERNAL_POLICY`**.
2. **`KYC_PROCESSING` & `PAN_VERIFICATION` (FAILED AS CONTRACTUAL NECESSITY):**
   - CDD and PAN verification are statutory duties imposed on the platform by Parliament (PMLA §12 and Income Tax §139A).
   - Calling them contractual necessity is an error because the platform cannot negotiate, waive, or contract out of statutory KYC commands. Classified as **`VERIFIED_LEGAL_OBLIGATION`**.
3. **`MARKETING_OPT_IN` (FAILED AS CONTRACTUAL NECESSITY):**
   - Marketing is optional and commercially beneficial to the platform, but NOT necessary to perform core lending or borrowing contracts.
   - Classified strictly as **`VERIFIED_CONSENT`**.
