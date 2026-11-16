# Business Operating Model & Regulatory Classification

**Document Reference:** `docs/product-spec/phase-2/BUSINESS_OPERATING_MODEL.md`  
**Classification:** Corporate, Regulatory & Operational Architecture  
**Status:** **DECISION PENDING** (Executive Board / Sponsor Action Required)  
**Governing Standard:** Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  

---

## 1. Operating Model Overview & Problem Statement

To operate a P2P lending platform in India, the business structure must conform to RBI statutory boundaries. Under Section 45-IA of the Reserve Bank of India Act, 1934, no entity may commence or carry on the business of a peer-to-peer lending platform without:
1. Being incorporated as a Company under the Companies Act, 2013.
2. Obtaining a Certificate of Registration (CoR) from the Reserve Bank of India as an NBFC-P2P.
3. Maintaining a minimum Net Owned Fund (NOF) of ₹2,00,00,000 (Two Crore Rupees).

However, fintech platforms may operate under different corporate alignments depending on whether they hold the regulated license themselves or provide specialized lending technology to a licensed partner.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       OPERATING MODEL ALTERNATIVES                          │
├─────────────────────┬───────────────────────────┬───────────────────────────┤
│ Model A: Own NBFC   │ Model B: Technology / LSP │ Model C: Co-Lending / DSA │
│ Platform Entity     │ Partner to Licensed P2P   │ to Regulated Banks & NBFCs│
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ - Direct RBI CoR    │ - Pure Technology Partner │ - Referral / Sourcing     │
│ - ₹2 Cr Min NOF     │ - Regulated NBFC-P2P holds│   agent (DSA / BC)        │
│ - Board Governance  │   CoR & Trustee Escrow    │ - No P2P matching         │
│ - Full Regulatory   │ - Regulated Entity governs│ - Standard retail loan    │
│   Accountability    │   underwriting & policies │   origination             │
└─────────────────────┴───────────────────────────┴───────────────────────────┘
```

---

## 2. In-Depth Evaluation of the Three Operating Models

### 2.1 Model A: Own Indian NBFC-P2P Entity (Direct Licensee)

#### Description
The corporate sponsor incorporates an Indian public or private limited company and applies directly to the Reserve Bank of India for a Certificate of Registration (CoR) as an NBFC-P2P through the RBI **PRAVAAH** portal (*Platform for Regulatory Application, VAlidation and AutHorisation*).

#### Statutory Prerequisites
1. **Corporate Structure:** Company incorporated in India under the Companies Act, 2013. Foreign Direct Investment (FDI) permitted up to 100% under the automatic route subject to sectoral conditions.
2. **Net Owned Funds (NOF):** Minimum unimpaired capital of ₹2,00,00,000 (₹2 Crore), audited and certified by statutory auditors.
3. **Fit and Proper Governance:** Directors and Promoters must pass the RBI "Fit and Proper" criteria (no criminal convictions, no regulatory disqualifications, proven financial track record).
4. **Board-Approved Policies:** Mandatory board approval for:
   - Credit Assessment and Underwriting Policy.
   - Fair Practices Code (FPC).
   - Information Technology and Cyber Security Policy (conforming to RBI IT Governance Directions 2023).
   - Grievance Redressal Policy.
   - Business Continuity and Disaster Recovery (BCP/DR) Plan.
   - Outsourcing Policy.
   - Escrow Account Management and Trustee Agreement.
5. **Regulatory Reporting:** Direct submission of COSMOS returns, monthly/fortnightly Credit Information Company (CIC) reporting, and audited financial statements under the Base Layer of Scale-Based Regulation (SBR).

#### Key Advantages
- **Complete Operational Autonomy:** Zero reliance on a third-party NBFC sponsor; control over branding, product features, and fee economics.
- **Enterprise Valuation:** Holding an RBI NBFC-P2P CoR creates significant institutional equity value.
- **Direct Trustee Relationship:** Direct agreement with the Bank-promoted Trustee company.

#### Key Constraints & Disadvantages
- **Licensing Timeline:** RBI application review via PRAVAAH typically takes 6 to 18 months, with rigorous background scrutiny and operational inspection.
- **Capital Lockup:** ₹2 Crore minimum capital must remain unencumbered.
- **Regulatory Liability:** Direct liability for non-compliance, monetary fines, or regulatory sanctions.

---

### 2.2 Model B: Technology & Lending Service Provider (LSP) to a Licensed NBFC-P2P

#### Description
The technology entity owns, develops, and licenses the Next.js frontend, P2P Orchestration Gateway, and matching algorithms to an existing, fully licensed Indian NBFC-P2P partner. The technology entity acts as a **Lending Service Provider (LSP)** under the *RBI Guidelines on Digital Lending, 2022/2025* and *RBI Outsourcing Directions, 2025*.

#### Operational Division of Responsibility
- **Regulated Entity (NBFC-P2P Partner):**
  - Holds the RBI CoR and maintains the ₹2 Crore NOF.
  - Owns the statutory Board-approved policies (credit grading, matching, fair practices).
  - Appoints and contracts with the Bank-promoted Trustee company for Escrow 1 and Escrow 2.
  - Directly reports credit data to CIBIL, Experian, CRIF, and Equifax.
  - Appoints the Principal Grievance Officer and files regulatory returns to the RBI.
- **Technology Partner (Our Platform):**
  - Develops, hosts, and maintains the technology stack within Indian data centers.
  - Delivers customer interfaces adhering to the partner's branding and mandatory KFS/APR disclosure rules.
  - Executes algorithms strictly adhering to the partner's Board-approved matching and risk parameters.
  - Receives a contractual technology licensing fee or fixed transaction fee (not contingent on repayment or credit risk).

#### Key Advantages
- **Immediate Speed-to-Market:** Zero licensing wait; launch can occur immediately upon completing technology integration and partner audit.
- **Lower Capital Requirement:** No ₹2 Crore mandatory NOF lockup required for the technology entity.
- **Insulation from Direct RBI CoR Overhead:** The Regulated Entity handles direct regulatory filings and statutory inspections.

#### Key Constraints & Disadvantages
- **LSP Compliance Burden:** Under RBI Digital Lending Directions, LSPs are subject to regulatory examination; the Regulated Entity is held legally accountable for all actions of the LSP.
- **No Own-Brand Independence:** Platform branding must prominently disclose the partner NBFC-P2P entity name on all screens, loan contracts, and KFS documents.
- **Partner Dependency:** Business is exposed to the partner's license health, board decisions, and contractual renegotiation.

---

### 2.3 Model C: Direct Sourcing Agent (DSA) / Business Correspondent to Regulated Banks & NBFCs

#### Description
The platform completely abandons peer-to-peer retail matching and operates purely as a loan aggregator, Direct Selling Agent (DSA), or referral engine routing borrower leads to traditional banks and NBFCs.

#### Evaluation
- **Analysis:** This model does not build a P2P lending platform. It eliminates retail lenders entirely. Borrowers obtain loans from institutional bank balance sheets, not peers.
- **Conclusion:** While legally straightforward, it is fundamentally incompatible with the project vision of building a P2P marketplace with lender and borrower applications. It is documented here only for completeness and is **rejected** as an operating vehicle for this P2P project.

---

## 3. The "Decision Pending" Architectural Isolation Strategy

Because the ultimate corporate structure (Model A vs. Model B) depends on corporate capitalization, investor readiness, and licensing strategy, the software architecture must remain **completely decoupled from the corporate licensing choice**.

### 3.1 Architectural Parameterization (Configurable Entity Model)
The platform is designed such that switching between Model A (Own NBFC) and Model B (LSP to Partner NBFC) requires only a configuration change, not a code rewrite:

```typescript
// Conceptual Entity Configuration Contract (src/config/regulated-entity.config.ts)
export interface RegulatedEntityConfiguration {
  operatingModel: 'DIRECT_NBFC_LICENSE' | 'LSP_TECHNOLOGY_PARTNER';
  entityLegalName: string;
  cinNumber: string;
  rbiCorNumber: string;
  rbiCorDate: string;
  registeredOfficeAddress: string;
  principalOfficerName: string;
  grievanceOfficerDetails: {
    name: string;
    designation: string;
    email: string;
    phone: string;
    address: string;
  };
  trusteeBankPartner: {
    bankName: string;
    trusteeCompanyName: string;
    escrow1LenderAccountId: string;
    escrow2BorrowerAccountId: string;
  };
  cicMembershipCodes: {
    cibilMemberId: string;
    experianMemberId: string;
    crifMemberId: string;
    equifaxMemberId: string;
  };
}
```

### 3.2 Dynamic Disclosure & Branding Engine
- If `operatingModel === 'DIRECT_NBFC_LICENSE'`: The platform presents its own corporate identity on all KFS, loan agreements, and public disclosure footers.
- If `operatingModel === 'LSP_TECHNOLOGY_PARTNER'`: The platform dynamically injects the mandatory co-branding text:
  > *"Lending technology powered by [TechCo]. All credit evaluation, loan facilitation, and escrow operations are conducted by [Partner NBFC Name], an RBI-registered NBFC-P2P (CoR No. [XXX])."*

---

## 4. Operational Responsibilities by Model

| Operational Area | Model A: Own NBFC-P2P | Model B: LSP to Licensed NBFC |
|:---|:---|:---|
| **RBI CoR & PRAVAAH Application** | Platform Entity owns and files | Partner NBFC holds existing CoR |
| **₹2 Crore Minimum NOF** | Platform Entity maintains | Partner NBFC maintains |
| **Trustee Escrow Agreement** | Platform Entity signs with Trustee | Partner NBFC signs with Trustee |
| **CIC Reporting (CIBIL/Experian)** | Platform Entity submits monthly data | Partner NBFC submits monthly data |
| **Board-Approved Underwriting Policy**| Platform Entity Board approves | Partner NBFC Board approves |
| **Customer Grievance Escalation** | Platform Grievance Redressal Officer | Partner NBFC Grievance Officer |
| **Platform Technology Hosting** | In-house India data center | In-house India data center (LSP role)|
| **Software IP Ownership** | Platform Entity | Platform Entity (licensed to partner)|

---

## 5. Next Steps & Governance Milestones

1. **Executive Decision:** Corporate sponsors must formally elect Model A or Model B.
2. **Legal Opinion:** Qualified Indian financial services legal counsel must validate the selected model's compliance with the *RBI Directions, 2025*.
3. **System Baseline:** System engineering proceeds under the decoupled, configurable architecture.
