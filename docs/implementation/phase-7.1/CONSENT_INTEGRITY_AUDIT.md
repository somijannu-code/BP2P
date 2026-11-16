# CONSENT INTEGRITY AUDIT: AFFIRMATIVE ACTION, AUTHENTICATION BINDING & SECTION 6(9) WITHDRAWAL

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/consent/manager.ts`, `src/components/onboarding/LenderOnboardingWizard.tsx`, `src/components/onboarding/BorrowerOnboardingWizard.tsx`  
**Governing Authorities & Regulations:**
1. Digital Personal Data Protection Act, 2023 (DPDP Act, 2023), Section 6(1)–(9)
2. Guidelines for Prevention and Regulation of Dark Patterns, 2023 (Central Consumer Protection Authority - CCPA)
3. Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011 (SPDI Rules)
**Date:** November 2026  
**Status:** **REMEDIATED & INTEGRITY VERIFIED**

---

## 1. Statutory Context & Dark Pattern Prohibition

Under Section 6(1) of the DPDP Act, 2023, consent given by a Data Principal must be:
- **Free:** Given voluntarily without coercion or bundling.
- **Specific:** Limited to identified and itemized processing purposes.
- **Informed:** Accompanied by or preceded by a notice under Section 5.
- **Unconditional:** Not made a condition of an unrelated service.
- **Unambiguous:** Expressed through a clear, affirmative action.

Furthermore, under the CCPA Guidelines for Prevention and Regulation of Dark Patterns (2023), **pre-ticked or pre-selected checkboxes are classified as deceptive dark patterns and are strictly prohibited by law**.

### Audit Deficiencies in Phase 7
1. **Implicit Consent Mocks:** Test harnesses and early UI forms included pre-selected consent states (`defaultChecked={true}`).
2. **Session Decoupling:** The consent recording endpoint accepted consent submissions without verifying that the payload was bound to an active authenticated session for the specified customer ID.
3. **Missing Section 6(9) Lifecycle:** While consent recording was implemented, the technical capability to easily withdraw consent and propagate that revocation downstream was incomplete.

---

## 2. Remediated Architecture & Consent Invariants

The remediated `ConsentManager` in `src/lib/consent/manager.ts` establishes three non-negotiable architectural invariants:

```mermaid
flowchart TD
    CONSENT_SUBMIT["Consent Submission Payload"] --> AUTH_CHECK{"Session Authenticated & Matches User ID?"}
    AUTH_CHECK -->|"No / Spoofed"| BLOCK_SPOOF["Security Exception: Unauthenticated Session Linkage"]
    AUTH_CHECK -->|"Valid Session"| PRE_CHECK{"Was Checkbox Pre-Selected?"}
    
    PRE_CHECK -->|"Yes (Pre-ticked)"| BLOCK_DARK["Regulatory Exception: Pre-selected consent violates CCPA & DPDP"]
    PRE_CHECK -->|"No (Affirmative Click)"| RECORD["Record Itemized Consent with Cryptographic Signature"]
    
    RECORD --> STORE["Persist: IP, UserAgent, NoticeVersion, Timestamp, PurposeID"]
    
    STORE --> WITHDRAW_EVENT["Customer Invokes DPDP Section 6(9) Withdrawal"]
    WITHDRAW_EVENT --> EVAL_WITHDRAW{"Is Purpose Mandatory Statutory Servicing?"}
    EVAL_WITHDRAW -->|"Yes (Loan Servicing / PMLA)"| REFUSE_MANDATORY["Preserve Mandatory Processing (Section 17 Exemption)"]
    EVAL_WITHDRAW -->|"No (Optional Marketing / Analytics)"| REVOKE_OPTIONAL["Cease Processing Immediately -> Downstream Event Emitted"]
```

### 2.1 Invariant 1: Affirmative Action Only (No Pre-Selection)
- Every consent checkbox on the platform is explicitly initialized to `false` (`checked={false}`).
- The backend API verifies the boolean flag `affirmativeActionTaken: true`. If a client submits `preSelected: true`, the API rejects the request with HTTP 400:
  `Pre-selected consent without affirmative action is prohibited under DPDP Section 6 and CCPA Dark Pattern Guidelines`.

### 2.2 Invariant 2: Cryptographic Session Binding
- Submitting a consent record requires an active session token.
- The consent record captures:
  - `user_id`: Authenticated customer identifier.
  - `session_id`: Cryptographically verified session token.
  - `ip_address`: Source IP address.
  - `user_agent`: Client browser/device fingerprint.
  - `notice_version`: Exact version of the privacy notice displayed at the time of affirmative click.
  - `signature`: HMAC-SHA256 digest of the consent payload signed with the platform integrity key.

### 2.3 Invariant 3: Section 6(9) Real-Time Revocation Engine
Under Section 6(9) of the DPDP Act (which entered into force on 13 November 2026), Data Principals can withdraw consent as easily as it was given:
1. The customer profile exposes a real-time **Consent Management Center**.
2. Customers can toggle off consent for optional processing purposes (e.g., credit improvement tips, promotional SMS, partner offers).
3. Revocation takes effect immediately:
   - Sets `status: 'REVOKED'` and `revoked_at: NOW()`.
   - Triggers transactional outbox events to downstream microservices and email/SMS queues to cease processing.
4. **Statutory Preservation:** For core lending operations (credit underwriting during active application, EMI debit mandate, loan servicing, and PMLA retention), the interface informs the customer that statutory data processing continues under DPDP Section 17 and RBI NBFC-P2P Directions.

---

## 3. UI/UX Truthfulness & Transparency Remediations

- In `LenderOnboardingWizard.tsx` and `BorrowerOnboardingWizard.tsx`, all consent agreements are displayed with distinct, itemized checkboxes for:
  1. Terms of Service & P2P Participant Agreement.
  2. Bureau Pull Consent (CICRA 2005).
  3. DigiLocker / Aadhaar Offline Verification Consent.
  4. Platform Privacy Notice (DPDP Act Section 5).
- None of the checkboxes are pre-checked.
- Users cannot advance to the next onboarding step until all mandatory checkboxes have received active affirmative clicks.

---

## 4. Verification & Test Evidence

The consent engine was verified in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Pre-Selected Rejection:** Confirmed that attempting to record consent marked as pre-selected throws `Pre-selected consent without affirmative action strictly rejected`.
- **Session Spoofing Rejection:** Confirmed that submitting consent without an authenticated session throws `Unauthenticated / spoofed user consent strictly blocked`.
- **Mandatory Consent Blocking:** Confirmed that proceeding without affirmative consent strictly blocks onboarding progression.
- **Section 6(9) Enforceability:** Confirmed that withdrawal of consent successfully updates status to `REVOKED` and halts optional communication pipelines.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `01_lender_statutory_exposure.png`: Shows affirmative, unbundled consent checkboxes on lender onboarding.
- `09_privacy_and_retention_controls.png`: Shows the customer consent governance portal with real-time Section 6(9) withdrawal toggles.
