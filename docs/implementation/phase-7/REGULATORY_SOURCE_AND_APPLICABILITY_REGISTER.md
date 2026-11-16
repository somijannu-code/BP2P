# REGULATORY SOURCE AND APPLICABILITY REGISTER

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Environment Status:** **Sandbox Development Testbed (Not an RBI-Registered Entity)**  
**Version:** 1.0 (Audited & Pinned)  

---

## 1. Operating Model & Entity Applicability Framework

To maintain absolute regulatory transparency and legal integrity, compliance obligations within this software platform are classified across four distinct legal operating postures:

```
+--------------------------------------------------------------------------------------------------------+
|                                    OPERATING ENTITY CLASSIFICATION                                     |
+--------------------------------------------------------------------------------------------------------+
| [Tier 1] Actual Regulated Entity: Registered NBFC-P2P (Certificate of Registration holding company)   |
| [Tier 2] Licensed Partner Entity: Co-originating Bank / Core NBFC partner                             |
| [Tier 3] Lending Service Provider (LSP): Technology vendor operating digital lending applications      |
| [Tier 4] Local Development Testbed: Current software simulation & pre-production engineering sandbox   |
+--------------------------------------------------------------------------------------------------------+
```

### Critical Legal Disclaimers
1. **No Regulatory Certificate Held**: `lendenclub-p2p-platform` is currently operating as a **local development testbed (Tier 4)**. Neither the software platform nor its testbed instances possess a Certificate of Registration (CoR) under Section 45-IA of the Reserve Bank of India Act, 1934.
2. **No Live Bureau or Regulatory Reporting**: Zero live credit reporting (CIBIL, Experian, Equifax, CRIF High Mark) or live regulatory filings (FIU-IND, ORFS, CKYCR) are authorized or performed.
3. **Fail-Closed Execution Gate**: Any compliance control requiring external statutory licensing, live CERSAI CKYCR connection, or production CCA eSign is marked **`BLOCKED — LEGAL APPROVAL`** for live production invocation and operates strictly via sandbox mock adapters.

---

## 2. Authoritative Regulatory Sources

| # | Regulatory Authority / Statute | Official Citation / Circular Reference | Core Subject Matter | Effective Status |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Reserve Bank of India (RBI)** | *RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025* (RBI/DOR/2025-26/370) & 2017 Master Directions as amended (Aug 2024) | Scope of activities, Model A manual marketplace, lender caps, escrow mechanism, transparent disclosures | Active & Binding |
| **2** | **Reserve Bank of India (RBI)** | *RBI (Non-Banking Financial Companies – Know Your Customer) Directions, 2025* (RBI/DOR/2025-26/361) / Master Direction - KYC Direction, 2016 | Customer identification procedures (CIP), CDD, EDD, Officially Valid Documents (OVDs), PAN & Bank verification | Active & Binding |
| **3** | **Government of India** | *Prevention of Money-laundering Act, 2002 (PMLA)* & *PML (Maintenance of Records) Rules, 2005* | Statutory obligation to verify client identity, maintain records for 5 years, beneficial ownership thresholds (Rule 9) | Statutory Enactment |
| **4** | **Ministry of Home Affairs / FIU-IND** | *Unlawful Activities (Prevention) Act, 1967 (UAPA)* Section 51A & UNSC Resolutions 1267, 1988, 1718 | Mandatory screening against designated terrorist lists, freezing assets, reporting suspicious transactions | Statutory Enactment |
| **5** | **CERSAI / FIU-IND** | *Central KYC Records Registry (CKYCR) Operating Guidelines* | Mandatory search, download, and upload of customer KYC records to national registry | Operational Standard |
| **6** | **Reserve Bank of India (RBI)** | *Credit Information Companies (Regulation) Act, 2005 (CICRA)* & CIC Regulations, 2006 | Customer consent for credit bureau pull, confidential handling of CIR, periodic reporting | Statutory Enactment |
| **7** | **Government of India** | *Digital Personal Data Protection Act, 2023 (DPDP Act)* & Applicable Notified Provisions | Notice, purpose-specific consent, data minimization, right to access, right to correction, right to erasure | Partially Notified / Phased |
| **8** | **Government of India / UIDAI** | *Aadhaar (Targeted Delivery of Financial and Other Subsidies, Benefits and Services) Act, 2016* & Sec 29 Regulations | Strict prohibition of raw Aadhaar storage, mandatory masking (`XXXX-XXXX-1234`), offline XML/Digilocker consent | Statutory Enactment |
| **9** | **Government of India** | *Information Technology Act, 2000* (Sections 10A, 43A, 72A) & SPDI Rules, 2011 | Legal validity of electronic contracts, data encryption, reasonable security practices | Statutory Enactment |
| **10** | **Government of India** | *Indian Contract Act, 1872* | Validity of bilateral digital agreements, capacity to contract, lawful consideration | Statutory Enactment |

---

## 3. Statutory Traceability & Control Mapping Matrix

Every customer onboarding, KYC, AML, consent, and privacy control implemented in Phase 7 maps directly to an authoritative statutory provision:

| Control ID | Regulatory Source & Provision | Statutory Mandate | Applicable Entity | Responsible Implementation | Test Suite Reference | Legal Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CTRL-ONB-01** | RBI NBFC-P2P Directions 2025 §6(1) | Cap borrower exposure across all P2P platforms to ₹10,00,000 (100,000,000 paise). | Registered NBFC-P2P | `BorrowerApplicationService` & schema check constraint | `phase7-onboarding.test.ts` (T-01) | **VERIFIED (Sandbox)** |
| **CTRL-ONB-02** | RBI NBFC-P2P Directions 2025 §7(1) | Cap aggregate lender exposure to ₹50,00,000; require CA net-worth cert above ₹10,00,000. | Registered NBFC-P2P | `LenderProfileService` & statutory aggregate check | `phase7-onboarding.test.ts` (T-02) | **VERIFIED (Sandbox)** |
| **CTRL-ONB-03** | RBI NBFC-P2P Directions 2025 §7(2) | Single-borrower lender exposure cap of ₹50,000 (5,000,000 paise). | Registered NBFC-P2P | `ManualMarketplaceService` & DB check constraint | `phase7-onboarding.test.ts` (T-03) | **VERIFIED (Sandbox)** |
| **CTRL-KYC-01** | RBI KYC Directions 2025 §15(a) | Mandatory PAN verification against issuing authority database (NSDL / Income Tax). | Reporting Entity (RE) | `PanVerificationAdapter` (NSDL format & sandbox mock) | `phase7-onboarding.test.ts` (T-04) | **VERIFIED (Sandbox Adapter)** |
| **CTRL-KYC-02** | RBI KYC Directions 2025 §16 & UIDAI Sec 29 | Zero raw Aadhaar storage; mandatory masking to `XXXX-XXXX-1234`; Digilocker token. | All Entities / LSPs | `AadhaarDigilockerAdapter` & `identity_records` bytea AES-256 | `phase7-onboarding.test.ts` (T-05) | **VERIFIED (Sandbox / Hardened)** |
| **CTRL-KYC-03** | RBI Digital Lending Guidelines 2022 §5 | Bank account ownership verification via penny drop / name match fuzzy ratio. | RE & LSP | `BankAccountVerificationAdapter` & `bank_accounts` | `phase7-onboarding.test.ts` (T-06) | **VERIFIED (Sandbox Adapter)** |
| **CTRL-KYC-04** | PMLA Rule 9(3) (2023 Amendment) | Beneficial Ownership identification: $\ge 10\%$ for Companies, $\ge 10\%$ for Partnerships/LLPs, $\ge 10\%$ for Trusts. | Reporting Entity (RE) | `BusinessKycService` & `beneficial_owners` schema | `phase7-onboarding.test.ts` (T-07) | **VERIFIED (Sandbox)** |
| **CTRL-AML-01** | UAPA Section 51A & UNSC 1267/1988/1718 | Mandatory sanctions screening before customer onboarding or fund disbursement. | Reporting Entity (RE) | `SanctionsScreeningAdapter` (marked SANDBOX) | `phase7-onboarding.test.ts` (T-08) | **VERIFIED (Sandbox Adapter)** |
| **CTRL-AML-02** | RBI KYC Directions 2025 §41 | Politically Exposed Persons (PEPs) identification, Senior Management approval, and mandatory EDD. | Reporting Entity (RE) | `PepScreeningAdapter` & `compliance_cases` (Maker-Checker) | `phase7-onboarding.test.ts` (T-09) | **VERIFIED (Sandbox Adapter)** |
| **CTRL-AML-03** | RBI KYC Directions 2025 §38 | Customer Risk Categorization into Low, Medium, and High Risk with transparent explainability. | Reporting Entity (RE) | `CustomerRiskAssessmentEngine` | `phase7-onboarding.test.ts` (T-10) | **VERIFIED (Sandbox)** |
| **CTRL-CON-01** | DPDP Act 2023 §6 & §7 | Purpose-specific, unbundled, versioned, affirmative consent; no pre-checked boxes. | Data Fiduciary | `ConsentManagementService` & `consent_records` | `phase7-onboarding.test.ts` (T-11) | **VERIFIED (Sandbox)** |
| **CTRL-CON-02** | RBI NBFC-P2P Aug 2024 Amendments §12 | Model A explicit affirmative investment consent for every individual loan slice. | Registered NBFC-P2P | `lender_consent_records` (Phase 4 integration) | `phase7-onboarding.test.ts` (T-12) | **VERIFIED (Sandbox)** |
| **CTRL-PRV-01** | DPDP Act 2023 §8 & SPDI Rules §5 | Data minimization, authenticated short-lived document tokens, field-level encryption. | Data Fiduciary | `DocumentVaultService` & AES-256-GCM | `phase7-onboarding.test.ts` (T-13) | **VERIFIED (Sandbox)** |
| **CTRL-PRV-02** | PMLA Section 12(1) vs DPDP §12 | Right to erasure subject to mandatory 5-year statutory record retention. | Reporting Entity (RE) | `PrivacyGovernanceService` (Erasure blocker for active loans) | `phase7-onboarding.test.ts` (T-14) | **VERIFIED (Sandbox)** |
| **CTRL-GOV-01** | RBI KYC Directions 2025 §4 | Maker-Checker dual control: reviewer cannot approve own recommended decision on sensitive cases. | Reporting Entity (RE) | `MakerCheckerEngine` & `compliance_case_actions` | `phase7-onboarding.test.ts` (T-15) | **VERIFIED (Sandbox)** |
| **CTRL-GRV-01** | RBI NBFC-P2P Directions 2025 §13 | Formal customer grievance workflow with Grievance Redressal Officer (GRO) & 30-day escalation clock. | Registered NBFC-P2P | `GrievanceRedressalService` & `grievance_tickets` | `phase7-onboarding.test.ts` (T-16) | **VERIFIED (Sandbox)** |

---

## 4. Conditional Controls & Legal Dependencies (Status: `BLOCKED — LEGAL APPROVAL`)

The following capabilities are architected in code via interfaces and sandbox adapters, but are intentionally and strictly **blocked from live execution** pending formal regulatory registration, licensing, and production vendor agreements:

```
[BLOCKED -- LEGAL APPROVAL 01] Live CKYCR Production Upload / Download
Reason: Requires formal CERSAI reporting entity registration number and institutional PKI credentials.
Status in Sandbox: Fully simulated via CkycrAdapter with realistic mock CKYC registry responses.

[BLOCKED -- LEGAL APPROVAL 02] Live NSDL / Income Tax PAN Verification API
Reason: Requires bilateral commercial contract with Protean (NSDL) / UTIITSL / authorized GSTN GSP.
Status in Sandbox: Evaluated using standard PAN regex checksums and sandbox testbed dictionaries.

[BLOCKED -- LEGAL APPROVAL 03] Live UIDAI Aadhaar e-KYC / OTP Verification
Reason: Requires authorized AUA/KUA license or Sub-AUA agreement approved by UIDAI.
Status in Sandbox: Emulates Digilocker XML offline verification. Zero raw Aadhaar numbers stored.

[BLOCKED -- LEGAL APPROVAL 04] Live Credit Bureau Data Ingestion & Monthly Reporting
Reason: Requires formal membership in TransUnion CIBIL, Experian, Equifax, or CRIF under CICRA 2005.
Status in Sandbox: Emulated via internal deterministic scorecard and mock bureau responses.

[BLOCKED -- LEGAL APPROVAL 05] FIU-IND Cash / Suspicious Transaction Reporting (STR / CTR)
Reason: Requires registered Principal Officer credentials on FINnet 2.0 portal.
Status in Sandbox: Compliance engine logs STR-ready audit events locally without external transmission.
```

---

## 5. Summary & Sign-Off

This register establishes the baseline legal mapping for all Phase 7 compliance deliverables. Every control is traced to an exact statute, tested in sandbox automation, and isolated from live regulatory risk.
