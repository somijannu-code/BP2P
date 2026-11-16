# Regulatory Control & Compliance Traceability Matrix

**Document Reference:** `docs/product-spec/phase-2/REGULATORY_CONTROL_MATRIX.md`  
**Classification:** Statutory Traceability, Audit Evidence & Risk Control Architecture  
**Primary Regulatory Baseline:** Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025  
**Notification Reference:** `RBI/DOR/2025-26/370` | `DOR.FIN.REC.No.289/03.10.124/2025-26` (November 28, 2025)  
**Official Source URL:** `https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12934`  
**Date Verified:** November 2026  
**Disclaimer:** *This document represents a technical and product control specification, not a formal legal opinion. All statutory interpretations must be formally reviewed and ratified by qualified Indian financial services legal counsel.*

---

## 1. Statutory Control Matrix (RBI Directions, 2025)

The table below provides a clause-by-clause mapping of statutory requirements to specific software and operational controls implemented in the platform:

| # | Regulatory Clause & Topic | Official Source & Reference | Statutory Mandate | Software / Architectural Control | Accountable Business Owner | Verification & Testing Method | Required Legal Confirmation |
|:---:|:---|:---|:---|:---|:---:|:---|:---:|
| **1** | **Base Layer Classification** | Master Directions 2025, Sec 3(1)(a) & SBR Directions | Platform must remain in the **Base Layer** of Scale-Based Regulation (SBR). | Financial reporting module restricts balance sheet leverage to Base Layer prudential limits ($\le 7.0$ leverage ratio). | Chief Financial Officer | Automated quarterly SBR ratio test script | Confirm Base Layer return reporting format |
| **2** | **Net Owned Funds (NOF)** | Master Directions 2025, Sec 4(1)(b) | Minimum unimpaired NOF of **₹2,00,00,000** (₹2 Crore) maintained at all times. | Periodic NOF tracking dashboard; alerts CFO if operational losses erode regulatory capital threshold. | Chief Financial Officer | Annual statutory audit reconciliation | Auditor certification on Form Annex-I |
| **3** | **Prohibition of Own-Book Lending** | Master Directions 2025, Sec 6(1)(i) | Platform **cannot lend on its own balance sheet** or take balance sheet credit risk. | Core Banking Ledger separates platform operating equity from loan receivables. Platform cannot appear as lender of record. | Principal Architect / CTO | Integration test: verify platform GL is never debited for loan creation | Ratify that no balance-sheet loans exist |
| **4** | **Prohibition of Credit Guarantees / FLDG** | Master Directions 2025, Sec 6(1)(ii) | Platform cannot provide First Loss Default Guarantees (FLDG), credit insurance, or return assurances. | Complete absence of guarantee reserve funds or risk-smoothing modules in codebase. Explicit risk disclaimer in contracts. | Chief Risk Officer | Code audit: verify zero insurance/guarantee logic in matching | Legal review of Master Terms of Service |
| **5** | **Prohibition of Public Deposits** | Master Directions 2025, Sec 6(1)(iii) | Cannot accept public deposits; cannot issue debit cards, wallets, or PPIs. | Zero "platform wallet" balance. All customer funds reside exclusively in Trustee Escrow accounts. | Head of Banking Ops | Escrow balance reconciliation audit | Confirm bank escrow agreement structure |
| **6** | **Aggregate Lender Exposure Cap** | Master Directions 2025, Sec 7(1)(a) | Aggregate lender exposure across all P2P platforms capped at **₹50,00,000**. | Hard API validation interceptor: blocks investments if `CurrentExposure + NewInvestment > 500000000 paise`. | Compliance Officer | Unit test `test_lender_50L_cap_rejection` | Confirm self-declaration legal validity |
| **7** | **CA Certificate for Lenders > ₹10L** | Master Directions 2025, Sec 7(1)(b) | Investments $> ₹10,00,000$ mandate a CA certificate certifying Net Worth $\ge ₹50,00,000$. | Document upload workflow; account locked at ₹10L ceiling until verified CA certificate is approved by Compliance Officer. | Compliance Officer | Automated gate test: attempts $>₹10L$ fail without approved CA doc | Verify acceptable CA certificate template |
| **8** | **Single Borrower Exposure Cap** | Master Directions 2025, Sec 7(2)(a) | Single lender exposure to the same borrower capped at **₹50,000**. | Database constraint and API validation: `CHECK (amount <= 5000000)`. Slicing algorithm bounds tranches. | Principal Architect | Unit test `test_single_borrower_50K_cap` | Confirm interpretation applies to gross principal |
| **9** | **Aggregate Borrower Borrowing Cap** | Master Directions 2025, Sec 7(2)(b) | Total borrower exposure across all P2P platforms capped at **₹10,00,000**. | Bureau aggregation rule + self-declaration: auto-declines loan requests where `ExistingP2PDebt + Requested > ₹10L`. | Chief Risk Officer | Integration test with simulated bureau tradelines | Confirm bureau tradeline query scope |
| **10**| **Maximum Loan Tenure** | Master Directions 2025, Sec 7(3) | Loan maturity permitted up to a maximum of **36 months** (3 years). | Product configuration engine hardcodes `tenure <= 36`. API validator rejects any loan $> 36$ months. | Head of Product | Schema validator test on loan origination endpoint | None (Statutory clear line) |
| **11**| **Dual-Escrow Trustee Operation** | Master Directions 2025, Sec 8(1) | All fund transfers routed through Bank-Promoted Trustee Escrow 1 (Lender) and Escrow 2 (Borrower). | Dedicated Trustee Escrow Service adapter; zero debit authority for platform; segregated virtual accounts. | Head of Banking Ops | End-to-end sandbox disbursement/collection test | Review tripartite Trustee Escrow Agreement |
| **12**| **T+1 Bank Working Day Escrow Aging** | Master Directions 2025, Sec 8(2) | Unallocated funds in Escrow 1 must not sit idle; must be returned within regulatory aging limit. | Automated hourly escrow aging daemon initiates auto-refund of unallocated funds $> 1$ bank working day. | Head of Banking Ops | Automated integration test simulating T+1 refund trigger | Confirm definition of bank working day |
| **13**| **Individual Lender Approval** | Master Directions 2025, Sec 9(1) | Lenders must individually review and affirmatively approve each specific loan recipient. | Individual approval click required per loan slice. Elimination of legacy blind FMPP auto-investing bots. | Head of Product | UI/UX test: verify no funds allocated without user click | Ratify that basket-approval meets individual consent |
| **14**| **Prohibition of Guaranteed Returns** | Master Directions 2025, Sec 10(1) | Platform cannot advertise, guarantee, or assure fixed yields (e.g. "Earn 12%"). | Content management validation: zero fixed return claims. Standardized APR display on all investor screens. | Head of Marketing / Compliance | Automated static analysis scanning UI for prohibited phrases | Review marketing guidelines |
| **15**| **Mandatory Key Fact Statement (KFS)** | RBI Digital Lending Directions 2025 | Standardized KFS showing APR, all upfront fees, and cooling-off terms prior to loan execution. | Automated PDF/A KFS generation engine; borrower digital checkbox mandatory before loan agreement signing. | Compliance Officer | PDF inspection & automated APR formula validation | Validate KFS template against RBI circular |
| **16**| **Cooling-Off / Look-Up Period** | RBI Digital Lending Directions 2025 | Borrowers given explicit window (minimum 3 days) to exit without pre-payment penalty. | Loan status enters `COOLING_OFF` for 72 hours post-signing; disbursement occurs only upon window expiry. | Operations Manager | Lifecycle state machine test: verify disbursement delay | Confirm cooling-off duration for short tenures |
| **17**| **Mandatory CIC Bureau Reporting** | CICRA 2005 & Master Directions 2025 | Monthly reporting of all borrower tradelines to CIBIL, Experian, Equifax, and CRIF High Mark. | Automated batch worker generating standard TUDF 6.0 format files for scheduled SFTP transmission. | Head of Data / Risk | TUDF syntax validator test against bureau specs | Confirm CIC membership registration |
| **18**| **Fair Practices Collections Conduct** | Master Directions on Fair Practices Code | Permitted collection contact strictly between 08:00 and 19:00 IST; zero harassment or public shaming. | Telephony CRM dialer automatically blocks outbound recovery calls outside 08:00–19:00 IST. Call recording enabled. | Collections Manager | Dialing window time-lock automated test | Review collection agency code of conduct |
| **19**| **Aadhaar Masking & Data Protection** | Aadhaar Act Sec 29 & DPDP Act 2023 | 12-digit Aadhaar numbers must never be stored. Store only masked `XXXX-XXXX-1234` and UIDAI token. | Database schema uses `masked_aadhaar VARCHAR(14)`. Digilocker parser extracts and discards raw 12 digits. | Chief Information Security Officer | Automated static code & database secret scan | Ratify UIDAI eKYC token handling |
| **20**| **India Data Residency** | RBI IT Governance Directions 2023 | 100% of financial, transaction, and personal data stored exclusively within Indian territory. | AWS Mumbai (`ap-south-1`) and Hyderabad (`ap-south-2`) hosting only. Cloud cross-border replication disabled. | Principal Architect / CISO | Cloud infrastructure configuration audit | Confirm cloud vendor data residency agreement |

---

## 2. Distinction: Regulatory Rules vs. Internal Policies

To maintain operational clarity, the platform distinguishes **Statutory Rules** (mandatory law) from **Internal Policies** (risk appetite choices):

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                   STATUTORY RULES VS. INTERNAL POLICIES                     │
├──────────────────────────────────────┬──────────────────────────────────────┤
│ STATUTORY MANDATES (Non-Negotiable)  │ INTERNAL POLICIES (Configurable)     │
├──────────────────────────────────────┼──────────────────────────────────────┤
│ - Max ₹50L aggregate lender cap      │ - Minimum bureau score: 640          │
│ - Max ₹50K single-borrower cap       │ - Maximum FOIR ratio: 55%            │
│ - Max ₹10L aggregate borrower cap    │ - Target diversification: 50 slices  │
│ - Max 36-month loan tenure           │ - Platform facilitation fee: 1.5–2.5%│
│ - Dual-escrow trustee operation      │ - Borrower age bracket: 21–58 years  │
│ - Zero return guarantees             │ - Minimum net monthly salary: ₹25,000│
│ - Aadhaar masking (last 4 digits)    │ - Internal credit risk grades (A–D)  │
└──────────────────────────────────────┴──────────────────────────────────────┘
```

*Architectural Invariant: Internal policies can be modified through approved configuration tables, but no configuration setting can relax or bypass a Statutory Mandate.*
