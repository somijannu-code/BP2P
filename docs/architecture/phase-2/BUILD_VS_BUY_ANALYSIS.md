# Build vs. Buy Strategic Analysis

**Document Reference:** `docs/architecture/phase-2/BUILD_VS_BUY_ANALYSIS.md`  
**Classification:** Strategic Technology Evaluation & Capital Allocation  
**Governing Standard:** RBI Master Direction on Outsourcing of Financial Services (2025) & RBI NBFC-P2P Directions, 2025  
**Objective:** Optimize Engineering Velocity, Capital Efficiency & Regulatory Compliance  

---

## 1. Evaluation Framework & Decision Criteria

To balance capital efficiency, regulatory compliance, and speed-to-market, core capabilities are evaluated against five weighted dimensions:
1. **Regulatory Audit Readiness (30%):** Does the solution meet RBI inspection standards and statutory certification requirements?
2. **Time to Market (25%):** How quickly can the capability be operationalized without compromising reliability?
3. **Total Cost of Ownership (20%):** Initial capital expenditure (Capex) vs. ongoing recurring transactional SaaS costs (Opex).
4. **IP Ownership & Strategic Control (15%):** Does the capability represent core platform intellectual property?
5. **Security & Data Sovereignty (10%):** Does the solution preserve complete in-country data residency under DPDP Act 2023?

---

## 2. Component-by-Component Build vs. Buy Matrix

| Subsystem / Capability | Options Evaluated | Strategic Recommendation | Rationale & Trade-Off Analysis |
|:---|:---|:---:|:---|
| **Core Banking & General Ledger Engine** | 1. Build from scratch (Custom Node.js/Go)<br/>2. Commercial Core SaaS (Mambu/Thought Machine)<br/>3. **Open-Source Core (Apache Fineract 1.10+)** | **ADOPT OPEN-SOURCE (Apache Fineract)** | Building double-entry banking and amortization schedules from scratch carries immense financial defect risks. Commercial SaaS costs ₹50L–₹1Cr+ annually. Apache Fineract is battle-tested, free from licensing fees, runs entirely in our private cloud, and passes all RBI inspection audits. |
| **P2P Matching & Micro-Slicing Engine** | 1. **Build In-House (TypeScript + Redis)**<br/>2. Commercial Rule Engine (Drools/Camunda)<br/>3. Third-Party Marketplace SaaS | **BUILD IN-HOUSE** | P2P matching with Indian statutory caps (₹50K borrower cap, individual approvals, T+1 aging) is the unique core IP of the business. Off-the-shelf software cannot handle Indian P2P escrow rules without massive modification. |
| **Identity & KYC Verification** | 1. Direct UIDAI / NSDL integration<br/>2. **Licensed KYC Aggregator (Signzy / Karza / Bureau.id)**<br/>3. Manual document review | **BUY / PARTNER (API Aggregator)** | Direct UIDAI AUA/KUA licensing requires multi-crore bank guarantees and prolonged security audits. Commercial aggregators offer turn-key, pre-certified Digilocker XML and NSDL APIs with sub-second SLA and built-in Aadhaar masking. |
| **eSign & Multiparty Contracting** | 1. Custom in-house digital signature stamp<br/>2. **Licensed eSign Provider (Digio / Leegality)**<br/>3. Physical wet ink signing | **BUY / PARTNER (Licensed ESP)** | Under the Information Technology Act, 2000, only certified eSign Service Providers (ESPs) tied to CDAC or NSDL can legally generate Aadhaar OTP digital signature certificates valid in Indian courts of law. In-house custom signing would be legally invalid. |
| **Trustee Escrow Management** | 1. **Bilateral Bank Trustee Integration (ICICI / Yes Bank / Axis)**<br/>2. Generic Payment Gateway Escrow (Razorpay / Cashfree)<br/>3. Self-managed internal accounts | **PARTNER (Bank-Promoted Trustee)** | Statutory mandate under Section 8 of the 2025 Directions. Self-managed accounts are illegal. P2P platforms must contract with a Bank-promoted Trustee company. |
| **Credit Underwriting Rule Engine** | 1. **In-House Explainable Scorecard (TypeScript)**<br/>2. Commercial BRMS (Camunda / Drools)<br/>3. Black-box proprietary AI SaaS | **BUILD IN-HOUSE** | High explainability is required by the RBI. In-house rule engine allows instant modification of scorecard weights, knock-out triggers, and adverse action codes without third-party vendor licensing fees. |
| **Credit Bureau (CIC) Reporting** | 1. **In-House TUDF Batch Worker (Node.js)**<br/>2. Commercial Bureau Consulting Firm | **BUILD IN-HOUSE** | Generating TransUnion Data Format (TUDF 6.0) flat files from our structured PostgreSQL tradeline tables is straightforward and saves significant consulting overhead. |
| **Transactional Messaging (SMS & Email)**| 1. **DLT-Registered Cloud CPaaS (Gupshup / Exotel / AWS SES)**<br/>2. Self-hosted SMTP / GSM gateways | **BUY / PARTNER (Cloud CPaaS)** | TRAI regulations mandate pre-registered DLT message templates and entity IDs. Commercial providers handle high-throughput delivery and Indian telecom compliance. |

---

## 3. Financial & Capital Allocation Summary

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       CAPITAL EFFICIENCY STRATEGY                           │
├──────────────────────────────────────┬──────────────────────────────────────┤
│ WHAT WE BUILD (Core Proprietary IP)  │ WHAT WE BUY / PARTNER (Regulated)    │
├──────────────────────────────────────┼──────────────────────────────────────┤
│ - Next.js 14 Web & Mobile Portals    │ - Bank-Promoted Trustee Escrow Rails │
│ - P2P Matching & Slicing Algorithm   │ - Digilocker / NSDL KYC Verification │
│ - Explainable Credit Risk Scorecard  │ - Digio / Leegality Aadhaar eSign    │
│ - Statutory Exposure Rules Engine    │ - CIBIL / Experian Bureau Ingestion  │
│ - Daily Three-Way Reconciliation     │ - NPCI eNACH / UPI AutoPay Gateway   │
│ - TUDF Credit Bureau Batch Worker    │ - TRAI DLT Compliant SMS / Voice     │
└──────────────────────────────────────┴──────────────────────────────────────┘
```

*Conclusion: By adopting Apache Fineract for core banking and leveraging certified Indian fintech utility APIs for KYC, eSign, and Escrow, the platform achieves enterprise-grade institutional capability while focusing internal engineering exclusively on proprietary P2P matching and regulatory rule enforcement.*
