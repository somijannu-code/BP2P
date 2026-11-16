# CONSENT EVIDENCE & PRIVACY OPERATIONS AUDIT: AFFIRMATIVE ACTION, AUDIT INTEGRITY & SECTION 6(9) WITHDRAWAL

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.2 Independent Regulatory Accuracy Audit  
**Module:** `src/lib/consent/manager.ts`, `src/lib/security/privacy-governance.ts`  
**Governing Regulations:**
1. Digital Personal Data Protection Act, 2023 (DPDP Act, 2023), Section 6(1)–(9) & Section 11
2. Central Consumer Protection Authority (CCPA) Guidelines for Prevention and Regulation of Dark Patterns, 2023
3. Prevention of Money Laundering Act, 2002, Section 12 (Statutory Retention Precedence)
**Date:** November 2026  
**Status:** **AUTHORITATIVE AUDIT REPORT**

---

## 1. The Legal Evidentiary Standard for Consent

Under Section 6(1) of the DPDP Act, 2023, consent must be free, specific, informed, unconditional, unambiguous, and signified through a clear affirmative action.

### 1.1 The Cryptographic Proof Fallacy:
A critical audit finding from Phase 7.1 and 7.2 is that **a SHA-256 hash of a consent notice alone does NOT prove that a specific user consented, nor that they were authenticated**.
- A hash merely establishes that a particular text existed at a particular point in time.
- To serve as admissible legal evidence under Section 65B of the Indian Evidence Act, 1872 / Bharatiya Sakshya Adhiniyam, 2023, the consent record must preserve:
  1. Authenticated customer identifier (`participant_id`).
  2. Authenticated caller session proof (`authenticatedUserId`).
  3. Clear, itemized purpose code (`purpose_code`).
  4. Exact notice version presented (`consent_version`).
  5. Cryptographic digest of the exact notice text (`consent_text_sha256`).
  6. Timestamp of affirmative click (`granted_at`).
  7. Client origin context: IP address, user-agent device string, and delivery channel (`WEB_PORTAL` / `MOBILE_APP`).
  8. Affirmative opt-in verification flag (`isAffirmativeOptIn === true`).

---

## 2. Prohibition of Deceptive Dark Patterns

Under the CCPA Guidelines for Prevention and Regulation of Dark Patterns (2023) and Section 6 of the DPDP Act, **pre-ticked or pre-selected checkboxes are illegal and deemed coercive**:

```mermaid
flowchart TD
    UI_ACTION["User Interacts with Onboarding Form"] --> CHECK_TYPE{"Checkbox Initial State"}
    
    CHECK_TYPE -->|"Pre-Ticked by Code (defaultChecked=true)"| DARK_PATTERN["ILLEGAL DARK PATTERN: Coercive / Invalid Under DPDP & CCPA"]
    CHECK_TYPE -->|"Explicitly Unchecked (checked=false)"| LEGAL["LEGAL STANDARD: User Must Perform Affirmative Click"]
    
    LEGAL --> SUBMIT["Submit Consent API Payload"]
    SUBMIT --> AUTH_VALIDATE{"Session User ID == Payload Participant ID?"}
    
    AUTH_VALIDATE -->|"Mismatched / Unauthenticated"| SPOOF_REJECT["Security Rejection: AUTHENTICATION_MISMATCH"]
    AUTH_VALIDATE -->|"Verified Match"| STORE["Record Immutable Consent with Timestamp & Hash"]
```

### 2.1 Backend Enforcement Invariants:
In `src/lib/consent/manager.ts`:
1. If `params.isAffirmativeOptIn === false`, the API immediately throws an `AFFIRMATIVE_ACTION_REQUIRED` exception and rejects the submission.
2. If `params.authenticatedUserId !== params.participantId`, the API throws `AUTHENTICATION_MISMATCH` and blocks unauthorized consent injection.

---

## 3. Section 6(9) Consent Withdrawal Mechanics

Under Section 6(9) of the DPDP Act, 2023 (which came into force on **13 November 2026** pursuant to Clause (b) of Gazette Notification `G.S.R. 843(E)`):
- The Data Principal has the active, enforceable right to withdraw consent at any time.
- The withdrawal must be as easy to execute as the giving of consent.

### 3.1 Technical Workflow & Downstream Propagation:
When a customer toggles off consent for an optional purpose (e.g., `MARKETING_PROMOTIONS`):
1. The record is transitioned from `GRANTED` to `WITHDRAWN`, recording `withdrawn_at = CURRENT_TIMESTAMP`.
2. Downstream promotional SMS/email queues are notified to halt marketing communications immediately.

### 3.2 Statutory Non-Erasure Invariant:
Withdrawal of consent does **NOT** require or permit the immediate erasure of financial, KYC, or transaction records that must be retained by law:
- **Statutory Retention Precedence:** Under Section 17(1)(b) of the DPDP Act, data processing necessary for compliance with any law is exempt from Data Principal erasure rights.
- **PMLA Section 12 Mandate:** Customer identification, loan agreements, and financial ledger journals must be preserved for 5 years after account closure or relationship termination.
- If a customer with an active loan attempts to withdraw mandatory servicing consent (`KYC_PROCESSING`, `LOAN_SERVICING`), the service refuses the withdrawal:
  `Statutory Retention Block: Mandatory consent cannot be withdrawn while a loan or servicing account remains active.`

---

## 4. Data Subject Access Requests (DSAR Export)

Under Section 11 of the DPDP Act (scheduled for future commencement on 13 May 2027, adopted proactively by the platform):
- The platform provides `PrivacyGovernanceService.exportCustomerData(participantId)`.
- Returns an auditable, machine-readable JSON structure containing:
  - Basic profile and contact details.
  - Historical residential and business addresses.
  - Full history of granted and withdrawn consent records.
  - Metadata and verification status of all uploaded KYC documents.
  - Count of historical loan repayments and active contracts.
- Labeled truthfully in the UI as **`PROACTIVE ADOPTION (PRE-MAY 2027)`**.

---

## 5. Verification & Automated Test Evidence

Verified in `tests/phase7.2-evidence-verification.test.ts` (Section 7):
- **Pre-Selected Checkbox Rejection:** Tested that `isAffirmativeOptIn: false` throws `AFFIRMATIVE_ACTION_REQUIRED`.
- **Session Spoofing Rejection:** Tested that mismatched `authenticatedUserId` throws `AUTHENTICATION_MISMATCH`.
- **Enforceability Status:** Confirmed that `CONSENT_WITHDRAWAL` returns `dpdpStatus: 'IN_FORCE'` and `isProactiveAdoption: false`.
- **Statutory Withdrawal Blocking:** Confirmed that mandatory operational consents cannot be withdrawn during an active loan relationship.
