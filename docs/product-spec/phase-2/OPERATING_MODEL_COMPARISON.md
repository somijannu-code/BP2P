# Operating Model Detailed Comparison Matrix

**Document Reference:** `docs/product-spec/phase-2/OPERATING_MODEL_COMPARISON.md`  
**Classification:** Comparative Corporate, Regulatory & Financial Analysis  
**Governing Standard:** Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025  
**Reference ID:** `DOR.FIN.REC.No.289/03.10.124/2025-26` / `RBI/DOR/2025-26/370`  

---

## 1. Executive Comparison Matrix

The table below contrasts the three potential operating models across 18 operational, statutory, and architectural dimensions:

| # | Dimension | Model A: Own NBFC-P2P Licensee | Model B: LSP / Technology Partner to Licensed NBFC-P2P | Model C: DSA / Sourcing Agent to Banks/NBFCs |
|:---:|:---|:---|:---|:---|
| **1** | **Regulatory Classification** | Regulated Entity (RE) – Base Layer NBFC under Scale-Based Regulation (SBR) | Lending Service Provider (LSP) / Technology Service Provider (TSP) | Sourcing / Direct Selling Agent (DSA) |
| **2** | **Certificate of Registration (CoR)** | Mandatory direct CoR from RBI under Section 45-IA of RBI Act, 1934 | Does not hold CoR; operates under partner NBFC-P2P's CoR | None (Operates under standard commercial contracts) |
| **3** | **Application Route** | RBI **PRAVAAH** portal application, background vetting, RBI site audit | Bilateral B2B commercial agreement + Regulated Entity board approval | Standard institutional agency contracts |
| **4** | **Minimum Net Owned Funds (NOF)** | ₹2,00,00,000 (₹2 Crore) statutory unimpaired capital locked at all times | No statutory NOF; capital dictated by operational and tech requirements | Standard commercial working capital |
| **5** | **Board Responsibilities** | Statutory Board must approve Underwriting, Fair Practices, IT, BCP, and Escrow policies | Board approves company operations and SLA commitments to the licensed partner | Standard corporate governance |
| **6** | **Outsourcing Framework** | Fully subject to *RBI Outsourcing Directions, 2025*; core functions cannot be outsourced | Subject to third-party vendor audits conducted by partner NBFC | Not directly subject to RBI outsourcing rules |
| **7** | **Participant Onboarding** | Direct legal counterparty on onboarding agreements and terms of service | Onboarding conducted on behalf of and in the legal name of partner NBFC | Pure lead generation / referral |
| **8** | **Customer Disclosures** | Direct disclosure of own legal entity, CoR number, and grievance redressal officer | Dual co-branding: prominent disclosure of partner NBFC as the Regulated Entity | Bank/NBFC branding displayed on application redirect |
| **9** | **Trustee Escrow Operation** | Platform entity signs bipartite/tripartite agreement with Bank Trustee | Partner NBFC holds the Trustee agreement; platform provides webhook integration | None (No escrow; borrower funds direct from bank) |
| **10** | **Credit Bureau Reporting** | Mandatory direct membership and monthly TUDF submission to all 4 CICs | Partner NBFC submits CIC files; platform generates compliant batch extracts | Handled entirely by lending bank/NBFC |
| **11** | **Grievance Redressal** | Mandatory internal Grievance Redressal Officer (GRO) + RBI CMS Escalation | First-tier technical support; regulatory grievances escalated to partner GRO | Escalate to bank/NBFC grievance desk |
| **12** | **Record Keeping & Retention** | Minimum 5-year retention of all loan packs, eSign trails, and ledger journals | Contractual retention to satisfy partner NBFC and RBI inspection requirements | Minimal lead retention |
| **13** | **Statutory Audits & Inspection** | Subject to annual RBI inspection, statutory audit, and concurrent escrow audits | Subject to annual compliance audit by partner NBFC's internal auditors | Routine corporate audit |
| **14** | **Regulatory Reporting** | Direct COSMOS reporting, SBR returns, and statutory reporting to RBI | Indirect reporting via data extracts provided to partner NBFC | None |
| **15** | **Business Continuity (BCP/DR)**| Mandatory Annual DR drill, RTO < 4 hours, RPO < 15 minutes under RBI IT Directions | Contractual SLA for platform uptime (99.9%) and backup data replication | Standard cloud redundancy |
| **16** | **Time to Market** | **6 to 18 months** (RBI application review, vetting, inspection, licensing) | **1 to 3 months** (Integration, partner audit, launch) | **2 to 4 weeks** (API partnership) |
| **17** | **Enterprise Value** | **Maximum** (Full equity ownership of an RBI-regulated financial institution) | **High** (Valued as high-margin, scalable fintech enterprise software) | **Low** (Valued as low-margin marketing/lead-gen affiliate) |
| **18** | **Feasibility for P2P Goal** | **100% Feasible** (Full control over P2P marketplace and lender ecosystem) | **100% Feasible** (Enables complete P2P UX while leveraging partner license) | **Infeasible** (Does not support retail peer lending) |

---

## 2. In-Depth Operational Analysis of Model A vs. Model B

### 2.1 The PRAVAAH Licensing Process (Model A)
To obtain an NBFC-P2P CoR under Model A:
1. **Corporate Formation:** Incorporate an Indian company with "P2P" or "Peer to Peer" in object clauses.
2. **Capital Infusion:** Infuse ₹2,00,00,000 equity capital; obtain Statutory Auditor Certificate of NOF.
3. **Application via PRAVAAH:** Submit Form Annex-I with detailed business plan, credit model, IT architecture, and promoter KYC.
4. **Vetting & Security Clearance:** RBI conducts CIBIL checks, background scrutiny with law enforcement, and director "Fit and Proper" evaluation.
5. **In-Principle Approval:** RBI issues a 12-month In-Principle Approval conditioned upon setting up the tech platform, trustee escrow agreement, and auditor sign-off.
6. **Final CoR Issuance:** Upon successful verification of technology readiness, final CoR is granted.

### 2.2 The Lending Service Provider (LSP) Operating Reality (Model B)
Operating as an LSP under Model B requires:
1. **Regulated Entity (RE) Partnership Agreement:** Comprehensive service-level agreement defining data access, IP ownership, and operational duties.
2. **Digital Lending Guideline Compliance:**
   - Platform cannot collect fees directly from borrower bank accounts unless transparently part of the KFS.
   - All funds must flow directly between borrower/lender accounts and the partner's Trustee Escrow accounts.
   - Platform must provide partner NBFC full audit access to source code, logs, and infrastructure.
3. **Co-Branding Mandate:** Platform web and mobile apps must clearly state:
   > *"Lending facilities are provided by [Partner NBFC], an RBI-regulated NBFC-P2P. [Platform Co] acts as a Lending Service Provider operating the digital interface."*

---

## 3. Financial Model & Unit Economics Comparison

| Financial Dimension | Model A (Own NBFC-P2P) | Model B (LSP to Partner NBFC) |
|:---|:---|:---|
| **Capital Expenditure** | ₹2 Cr NOF + Licensing Legal Fees (~₹20-30L) + Infrastructure | Infrastructure & Integration (~₹10-15L) |
| **Revenue Model** | - Platform Facilitation Fee (1% to 3% of disbursed loan volume)<br/>- Lender Platform Fee (0.5% to 1.5% of assets under management)<br/>- Processing / Documentation Fees | - B2B Technology License Fee<br/>- Revenue share with partner NBFC (e.g., 60-80% of facilitation fee)<br/>- Monthly platform SaaS fee |
| **Ongoing Compliance Cost** | Statutory audits, concurrent escrow audits, full-time Compliance Officer & GRO | Annual ISO/SOC2 audits, partner vendor compliance reviews |
| **Balance Sheet Risk** | Zero (Forbidden by RBI) | Zero (Forbidden by RBI) |

---

## 4. Architectural Summary

Regardless of which model executive management selects:
1. **The application code, domain entities, database schemas, and micro-slicing matching algorithms remain 100% identical.**
2. The core banking integration (Apache Fineract) serves the same purpose: double-entry bookkeeping and amortization scheduling.
3. The only variation lies in **Entity Identification Keys**, **Co-Branding Disclosures**, and **Trustee Escrow API Endpoints**.

*Conclusion: The platform specification proceeds under a decoupled architecture, isolating the regulated entity identity into centralized configuration profiles.*
