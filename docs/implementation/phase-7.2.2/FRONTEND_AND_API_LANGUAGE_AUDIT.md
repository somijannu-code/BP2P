# Frontend and API Language Audit

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.2  
**Scope:** Admin Compliance Workspace, Borrower/Lender DSAR UI, API Responses, Error Messages, and User Disclosures  

---

## 1. Audit Scope & Remediation Objectives

Phase 7.2.2 conducted an exhaustive audit of all user-facing, admin-facing, and API response language across the platform to ensure strict fidelity to the DPDP Act commencement status and statutory legal grounds:
1. **Eliminate Mislabeled Statutory Consents:** Prohibit phrases like "irrevocable consent" when referring to mandatory KYC, PAN, Bank verification, or credit bureau checks.
2. **Eliminate False Claims of In-Force Section 6(9) Withdrawal:** Update all disclosures explaining consent withdrawal to cite platform internal privacy controls anticipating Section 6(4), while accurately citing Section 6(9) for Consent Manager registration.
3. **Eliminate Section 17(1)(b) References:** Remove any user-facing or audit text claiming Section 17(1)(b) as an NBFC retention ground.

---

## 2. Component-by-Component Remediation Findings

### 2.1 Admin Compliance AML Workspace (`src/components/admin/ComplianceAmlWorkspace.tsx`)

| File Location | Pre-Audit Text | Remediated Audit Text | Legal Rationale |
|---|---|---|---|
| Line 479 | `• 13 Nov 2026: Phase 2 Section 6(9) Consent Withdrawal & Section 27(1)(d) DPBI voluntary undertakings (IN_FORCE).` | `• 13 Nov 2026: Phase 2 Section 6(9) Consent Manager Registration & Section 27(1)(d) DPBI voluntary undertakings (IN_FORCE).` | Section 6(9) is Consent Manager registration, NOT consent withdrawal. |
| Line 480 | `• 13 May 2027: Phase 3 Sections 3–5, 6(1)–(8), 7–17 (FUTURE_COMMENCEMENT - Proactive Adoption underway).` | `• 13 May 2027: Phase 3 Sections 3–5, 6(1)–(8) [including Section 6(4)–(6) Consent Withdrawal], 7–17 (FUTURE_COMMENCEMENT - Internal privacy controls operating proactively).` | Clarifies that Section 6(4)–(6) is the true withdrawal framework scheduled for 13 May 2027. |

### 2.2 Consent Management Service (`src/lib/consent/manager.ts`)

| API / Method | Pre-Audit Message | Remediated Audit Message | Legal Rationale |
|---|---|---|---|
| `withdrawConsent` (Success) | `"Consent for '${purposeCode}' successfully withdrawn under DPDP Act 2023 Section 6(9)."` | `"Consent for '${purposeCode}' successfully withdrawn under platform internal privacy controls (anticipating DPDP Act Section 6(4))."` | Avoids asserting live statutory authority under Section 6(9) for withdrawal; clarifies internal privacy control. |
| `withdrawConsent` (Statutory Block) | `"Statutory Retention Block: Mandatory consent '${purposeCode}' cannot be withdrawn while a loan, application, or servicing account remains active."` | `"Processing Required by Law: Purpose '${purposeCode}' is mandated by applicable statutory and regulatory obligations (PMLA 2002 Section 12, PML Rules 2005 Rule 3, and RBI KYC Master Directions Section 16/58). Personal data processing cannot be unilaterally withdrawn under customer consent because consent is not the legal ground for this processing (DPDP Act Section 4(1)(b) / Section 7(c)). Ceasing the customer relationship and closing all accounts is required to initiate statutory retention countdown."` | Replaces false "mandatory consent" notion with authentic "processing required by law" doctrine. |
| `withdrawConsent` (Contractual Block) | General mandatory block | `"Contractual Necessity: Purpose '${purposeCode}' is required for the performance of the platform service agreement under the Indian Contract Act, 1872. Account closure and relationship termination is required to terminate contractual processing."` | Distinguishes contractual performance from statutory command and consent. |

### 2.3 Statutory Retention Engine (`src/lib/security/retention-engine.ts`)

| Method / Output | Pre-Audit Text | Remediated Audit Text | Legal Rationale |
|---|---|---|---|
| `evaluateDsarDeletionRequest` (Active Block) | `rejectionReason: "STATUTORY_RETENTION_ACTIVE: Data Principal erasure request subordinated to mandatory statutory record retention until ${endDate}."`<br/>`statutoryBasis: "DPDP Act 2023 Section 17(1)(b) override & PMLA Section 12(1)"` | `rejectionReason: "STATUTORY_RETENTION_ACTIVE: Data Principal erasure request subordinated to mandatory statutory record retention until ${endDate}. Statutory command under PMLA 2002 Section 12(1) and RBI KYC Master Directions 2025 Section 58 (aligned with DPDP Section 8(7) statutory retention carve-out)."`<br/>`statutoryBasis: "PMLA 2002 Section 12(1)(a)/(c)/(e) & RBI KYC Master Directions 2025 §58"` | Eliminates Section 17(1)(b) (court/tribunal exemption); grounds retention in PMLA §12 and RBI KYC §58. |
| `evaluateDsarDeletionRequest` (Expired Allowance) | `statutoryBasis: "DPDP Act 2023 Section 12 (Statutory retention period successfully lapsed)"` | `statutoryBasis: "PMLA retention expired; erasure permitted under platform data minimisation and DPDP Section 12(3)"` | Clarifies that PMLA retention lapse permits erasure under DPDP Section 12(3). |

---

## 3. API Response Verification

When a client queries `/api/v1/onboarding/consents` or invokes consent management, the API returns the enriched structure:

```json
{
  "purposeCode": "KYC_PROCESSING",
  "title": "Customer Identification & KYC Processing",
  "isMandatory": true,
  "processingLegalBasis": "PROCESSING_REQUIRED_BY_LAW",
  "withdrawalBehavior": "PROCESSING_REQUIRED_BY_LAW",
  "applicableParty": "ALL",
  "version": "v1.0",
  "isActive": true
}
```

And for optional marketing:

```json
{
  "purposeCode": "MARKETING_OPT_IN",
  "title": "Marketing and Promotional Updates",
  "isMandatory": false,
  "processingLegalBasis": "CONSENT_BASED",
  "withdrawalBehavior": "ALLOW_SELF_SERVICE",
  "applicableParty": "ALL",
  "version": "v1.0",
  "isActive": true
}
```

The UI utilizes `processingLegalBasis` to render accurate badges:
- 🔵 **Statutory Obligation (PMLA & RBI KYC)**
- 🟡 **Contractual Necessity (Service Agreement)**
- 🟢 **Consent-Based (Self-Service Revocation Supported)**
