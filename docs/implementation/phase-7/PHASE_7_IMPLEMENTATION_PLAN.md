# PHASE 7 IMPLEMENTATION PLAN — CUSTOMER ONBOARDING, KYC/AML, IDENTITY VERIFICATION, CONSENT MANAGEMENT & REGULATORY COMPLIANCE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Execution Strategy:** Sandbox-first implementation with production-ready provider abstractions and strict regulatory and financial safety controls  
**Git Branch:** `phase-7/customer-onboarding-and-compliance`  
**Git Baseline Commit:** `2f7d544`  
**Status:** **ACTIVE IMPLEMENTATION**  

---

## 1. Executive Charter & Swarm Team Roles

Under Google Antigravity Native Swarm orchestration, the project operates as an integrated institutional fintech product, compliance, security, and engineering team:

1. **Principal Fintech Architect**: Owns end-to-end domain model, participant lifecycle, provider abstraction boundaries, and architectural coherence across phases.
2. **RBI Regulatory Analyst**: Maps requirements to RBI Master Directions (NBFC-P2P Directions 2025 RBI/DOR/2025-26/370 and KYC Directions 2025 RBI/DOR/2025-26/361), PMLA 2002, and DPDP Act 2023.
3. **AML/CFT Compliance Specialist**: Defines Customer Due Diligence (CDD), Enhanced Due Diligence (EDD), PEP, sanctions screening, and beneficial ownership thresholds.
4. **KYC & Identity Verification Engineer**: Builds provider-agnostic abstractions and sandbox adapters for PAN, Bank Penny-Drop, CKYCR, and Digilocker Aadhaar XML.
5. **Privacy & Data Protection Engineer**: Implements DPDP Act 2023 compliance, purpose-specific consent management, data minimization, zero raw Aadhaar storage, and masking.
6. **Senior Backend Engineer**: Authors Next.js API routes under `/api/v1/onboarding/*` and `/api/v1/admin/compliance/*` with server-side validation and idempotency.
7. **Senior Frontend Engineer**: Builds accessible, high-density, multi-step customer onboarding journeys and compliance management consoles.
8. **Product Designer (UI/UX Pro Max & Unslop)**: Eliminates artificial marketing claims, ensures clear progress trackers, and crafts purposeful fintech interfaces.
9. **Database Architect**: Authors migration `007_customer_onboarding_kyc_aml_and_compliance.sql` with forward-only schema integrity, check constraints, and indexes.
10. **Application Security Engineer**: Enforces field-level encryption, role-based access control (RBAC), maker-checker authorization, and fail-closed regulatory execution gates.
11. **QA Automation Engineer**: Delivers automated unit, integration, and 20-step synthetic end-to-end workflow tests (`phase7-onboarding-and-compliance.test.ts`).
12. **Independent Compliance Reviewer**: Adversarially challenges statutory applicability, consent boundaries, and screening false-positive workflows.
13. **Independent Code Reviewer**: Audits source code for memory leaks, type safety, security flaws, and consistency with repository guidelines.

---

## 2. Repository Pre-Implementation Audit & Asset Inventory

An audit of the codebase (`src/` and `docs/`) establishes existing capabilities versus required Phase 7 additions:

### Existing Reusable Assets
| Component / Table | Location | Capabilities Available | Phase 7 Reuse Strategy |
| :--- | :--- | :--- | :--- |
| **Participants Table** | `001_core_schema.sql` | `id`, `participant_type`, `mobile_number`, `email`, `status` | Core identity anchor; expand status lifecycle via customer onboarding records. |
| **Identity Records Table** | `001_core_schema.sql` | `pan_blind_index`, `pan_masked`, `pan_encrypted`, `aadhaar_masked` | Reuse encryption & blind index patterns; bridge to full KYC verification engine. |
| **Bank Accounts Table** | `001_core_schema.sql` | `account_number_masked`, `ifsc_code`, `is_penny_drop_verified` | Retain bank table; introduce dedicated verification requests & provider logs. |
| **RBAC Guard** | `src/lib/auth/rbac.ts` | Multi-role extraction, tenant isolation, collections balance barrier | Expand roles: `COMPLIANCE_OFFICER`, `MAKER`, `CHECKER`, `GRO`. |
| **Financial Execution Gate** | `src/lib/safety/execution-gate.ts` | Fail-closed gate for live money movement | Complement with `RegulatoryExecutionGate` for identity verification and bureau queries. |
| **Transactional Outbox** | `003_p2p_subledger_and_outbox.sql` | Event emission for asynchronous domain events | Publish onboarding and KYC status transition events (`KYC_VERIFIED`, etc.). |
| **Underwriting Engine** | `src/lib/underwriting/engine.ts` | Deterministic scorecards, FOIR, CIBIL simulator | Connect verified KYC output as strict prerequisite for underwriting evaluation. |
| **Operations Landing** | `src/components/admin/InstitutionalOperationsLanding.tsx` | 6-tab operational console with live database stats | Integrate new dedicated **Compliance & AML Workspace** tab. |

### Redundant / Legacy Code to Decommission or Replace
- **Legacy Prototype KYC Endpoint** (`src/app/api/kyc/verify/route.ts`): Prototype route executing unverified mock state updates without audit trails. Must be superseded by `/api/v1/onboarding/kyc/verify`.
- **Legacy Prototype Modal** (`src/components/KycModal.tsx`): Hardcoded mock inputs without save-and-resume or purpose-specific consents. Must be replaced by institutional onboarding journeys.

---

## 3. High-Level Architecture & Domain Model

```
+--------------------------------------------------------------------------------------------------------+
|                                    CUSTOMER ONBOARDING & COMPLIANCE LAYER                              |
+--------------------------------------------------------------------------------------------------------+
                                                    |
         +------------------------------------------+------------------------------------------+
         |                                                                                     |
         v                                                                                     v
+----------------------------------+                                          +----------------------------------+
|    CUSTOMER ONBOARDING ENGINE    |                                          |   COMPLIANCE & AML/CFT ENGINE    |
+----------------------------------+                                          +----------------------------------+
| 1. Registration & Auth           |                                          | 1. Customer Due Diligence (CDD)  |
| 2. Customer Type Selection       |                                          | 2. Enhanced Due Diligence (EDD)  |
|    - Individual Borrower         |                                          | 3. PEP Screening Adapter         |
|    - Individual Lender           |                                          | 4. Sanctions Screening Adapter   |
|    - Business Borrower           |                                          | 5. Risk Assessment Engine        |
| 3. Profile & Contact Verify      |                                          | 6. Beneficial Ownership Engine   |
| 4. Document Management           |                                          | 7. Maker-Checker Review Queue    |
| 5. Purpose-Specific Consent      |                                          | 8. Grievance Redressal (GRO)     |
+----------------------------------+                                          +----------------------------------+
         |                                                                                     |
         +------------------------------------------+------------------------------------------+
                                                    |
                                                    v
+--------------------------------------------------------------------------------------------------------+
|                                    IDENTITY VERIFICATION ADAPTERS                                      |
+--------------------------------------------------------------------------------------------------------+
|  - PAN Verification Adapter (NSDL / Protean / Sandbox)                                                 |
|  - Bank Account Penny-Drop Adapter (NPCI / IMPS / Sandbox)                                             |
|  - CKYCR Retrieval & Search Adapter (CERSAI / Sandbox)                                                 |
|  - Aadhaar Offline XML / Digilocker Adapter (UIDAI Masked Only - ZERO Raw Aadhaar Storage)             |
|  - Document Malware Scanning & Encryption Adapter                                                      |
+--------------------------------------------------------------------------------------------------------+
                                                    |
                                                    v
+--------------------------------------------------------------------------------------------------------+
|                              REGULATORY & SAFETY EXECUTION GATES                                       |
|               (All live identity/screening calls fail-closed in sandbox environment)                  |
+--------------------------------------------------------------------------------------------------------+
```

---

## 4. Phased Implementation Roadmap (14 Stages)

### Stage 1: Repository and Regulatory Audit
- Complete inspection of codebase, migrations, and prior phase artifacts.
- Author `docs/implementation/phase-7/PHASE_7_IMPLEMENTATION_PLAN.md`.

### Stage 2: Applicability Assessment and Operating Model Dependencies
- Review statutory authorities (RBI NBFC-P2P 2025, RBI KYC Directions 2025, PMLA 2002, DPDP Act 2023).
- Author `docs/implementation/phase-7/REGULATORY_SOURCE_AND_APPLICABILITY_REGISTER.md`.

### Stage 3: Customer Identity and Onboarding Architecture
- Database migration `007_customer_onboarding_kyc_aml_and_compliance.sql`:
  - `onboarding_applications`, `customer_profiles`, `identity_verification_requests`, `bank_verification_requests`.
  - Customer status lifecycle state machine with 14 deterministic states.
- Domain service `src/lib/onboarding/lifecycle.ts`.

### Stage 4: Borrower and Lender Onboarding Services
- Individual borrower onboarding workflow with progressive disclosure and save-and-resume.
- Individual lender onboarding workflow with statutory net-worth declarations and risk suitability.
- Domain services `src/lib/onboarding/borrower.ts` and `src/lib/onboarding/lender.ts`.

### Stage 5: KYC Provider Abstraction & Sandbox Adapters
- Provider interface `IKycProviderAdapter` with explicit statuses (`NOT_CONFIGURED`, `MOCK`, `SANDBOX`, `CONNECTED`, `VERIFIED`, `BLOCKED`).
- Adapters in `src/lib/kyc/adapters/`:
  - `PanVerificationAdapter`: NSDL format validation, checksum, sandbox simulator.
  - `BankAccountVerificationAdapter`: Penny drop, name match fuzzy ratio, IFSC check.
  - `CkycrAdapter`: CKYC search and record download simulation.
  - `AadhaarDigilockerAdapter`: Digilocker XML token simulation with mandatory masking (`XXXX-XXXX-1234`). Zero raw Aadhaar numbers.

### Stage 6: Business KYC and Beneficial Ownership
- Schema for business entities: `business_entities`, `beneficial_owners`, `authorized_signatories`.
- PMLA Rule 9(3) beneficial ownership thresholds (Companies $\ge 10\%$, Partnerships $\ge 10\%$, Trusts $\ge 10\%$).
- Domain service `src/lib/kyc/business.ts`.

### Stage 7: AML/CDD/EDD and Screening Architecture
- Screening engine in `src/lib/compliance/screening.ts`:
  - Sanctions screening against UN 1267/1988/1718 and MHA UAPA list (marked SANDBOX).
  - PEP screening with domestic/foreign PEP flags, relative/associate indicators, and non-automatic rejection.
  - Customer Risk Assessment: Deterministic low, medium, high risk classification.
  - Enhanced Due Diligence (EDD) case creation.

### Stage 8: Purpose-Specific Consent Management
- Centralized consent service in `src/lib/consent/manager.ts`.
- Database tables: `consent_purposes`, `consent_records`, `consent_history`.
- Separate loan-specific investment consent under Model A.

### Stage 9: Privacy and Document Security
- Data minimization and tokenized access in `src/lib/security/document-vault.ts`.
- Masking rules for PII (PAN, Aadhaar, bank accounts).
- Data subject rights under DPDP Act 2023: Access, correction, and statutory retention-aware erasure.

### Stage 10: Compliance Operations Console & Maker-Checker
- Server-side Maker-Checker enforcement (`src/lib/compliance/maker-checker.ts`): Creators cannot approve their own recommended decisions.
- Real database-backed metrics API `/api/v1/admin/compliance/metrics`.
- Compliance management queue endpoints.

### Stage 11: Grievance Redressal Workflow
- RBI Master Directions Paragraph 13 & Ombudsman Scheme alignment.
- Ticket logging, assignment to Grievance Redressal Officer (GRO), 30-day escalation clock in `src/lib/compliance/grievance.ts`.

### Stage 12: Frontend Redesign and Customer Journeys
- Multi-step Borrower Onboarding Wizard (`BorrowerOnboardingWizard.tsx`).
- Dedicated Lender Onboarding Wizard (`LenderOnboardingWizard.tsx`).
- Customer Verification Status Tracker (`CustomerVerificationTracker.tsx`).
- Integrated Compliance Tab in `InstitutionalOperationsLanding.tsx`.

### Stage 13: Security and Automated Testing
- Comprehensive test suite `tests/phase7-onboarding-and-compliance.test.ts`.
- 20-step synthetic end-to-end onboarding, KYC, AML, Consent, Maker-Checker workflow.
- Integration into `tests/run-all-tests.ts`.
- Next.js production build verification.

### Stage 14: Independent Review & Documentation
- Author all 22 required documents in `docs/implementation/phase-7/`.
- Capture headless browser screenshots.
- Master Completion Report and Phase Boundary Stop.

---

## 5. Verification Invariants & Non-Negotiable Boundaries

1. **Strict Sandbox Safety**: Zero real identity verification, zero real credit bureau inquiries, zero live banking transactions (`REGULATORY_ENVIRONMENT=sandbox`).
2. **Zero Raw Aadhaar Storage**: Storing, transmitting, or logging an unmasked 12-digit Aadhaar number is strictly prohibited by law (UIDAI Act Section 29) and blocked by code.
3. **Model A Invariant**: General platform terms or KYC consent never constitutes affirmative investment consent. Every loan investment slice requires separate affirmative consent.
4. **Segregation of Duties**: Compliance makers cannot approve their own case decisions. Recovery personnel cannot alter KYC or financial records.
5. **Phase Boundary**: All activity ceases at the completion of Phase 7. No Phase 8 execution without explicit user authorization.
