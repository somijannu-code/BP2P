# ADR-001: KYC Identity Sourced from PAN + Aadhaar, Straight-Through with Exception Review

**Status:** Accepted (owner instruction 2026-12-05: "follow top-industry practice; fetch every detail by PAN and Aadhaar").
**Resolves:** D1 (authoritative DOB / identity source) and D2 (borrower KYC checker policy) from `CURRENT_BLOCKERS_AND_NEXT_STEPS.md`.
**Regulatory basis:** RBI (Non-Banking Financial Companies – Know Your Customer) Directions, 2025, RBI/DOR/2025-26/361, 28 Nov 2025 (updated 29 Dec 2025), as summarised from rbi.org.in on 2026-12-05. Paragraph numbers below refer to that text and must be re-confirmed by compliance before go-live.

## Decision

### D1: Identity comes from verified sources, never from what the customer types
| Data | Source | Notes |
|---|---|---|
| Full name, DOB, gender, address, photo | **Aadhaar e-document via DigiLocker** (signed Aadhaar / offline XML, digital signature verified) with explicit consent; or **CKYC download** using the customer's KYC Identifier with consent | Digital signature verification + live photo required for equivalent e-documents (para 5(1)(x), 23(3)(iii)); CKYC download with consent (para 23(4)) |
| PAN validity, name, DOB match, PAN–Aadhaar link | **PAN verification against the issuing authority** through a licensed provider | Mandatory verification against the issuer (paras 17(10), 23(5), 44(4)) |
| Liveness / face match | Selfie vs. Aadhaar photo through a licensed provider | Industry practice for non-face-to-face onboarding; live photo is required for e-document and digital KYC routes |
| Bank account | Penny-drop with name match | Already implemented (sandbox) |

Cross-checks for automatic acceptance: PAN valid and active; PAN DOB = Aadhaar DOB; PAN name ↔ Aadhaar name match ≥ provider threshold; face match ≥ threshold; bank name match ≥ threshold; age ≥ 18 (from verified DOB); AML / PEP / sanctions screening clear.

The verified record is written to `identity_records` (existing columns `pan_blind_index`, `pan_encrypted`, `pan_masked`, `aadhaar_masked`, `aadhaar_xml_hash`, `uidai_ref_token`, `full_legal_name`, `date_of_birth`). Eligibility rules, including `RULE-LND-AGE`, read only this record.

### Aadhaar handling rules (non-negotiable)
- **The full Aadhaar number is never collected, stored or logged.** Only the masked last 4 digits, the provider reference token and the document SHA-256 are kept (existing adapter invariant; Aadhaar Act §29).
- **Aadhaar is voluntary.** RBI KYC treats it as optional outside subsidy schemes, so customers who decline must have an alternative: CKYC download, another officially valid document via DigiLocker, or V-CIP. The flow must not force Aadhaar.
- **Aadhaar OTP e-KYC is not used as the sole method.** Accounts opened that way are limited, for loans to term loans with aggregate sanctions up to ₹60,000 a year, and need full KYC within a year (para 25). That is incompatible with P2P limits (₹50,000 per lender–borrower pair, up to ₹50 lakh per lender). OTP e-KYC also requires PMLA s.11A notification of the NBFC.

### D2: Straight-through processing for clean cases; maker-checker for exceptions
- **Both borrowers and lenders** are auto-verified when every check above passes and risk is LOW or MEDIUM. This is standard industry practice; RBI KYC does not require officer review for these non-face-to-face routes, but rejections must record reasons (para 18).
- Anything else creates a **compliance case** reviewed by maker → checker (maker ≠ checker; existing `MakerCheckerEngine`). This covers any mismatch, low score, PEP / sanctions hit, HIGH risk, provider error / timeout, or a customer choosing a non-Aadhaar route.
- Non-face-to-face customers are **flagged for enhanced monitoring** (para 44): funding must come from the verified own bank account, and transactions only from the onboarding mobile number.
- After verification, the KYC record is uploaded or updated to **CKYCR**, flagged appropriately. Per the Dec 2025 amendment, the entity that last uploaded or updated the record is responsible for its verification.

### Sandbox behaviour
- `LIVE_AADHAAR_KYC_ENABLED`, `LIVE_PAN_VERIFICATION_ENABLED` and `LIVE_CKYCR_ENABLED` stay **false**.
- Sandbox providers return **deterministic synthetic identities from a fixture table keyed by synthetic PAN**. They do not echo back the user's typed details (the current adapter does; this is fixed in 58.1). Every record is labelled `SANDBOX_SIMULATED` and stays prohibited in production by the existing gates.
- Going live requires owner contracts with a DigiLocker requester / licensed KYC aggregator, a PAN verification provider, CKYC (CERSAI) access and a face-match provider, plus legal sign-off.

## Implementation plan (Phase 58)

| Step | Change | Main files |
|---|---|---|
| 58.1 | Identity provider contract: `fetchAadhaarEDocument` (DigiLocker), `verifyPanDetailed` (name, DOB, status, Aadhaar-link), `downloadCkyc`, `matchFace`; sandbox fixtures keyed by synthetic PAN | `src/lib/kyc/providers/types.ts`, `sandbox-*-provider.ts`, `provider-registry.ts`, `adapters/aadhaar-adapter.ts` |
| 58.2 | `IdentityVerificationService.verifyIdentity(participant)`: runs checks, writes `identity_records` (encrypted PAN, masked Aadhaar), returns a decision of `AUTO_VERIFIED` or `EXCEPTION` with reasons | `src/lib/kyc/identity-verification-service.ts` (new) |
| 58.3 | Exception → idempotent compliance case (one open case per participant); checker approval → `KYC_VERIFIED`; rejection with recorded reason | `src/lib/compliance/maker-checker.ts`, migration `040_identity_verification_and_kyc_cases.sql` (additive: unique open-case index, decision columns) |
| 58.4 | Single authoritative onboarding status (`customer_onboarding_applications`), with `onboarding_progress` updated in the same transaction | `src/lib/onboarding/{lender,borrower,lifecycle}.ts`, `src/lib/kyc/verification-service.ts` |
| 58.5 | Eligibility reads the verified DOB from `identity_records` (already the case); self-declared DOB only pre-fills forms | `src/lib/compliance/eligibility/service.ts` |
| 58.6 | APIs + UI: "Verify with DigiLocker" consent step, PAN step, alternative path (CKYC / V-CIP request), status page; admin exception queue | `src/app/api/v1/onboarding/verification/{aadhaar,identity}/route.ts`, onboarding components, `/admin/kyc` |
| 58.7 | Tests: auto-verify happy path; each mismatch → case; maker ≠ checker; no raw Aadhaar anywhere (DB, logs, responses); production gates still block simulated KYC; age rule from verified DOB | `tests/phase-58/*` |
