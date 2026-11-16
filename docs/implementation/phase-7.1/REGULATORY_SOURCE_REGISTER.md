# AUTHORITATIVE REGULATORY SOURCE & PARAGRAPH MAPPING REGISTER

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 — Regulatory Accuracy, KYC Verification & Compliance Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Audit Baseline Date:** 16 November 2026  
**Status:** **AUTHORITATIVE & VERIFIED**  

---

## 1. Reserve Bank of India — NBFC-P2P Master Directions

- **Official Source:** [RBI Master Direction - Non-Banking Financial Company - Peer to Peer Lending Platform (Reserve Bank) Directions, 2017 (Updated/Consolidated 2025)](https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12934)
- **Reference Number:** `RBI/DOR/2025-26/370`
- **Date of Consolidation/Issue:** 28 November 2025

### Verified Paragraph Mappings
| Paragraph Number | Statutory Subject & Regulatory Requirement | Platform Component & Architectural Enforcement |
| :--- | :--- | :--- |
| **Paragraphs 12–19** | Registration & Certificate of Registration (CoR); Net Owned Fund (NOF) requirement of ₹2 crore. | `RegulatoryExecutionGate.ts` enforces fail-closed testbed mode; blocks live financial origination without formal CoR. |
| **Paragraphs 22–24** | Permissible activities; prohibited activities (no balance-sheet lending, no credit guarantees, no proprietary wallets, no auto-matching/pooling). | Model A architecture; zero platform wallet balance; dual-escrow bank routing (`EscrowAccountManager.ts`). |
| **Paragraph 26** | **Exposure Limits & CA Net-Worth Certification**: Maximum ₹50 lakh aggregate exposure across all P2P platforms per lender. When aggregate exposure exceeds ₹10 lakh across P2P platforms, practicing Chartered Accountant certificate certifying minimum net worth of ₹50 lakh is mandatory. | `LenderOnboardingService.validateLenderExposure()` enforces ₹50L cap, ₹10L trigger, and validates certified net worth $\ge ₹50\text{L}$ with ICAI UDIN and 12-month expiry. |
| **Paragraph 27** | Single borrower cap: Maximum ₹50,000 across all tenures by an individual lender. Single borrower aggregate cap: Maximum ₹10,00,000 across all P2P platforms. Maximum tenure: 36 months. | Database CHECK constraints (`chk_allocation_slice_cap`) and underwriting rules enforce strict slice and aggregate caps. |
| **Paragraphs 32–36** | Operating guidelines; participant due diligence; Model A manual selection (explicit affirmative lender selection per loan slice; no auto-invest, no FMPP). | `MarketplaceService.ts` and `BorrowerOnboardingWizard.tsx`; separate digital loan agreements between lender and borrower. |
| **Paragraphs 37–39** | Escrow accounts (Dual-Escrow mechanism operated by independent Bank Trustee); mandatory monthly credit reporting to all 4 CICs. | Dual-escrow ledger architecture (`ICICI Trustee Services`) and bureau adapters (`CICRA 2005`). |
| **Paragraphs 40–46** | Disclosures, transparent APR, Fair Practices Code, and Key Fact Statements (KFS). | Formatted KFS generation with annualized percentage rate (APR) and zero hidden fees. |
| **Paragraphs 47–50** | Recovery conduct; contact hours limited to 08:00–19:00 IST; customer data confidentiality. | Fair Practices Collections Barrier (`FairPracticesFilter.ts`) and UIDAI Sec 29 data masking. |
| **Paragraphs 51–53** | **Customer Grievance Redressal**: Board-approved policy; disposal within maximum of **1 Month** from receipt; display of GRO coordinates; Reserve Bank - Integrated Ombudsman Scheme, 2021 applicability. | `GrievanceRedressalService.ts` enforces 1-month statutory SLA, 48-hour internal acknowledgment SLA, and configurable GRO governance. |
| **Paragraphs 54–59** | IT governance, cyber security framework, data localization within Indian borders, and business continuity. | Encrypted local vault (`DocumentVaultService.ts`) and Indian sovereign data localization. |

---

## 2. Reserve Bank of India — KYC Master Directions

- **Official Source:** [RBI Master Direction - Know Your Customer (KYC) Direction, 2016 (Updated December 2025)](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=12943)
- **Reference Number:** `RBI/DOR/2025-26/361`
- **Issued:** 28 November 2025 | **Updated:** 29 December 2025

### Verified Section Mappings
| Section Number | Regulatory Mandate | Platform Implementation |
| :--- | :--- | :--- |
| **Section 14–16** | Customer Identification Procedure (CIP); Officially Valid Documents (OVDs); PAN verification; Masked Aadhaar storage. | `PanVerificationAdapter.ts` (format validation vs provider verification) and `AadhaarDigilockerAdapter.ts` (zero raw Aadhaar storage). |
| **Section 33** | **Beneficial Ownership (Juridical Entities)**: Controlling ownership interest thresholds (> 10% for Companies, > 10% for Partnerships/LLPs, $\ge 10\%$ for Trusts); Senior Managing Official (SMO) fallback test. | `BusinessKycService.ts` models entity-specific rules, SMO fallback, and untraceable chain detection. |
| **Section 38** | Customer Risk Categorization into Low, Medium, and High tiers based on objective parameters. | `AmlComplianceEngine.evaluateRisk()` computes explainable scores ($0 - 100$) across 4 dimensions. |
| **Section 41–42** | **Politically Exposed Persons (PEPs)**: Senior management approval and Enhanced Due Diligence (EDD); Non-automatic rejection principle. International sanctions obligations (UNSC 1267, 1988, 1718). | `AmlComplianceEngine.screenPep()` flags PEP for EDD review; never automatically rejects clean public officials. |
| **Section 58** | **Record Management & Preservation**: Preserving customer identification and address records for at least 5 years post-account closure / cessation of relationship. | Dual-Clock Retention Engine (`StatutoryRetentionEngine.ts`) implements separate identity retention clock. |

---

## 3. Prevention of Money Laundering Act, 2002 (PMLA) & Rules 2005

- **Statute Reference:** Act No. 15 of 2003 (as amended) & PML (Maintenance of Records) Rules, 2005 (Amended 2023)

### Verified Statutory Sections
| Section / Rule | Statutory Provision | Architectural Implementation |
| :--- | :--- | :--- |
| **Section 11A** | Verification of identity by reporting entity through Aadhaar authentication or other officially valid documents. | Offline KYC XML & Digilocker integration with zero raw Aadhaar retention. |
| **Section 12(1)(a)** | **Transaction Records Retention**: Maintain all transaction records for at least **5 years from the date of the transaction**. | `StatutoryRetentionEngine.evaluateTransactionRecordClock()` triggers retention from `TRANSACTION_DATE`. |
| **Section 12(1)(c) & (e)** | **Identity & Relationship Records Retention**: Maintain records of identity, address, account files, and business correspondence for at least **5 years after the business relationship has ceased or account has been closed, whichever is later**. | `StatutoryRetentionEngine.evaluateCustomerRelationshipClock()` triggers retention from `MAX(ClosureDate, TerminationDate)`. |
| **PML Rules Rule 9(3)** | Beneficial ownership determination thresholds (Amended 2023: 10% across companies, partnerships, trusts). | `BusinessKycService.ts` validates ownership chains and arithmetic completeness ($100\%$). |

---

## 4. Digital Personal Data Protection Act, 2023 (DPDP Act)

- **Gazette Notification Reference:** `G.S.R. 843(E)`, Ministry of Electronics and Information Technology (MeitY), dated 13 November 2025
- **Notification Schedule:** Phased Commencement

### Dated Phased Commencement Schedule (As of 16 November 2026)
| Commencement Date | Legislative Reference | Provision Scope | Platform Status & Implementation |
| :--- | :--- | :--- | :--- |
| **13 November 2025** | Clause (a) of G.S.R. 843(E) | Sections 1, 2, 18–26 (Short title, definitions, establishment of Data Protection Board of India). | **IN_FORCE**: Mapped in `dpdp_commencement_register`. |
| **13 November 2026** | Clause (b) of G.S.R. 843(E) | **Section 6(9)** (Right to withdraw consent with ease) & **Section 27(1)(d)** (DPBI powers). | **IN_FORCE**: Active statutory duty; implemented in `ConsentManagementService.withdrawConsent()`. |
| **13 May 2027** | Clause (c) of G.S.R. 843(E) | Sections 3–5, 6(1)–(8), 7–17 (Data Fiduciary obligations, itemised notice, affirmative consent, DSAR access rights). | **FUTURE_COMMENCEMENT**: Implemented under **PROACTIVE_ADOPTION** (Legal basis: Indian Contract Act 1872 & SPDI Rules 2011). |
