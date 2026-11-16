# Privacy Notice & Communication Channel Assessment

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.3  
**Legal Framework:** Digital Personal Data Protection Act, 2023 (DPDP Act) Sections 5 & 6; Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011 (SPDI Rules); Indian Contract Act, 1872; RBI Fair Practices Code  
**Audited Date:** 16 November 2026  

---

## 1. Executive Summary

A frequent failure mode in digital consumer platforms is the conflation of:
1. Statutory notice delivery with data processing consent.
2. Essential operational notifications with discretionary marketing communications.

Phase 7.2.3 performs a rigorous legal and technical de-coupling of these processing activities:
- **`PRIVACY_POLICY`:** Classified as **`INTERNAL_POLICY`** (Proof of Notice Delivery under DPDP §5). It does not authorize processing and cannot be used as an omnibus consent.
- **`COMMUNICATION_CHANNELS`:** Strictly ring-fenced to essential transactional, servicing, and security alerts under **`VERIFIED_CONTRACTUAL_NECESSITY`**.
- **`MARKETING_OPT_IN`:** Unbundled, freely withdrawable promotional processing under **`VERIFIED_CONSENT`**.

---

## 2. In-Depth Legal Assessment

### 2.1 Purpose: `PRIVACY_POLICY` (Notice vs Consent)

#### 2.1.1 Statutory Duty of Notice under DPDP Act Section 5
Section 5(1) of the DPDP Act 2023 establishes a statutory obligation for the Data Fiduciary:
> *"On or before requesting a Data Principal for consent, the Data Fiduciary shall give to the Data Principal an accompanying or prior notice, in such manner as may be prescribed, informing her of: (i) the personal data and the purpose for which the personal data is to be processed; (ii) the manner in which she may exercise her rights under sub-section (4) of section 6 and section 13; and (iii) the manner in which the Data Principal may make a complaint to the Board."*

#### 2.1.2 Doctrinal Distortion: Notice Cannot be a Processing Basis
In legacy platforms, users are frequently presented with a checkbox stating: *"I agree to the Privacy Policy"*, and the platform records this as an omnibus consent authorizing all processing described in the document.

Phase 7.2.3 formally eliminates this distortion:
1. **Notice is Not Consent:** Section 5 requires *notice*. Section 6 requires *consent*. They are distinct statutory concepts. Giving notice does not give the fiduciary a carte blanche to process personal data.
2. **Proof of Delivery:** The `PRIVACY_POLICY` record in the database (`consent_purposes` and `customer_consents`) is strictly an evidentiary artifact proving that the statutory notice required by Section 5 was displayed to and acknowledged by the Data Principal on a specific date with a specific version digest.
3. **Impossibility of "Withdrawing" Notice:** A user cannot "withdraw consent" to having received a notice. The historical fact of notice delivery cannot be undone. Attempting to withdraw `PRIVACY_POLICY` is rejected with an explanatory error clarifying that notice acknowledgment is an internal data governance compliance record.
4. **Classification:** **`INTERNAL_POLICY`** (`processing_legal_basis = 'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW'`).

---

### 2.2 Purpose: `COMMUNICATION_CHANNELS` (Essential Servicing Notices)

#### 2.2.1 Scope of Essential Operational Communications
To maintain an authenticated financial relationship, the platform must communicate with the user. Under the Platform Master Agreement and RBI Fair Practices Code, essential communications include:
- **Authentication & Security:** Delivery of two-factor authentication (2FA) one-time passwords (OTPs), password reset tokens, and suspicious login alerts.
- **Regulatory Disclosures:** Delivery of Key Fact Statements (KFS), APR calculations, and digital loan contracts prior to execution.
- **Loan Servicing:** Disbursement confirmations, monthly EMI demand notices, payment receipt confirmations, and escrow allocation statements.
- **Delinquency & Recovery Notices:** Statutory default notices under the RBI Fair Practices Code for NBFCs before initiating recovery proceedings.

#### 2.2.2 Legal Basis: Contractual Necessity
- The borrower or lender explicitly contracts with LenDenClub to originate, fund, and service loans.
- Transmitting transaction alerts and repayment reminders is **objectively necessary** to perform the contract. Without them, the customer would be unable to verify transactions or maintain repayments.
- **Classification:** **`VERIFIED_CONTRACTUAL_NECESSITY`**.

#### 2.2.3 Strict Exclusion of Promotional Communications
The critical boundary condition established in Phase 7.2.3 is that `COMMUNICATION_CHANNELS` **CANNOT be used for marketing, promotions, cross-selling, or customer acquisition**. Any promotional communication disguised as a servicing alert is a regulatory violation.

---

### 2.3 Purpose: `MARKETING_OPT_IN` (Discretionary Consent)

#### 2.3.1 Statutory Standards under DPDP Act Section 6
Promotional communications (newsletters, investment opportunities, discount offers, partner promotions) fall strictly under Section 6 of the DPDP Act 2023:
- Must be **freely given**, **specific**, **informed**, **unconditional**, and **unambiguous**.
- Cannot be bundled with the core Terms of Service or required as a condition of accessing the platform.
- Must be presented with a clear affirmative action (unticked checkbox by default).

#### 2.3.2 Unrestricted Right of Withdrawal
Under Section 6(4) of the DPDP Act:
> *"The Data Principal shall have the right to withdraw her consent at any time, with the ease of doing so being comparable to the ease with which consent was given."*

- **Technical Execution:** When a customer toggles off marketing or calls the consent withdrawal endpoint for `MARKETING_OPT_IN`, the system:
  1. Immediately transitions the status to `WITHDRAWN` in `customer_consents`.
  2. Emits an internal event suppressing all promotional messaging.
  3. Does NOT degrade, suspend, or terminate the customer's core lending or borrowing access.
- **Classification:** **`VERIFIED_CONSENT`**.

---

## 3. Comparative Architecture & Erasure Taxonomy

| Purpose Code | Legal Basis | Status | Statutory / Contractual Source | Can be Withdrawn? | Impact of Withdrawal | Selective Erasure Status |
|---|---|---|---|---|---|---|
| `PRIVACY_POLICY` | `OTHER_LAWFUL_BASIS_REQUIRES_REVIEW` | `INTERNAL_POLICY` | DPDP Act 2023 §5; IT Act SPDI Rules Rule 5 | No | Blocked: Proof of statutory notice delivery | `RETENTION_REQUIRED_BY_LAW` (Data governance compliance file) |
| `COMMUNICATION_CHANNELS` | `CONTRACTUAL_NECESSITY` | `VERIFIED_CONTRACTUAL_NECESSITY` | Indian Contract Act; RBI Fair Practices Code | No (Account closure required) | Cannot disable servicing alerts on active loan | `PURPOSE_STILL_ACTIVE` (Active loan) / `RETENTION_REQUIRED_BY_LAW` (Post-closure log) |
| `MARKETING_OPT_IN` | `CONSENT` | `VERIFIED_CONSENT` | DPDP Act 2023 §6(1) & (4); IT Act SPDI Rules | **Yes (Self-service anytime)** | Immediate promotional suppression; zero service impact | **`ERASURE_ELIGIBLE`** (Can be erased independently of PMLA records) |

---

## 4. Verification Evidence

1. **Manager Implementation (`src/lib/consent/manager.ts`):**
   - Attempting to withdraw `PRIVACY_POLICY` returns an explicit error: *"Privacy Policy acknowledgment represents proof of statutory notice delivery under DPDP Act Section 5, not a consent to processing. It cannot be withdrawn."*
   - Attempting to withdraw `COMMUNICATION_CHANNELS` returns an error: *"Communication channels for essential operational and servicing notifications cannot be disabled while an account or loan is active under Contractual Necessity and RBI Fair Practices."*
   - Withdrawing `MARKETING_OPT_IN` succeeds cleanly and logs the withdrawal event.
2. **Automated Test Coverage:**
   - Tests 17, 18, and 19 in `tests/phase7.2.3-legal-basis-erasure.test.ts` verify the distinct withdrawal and retention behaviors of these three purposes.
