# PURPOSE-SPECIFIC CONSENT MANAGEMENT SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/consent/manager.ts` (`ConsentManagerService`)  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Context & Legal Principles

The platform's consent management architecture is built to comply with two strict statutory frameworks:
1. **Digital Personal Data Protection Act, 2023 (DPDP Act)**:
   - **Section 6(1)**: Consent must be **free, specific, informed, unconditional, and unambiguous with a clear affirmative action**.
   - **Section 6(2)**: Any part of consent which limits the provisions of the Act shall be invalid.
   - **Section 6(4)**: Consent requests must be accompanied or preceded by an itemised notice in clear and plain language.
   - **Section 6(7)**: The data principal has the right to withdraw consent with the ease with which it was given.
   - **Prohibition of "Bundled Consent"**: Blanket "Accept All" checkboxes are strictly prohibited.
2. **RBI NBFC-P2P Directions 2025 (Model A Requirements)**:
   - Platform terms consent does **NOT** grant authority to invest funds or pool money.
   - Every individual loan allocation mandates separate, affirmative, explicit lender selection.

---

## 2. Unbundled Consent Taxonomy

Consents are granularly classified into **MANDATORY** (prerequisite for platform operation under contract) and **OPTIONAL** (granularly revocable):

| Consent Identifier | Category | Purpose Description | Statutory Authority | Revocable? |
| :--- | :--- | :--- | :--- | :--- |
| `TERMS_OF_SERVICE` | Mandatory | Platform operating agreement and borrower/lender participant terms. | Indian Contract Act, 1872 | No (Account closure required) |
| `PRIVACY_POLICY` | Mandatory | Personal data processing for onboarding, verification, and servicing. | DPDP Act 2023 §6 | No (Account closure required) |
| `KYC_PROCESSING` | Mandatory | CIP, OVD corroboration, and CKYCR registry communication. | RBI KYC Directions §15 | No (Account closure required) |
| `PAN_VERIFICATION` | Mandatory | NSDL database inquiry to validate PAN validity and entity category. | Income Tax Act, 1961 §139A | No (Account closure required) |
| `BANK_VERIFICATION` | Mandatory | Penny drop (IMPS) inquiry to verify account ownership. | RBI Digital Lending Guidelines §5 | No (Account closure required) |
| `BUREAU_INQUIRY` | Mandatory (Borrower) | Credit report pull from authorized credit bureaus (CIBIL/Experian). | CICRA 2005 §20 | No (Account closure required) |
| `MARKETPLACE_LISTING` | Mandatory (Borrower) | Displaying anonymized credit and risk profile to registered lenders. | RBI P2P Directions §6(2) | No (During active listing) |
| `STATUTORY_EXPOSURE_LIMITS` | Mandatory (Lender) | Affirmation of ₹50L aggregate P2P lending cap across all platforms. | RBI P2P Directions §6(1)(i) | No (Statutory requirement) |
| `MODEL_A_RISK_ACKNOWLEDGMENT` | Mandatory (Lender) | Explicit acknowledgment that P2P lending is unsecured with risk of loss. | RBI P2P Directions §6(1)(iv) | No (Statutory requirement) |
| `COMMUNICATION_WHATSAPP` | **Optional** | Transactional & operational updates delivered via WhatsApp. | DPDP Act 2023 §6(7) | **Yes** (Instant withdrawal) |
| `MARKETING_PROMOTIONS` | **Optional** | Platform promotional offers, referral programs, and rate updates. | DPDP Act 2023 §6(7) | **Yes** (Instant withdrawal) |

---

## 3. Cryptographic Immutability & Provenance

Every consent interaction is cryptographically hashed and stored in `customer_consent_records`:
- `consent_text_sha256`: A SHA-256 hash computed over the exact legal text presented to the user at the moment of consent.
- `version`: The semantic version (e.g. `1.0.0`) of the policy document.
- `ip_address` & `user_agent`: Network coordinates of the client.
- `granted_at`: ISO-8601 UTC timestamp.
- `withdrawn_at`: Populated upon revocation.

```typescript
// Proof of Cryptographic Immutability
const consentDigest = crypto
  .createHash("sha256")
  .update(legalNoticeText, "utf8")
  .digest("hex");
```

---

## 4. Consent Withdrawal Architecture (DPDP §6(7))

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant UI as Consent Settings UI
    participant CM as ConsentManagerService
    participant DB as customer_consent_records
    participant Core as Platform Core Services

    Customer->>UI: Toggle Off Optional Consent (e.g. MARKETING_PROMOTIONS)
    UI->>CM: withdrawConsent(participantId, 'MARKETING_PROMOTIONS')
    CM->>DB: Query Active Consent Record
    alt Consent is OPTIONAL
        CM->>DB: UPDATE status = 'WITHDRAWN', withdrawn_at = NOW()
        CM->>Core: Update Communication Preferences
        CM-->>UI: Return HTTP 200 (Consent Successfully Withdrawn)
    else Consent is MANDATORY
        CM->>DB: Check if Customer has Active Loans or Open Account
        alt Active Relationship Exists
            CM-->>UI: Return HTTP 400 (Cannot withdraw mandatory consent during active relationship. Account closure required.)
        else No Active Loans
            CM-->>UI: Advise Customer to Execute Complete Account Closure Workflow
        end
    end
```

### Statutory Protection Against Arbitrary Withdrawal
While optional consents can be revoked instantaneously via the user settings UI, **mandatory consents cannot be unilaterally revoked while active lending contracts or debt obligations exist**. Under Section 8(7) of the DPDP Act and Section 12 of PMLA, data processing required for legal compliance and contractual performance takes precedence over erasure or consent withdrawal.
