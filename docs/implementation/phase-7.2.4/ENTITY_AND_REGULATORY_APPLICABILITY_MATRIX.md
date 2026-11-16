# Entity & Regulatory Applicability Matrix

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Audit Dimension:** Institutional Legal Entity Responsibility & Regulatory Authority  
**Date:** 16 November 2026  

---

## 1. Executive Summary & Legal Entity Taxonomy

A foundational error in earlier development cycles was the conflation of the software codebase/operator with an RBI-registered Non-Banking Financial Company (NBFC-P2P). 

In Indian jurisprudence, software code does not possess legal personality, nor does developing or operating a financial codebase automatically endow an entity with statutory powers or obligations under the **Reserve Bank of India Act, 1934** or the **Prevention of Money Laundering Act, 2002 (PMLA)**.

Under Section 45-IA of the RBI Act and Paragraph 12 of the RBI NBFC-P2P Directions, 2025:
> *"No non-banking financial company shall commence or carry on the business of a peer to peer lending platform without obtaining a certificate of registration (CoR) from the Reserve Bank."*

Phase 7.2.4 establishes an authoritative 8-tier entity taxonomy and defines the exact entity relationships, contractual boundaries, and statutory allocations.

---

## 2. The 8 Institutional Entity Roles

```mermaid
flowchart TD
    subgraph Regulatory & Statutory Authorities
        RBI["Reserve Bank of India (RBI)"]
        FIU["FIU-IND"]
        ITD["Income Tax Dept"]
        DPBI["Data Protection Board"]
    end

    subgraph Platform Governance
        RE["2. Proposed NBFC-P2P Legal Entity<br/>(Applicant; CoR Pending)"]
        LP["3. Licensed NBFC-P2P Partner<br/>(Contingent Partner Entity)"]
        SO["1. Software Operator / Technology Fiduciary<br/>(LenDenClub Technologies)"]
    end

    subgraph Institutional Infrastructure
        ET["4. Bank / Escrow Trustee<br/>(ICICI Trustee Services)"]
        CIC["5. Credit Information Companies<br/>(CIBIL, Experian, Equifax, CRIF)"]
        KYC["6. Third-Party KYC Providers<br/>(Protean, UIDAI, CERSAI)"]
    end

    subgraph Participants
        BOR["8. Borrower Participant"]
        LEN["8. Lender Participant"]
    end

    RE -.->|CoR Application| RBI
    SO -->|Technology Service Agreement| RE
    RE -->|Trustee Escrow Agreement| ET
    RE -->|CIC Membership| CIC
    SO -->|API Integration Contract| KYC
    BOR -->|Borrower Agreement| RE
    LEN -->|Lender Agreement & Para 46 Decl| RE
    BOR <==>|Bilateral Loan Contract| LEN
```

### 1. LenDenClub Software Operator (Technology Platform)
- **Legal Form:** Private Limited Technology Company.
- **Role:** Data Fiduciary under DPDP Act 2023 / Outsourced Technology Service Provider.
- **Licensing Status:** Unlicensed entity. Does NOT hold an RBI CoR.
- **Legal Authority:** Cannot independently perform statutory reporting under PMLA §12 or CICRA §15. Operates purely under contractual authority.
- **Classification Status:** Any activity claiming direct statutory reporting authority for this operator alone is classified as **`ENTITY_APPLICABILITY_UNVERIFIED`**.

### 2. Proposed NBFC-P2P Legal Entity (LenDenClub P2P Applicant)
- **Legal Form:** Company incorporated under Companies Act, 2013, seeking registration as an NBFC-P2P.
- **Role:** Proposed Regulated Entity (RE).
- **Licensing Status:** `PENDING_APPLICATION` with RBI.
- **Legal Authority:** Subject to hard execution gate; cannot commence live lending until CoR is granted.

### 3. Licensed NBFC-P2P Partner Entity (Contingent Architecture)
- **Legal Form:** Existing RBI-registered NBFC-P2P.
- **Role:** Regulated Lending Entity under a Co-lending / Platform Integration Agreement.
- **Licensing Status:** Holds active RBI CoR.
- **Statutory Authority:** Fully subject to PMLA §12, RBI KYC Directions 2025, and RBI P2P Directions 2025.

### 4. Escrow Trustee Bank
- **Legal Form:** Scheduled Commercial Bank and SEBI-registered Trustee Company (e.g. ICICI Bank & ICICI Trustee Services Ltd).
- **Role:** Independent Escrow Agent pursuant to RBI NBFC-P2P Directions 2025 Paragraph 37.
- **Legal Authority:** Holds legal title and operating control over the Disbursement Escrow and Repayment Escrow. Platform software operator has zero direct balance-sheet custody.

### 5. Credit Information Companies (CICs)
- **Legal Form:** Companies licensed under CICRA 2005 (TransUnion CIBIL, Experian, Equifax, CRIF High Mark).
- **Role:** Statutory Credit Repositories.
- **Legal Authority:** Regulated by CICRA 2005. Receives monthly credit reporting under Section 15 and provides CIRs upon explicit borrower consent under RBI Paragraph 23(3).

### 6. Third-Party KYC & Identity Providers
- **Entities:** Protean e-Gov Technologies (NSDL PAN verification), UIDAI (Aadhaar Offline XML), CERSAI (Central KYC Registry).
- **Role:** Identity Verifiers / Authorized Agencies.
- **Contractual Relationship:** Master Services Agreements (MSAs) with the Licensed NBFC-P2P or Software Operator as an authorized agent.

### 7. Data Processor / Outsourced Service Provider
- **Role:** Cloud hosting (AWS ap-south-1), communication gateways (SMS/Email aggregators).
- **Obligations:** Bound by strict data processing agreements (DPAs) under DPDP Act Section 8(2) and RBI IT Outsourcing Directions.

### 8. Platform Participants (Borrowers and Lenders)
- **Borrower:** Individual or MSME seeking unsecured credit; executes Borrower Agreement and bilateral loan contracts.
- **Lender:** High-net-worth or retail investor committing capital; executes Lender Agreement, affirmative Model A loan slice selections, and statutory Paragraph 46 risk declarations.

---

## 3. Purpose-by-Purpose Entity Responsibility Matrix

| # | Purpose Code | Actual Technical Activity | Responsible Legal Entity | Governing Relationship | Legal Basis under Responsible Entity | Regulatory Status in Sandbox | Handling if Software Operator Claims Direct Authority Alone |
|---|---|---|---|---|---|---|---|
| 1 | `KYC_PROCESSING` | CDD, CIP, sanctions & PEP screening | Licensed NBFC-P2P (Reporting Entity) | PMLA §12 statutory duty | `VERIFIED_LEGAL_OBLIGATION` | `SANDBOX_PROVISIONAL` | `ENTITY_APPLICABILITY_UNVERIFIED` (Operator is processor only) |
| 2 | `PAN_VERIFICATION` | Format validation & issuing authority verification | Licensed NBFC-P2P | RBI KYC 2025 Para 17(10); IT Act 2025 §262 | `VERIFIED_LEGAL_OBLIGATION` (Conditional on submission) | `SANDBOX_PROVISIONAL` | Format validation is platform check; live verification requires RE |
| 3 | `BANK_VERIFICATION` | Bank account identification & escrow eligibility | Software Operator & Escrow Trustee | RBI P2P 2025 Para 37; Trustee Escrow Agmt | `VERIFIED_LEGAL_OBLIGATION` & `CONTRACTUAL_NECESSITY` | `SANDBOX_PROVISIONAL` | Valid; operator and trustee collaborate under Para 37 |
| 4 | `BUREAU_INQUIRY` | Accessing CIR from CIBIL/Experian | Licensed NBFC-P2P (CIC Member) | RBI P2P 2025 Para 23(3) | **`VERIFIED_CONSENT`** | `SANDBOX_PROVISIONAL` | `ENTITY_APPLICABILITY_UNVERIFIED` (Unlicensed operator cannot query CIC) |
| 5 | `CREDIT_REPORTING` | Furnishing repayment and default data to CICs | Licensed NBFC-P2P | CICRA 2005 §15; RBI P2P Para 39 | `VERIFIED_LEGAL_OBLIGATION` (Agreement clause) | `SANDBOX_PROVISIONAL` | `ENTITY_APPLICABILITY_UNVERIFIED` (Operator cannot furnish data to CIC) |
| 6 | `MARKETPLACE_ANONYMOUS_LISTING` | Publishing loan terms anonymously | Software Operator | Borrower Listing Terms §4; RBI Para 40 | `VERIFIED_CONTRACTUAL_NECESSITY` | `SANDBOX_PROVISIONAL` | Valid; operator performs requested listing service |
| 7 | `BORROWER_IDENTITY_DISCLOSURE` | Releasing identity to committed lenders | Licensed NBFC-P2P | RBI P2P 2025 Para 40(1)(i) | **`VERIFIED_CONSENT`** | `SANDBOX_PROVISIONAL` | Valid; conditioned upon explicit consent on record |
| 8 | `LENDER_MODEL_A_DECLARATION` | Obtaining statutory risk acknowledgement | Licensed NBFC-P2P | RBI P2P 2025 Para 46 | `VERIFIED_LEGAL_OBLIGATION` | `SANDBOX_PROVISIONAL` | Valid statutory gate; distinct from selection workflow |
| 9 | `TERMS_OF_SERVICE` | Core user account management | Software Operator | Indian Contract Act; Master Terms §3 | `VERIFIED_CONTRACTUAL_NECESSITY` | `SANDBOX_PROVISIONAL` | Valid bilateral platform contract |
| 10 | `PRIVACY_POLICY` | Privacy notice delivery logging | Software Operator (Data Fiduciary) | DPDP Act 2023 §5; SPDI Rules | `INTERNAL_POLICY` | `SANDBOX_PROVISIONAL` | Valid evidentiary compliance record |
| 11 | `COMMUNICATION_CHANNELS` | Transmitting essential 2FA & servicing notices | Software Operator | Platform Service Agmt §8; Fair Practices | `VERIFIED_CONTRACTUAL_NECESSITY` | `SANDBOX_PROVISIONAL` | Valid; servicing only (marketing excluded) |
| 12 | `MARKETING_OPT_IN` | Promotional messaging & newsletters | Software Operator | DPDP Act 2023 §6(1) & (4) | **`VERIFIED_CONSENT`** | `SANDBOX_PROVISIONAL` | Valid optional consent |
| 13 | `THIRD_PARTY_DATA_ENRICHMENT` | Alternative data broker enrichment | Unlicensed Software Operator | None established | **`ENTITY_APPLICABILITY_UNVERIFIED`** | `GATED_BY_COR` (Blocked) | **BLOCKED PERMANENTLY** |

---

## 4. Architectural Enforcement: Execution Gate Protection

1. **Fail-Closed Gate:** `RegulatoryExecutionGate.assertOperationAllowed()` and `ConsentManagementService.assertPurposeExecutionAllowed()` check `legal_basis_status` and `regulatory_status`.
2. **Unverified Status Interception:** Any processing activity marked `ENTITY_APPLICABILITY_UNVERIFIED` is intercepted and blocked from production execution.
3. **No Unlicensed Operations:** The platform strictly prohibits live transactions, real KYC pulls, or external credit reporting until the RBI Certificate of Registration is granted to LenDenClub or an official integration agreement with a Licensed NBFC-P2P partner is active.
