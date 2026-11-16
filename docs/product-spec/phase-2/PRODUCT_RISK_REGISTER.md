# Enterprise Product Risk Register & Mitigation Strategy

**Document Reference:** `docs/product-spec/phase-2/PRODUCT_RISK_REGISTER.md`  
**Classification:** Enterprise Risk Management (ERM) & Operational Resiliency  
**Governing Standard:** RBI Master Direction on IT Governance (2023), Scale-Based Regulation (Base Layer), and DPDP Act 2023  
**Assessment Frequency:** Quarterly Risk Review by Audit Committee  

---

## 1. Risk Matrix & Severity Scoring Methodology

Risks are assessed using an Enterprise 5x5 Inherent and Residual Risk scoring model:
- **Likelihood:** 1 (Rare) to 5 (Almost Certain)
- **Impact:** 1 (Insignificant) to 5 (Catastrophic)
- **Composite Score:** $\text{Score} = \text{Likelihood} \times \text{Impact}$
  - Low: 1–6 | Medium: 7–12 | High: 14–19 | Critical: 20–25

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       ENTERPRISE RISK TAXONOMY                              │
├─────────────────────┬───────────────────────────┬───────────────────────────┤
│ 1. Credit & Default │ 2. Fiduciary & Financial  │ 3. Regulatory & Legal     │
│ - Borrower Default  │ - Escrow Reconcil. Break  │ - Regulatory Penalties    │
│ - Over-indebtedness │ - Floating-Point Drift    │ - Licensing Delay (PRAVAAH│
│ - Fake Identity / AA│ - Duplicate Disbursement  │ - Mandatory Audit Actions │
├─────────────────────┼───────────────────────────┼───────────────────────────┤
│ 4. Operational      │ 5. Technical & Cyber      │ 6. Marketplace & Liquidity│
│ - Staff Fraud       │ - Aadhaar Act Infraction  │ - Supply/Demand Imbalance │
│ - Recovery Misconduct│ - Ransomware / Cloud Out │ - Slow Marketplace Funding│
│ - Webhook Dropping  │ - Unauthorized API Access │ - High Investor Churn     │
└─────────────────────┴───────────────────────────┴───────────────────────────┘
```

---

## 2. Comprehensive Risk Register

| Risk ID | Category | Risk Description | Inherent Score | Mitigating Architectural & Operational Control | Residual Score | Risk Owner |
|:---:|:---|:---|:---:|:---|:---:|:---:|
| **RSK-CRD-01** | Credit Risk | High default rates in lower-tier borrowers (`Grade D`) causing investor dissatisfaction. | **20 (High)** | Strict FOIR cap ($\le 55\%$), 6-month bank statement cash-flow analysis, mandatory bureau DPD knock-outs, and fractional micro-slicing (₹500–₹1,000 tranches). | **9 (Med)** | Chief Risk Officer |
| **RSK-CRD-02** | Credit Risk | Borrower synthetic identity fraud and forged salary slips. | **16 (High)** | Tamper-evident PDF statement hashing, EPFO UAN employer verification API, and Penny-Drop bank name matching. | **6 (Low)** | Head of Underwriting |
| **RSK-FID-01** | Fiduciary Risk | Floating-point rounding errors causing fractional paise drift across lender returns. | **20 (Critical)** | **Mandatory 64-bit integer paise architecture**; zero standard float types in database or API; Largest Remainder remainder distribution. | **2 (Low)** | Principal Software Architect |
| **RSK-FID-02** | Fiduciary Risk | Duplicate loan disbursement or double-debit due to network timeouts. | **20 (Critical)** | Distributed `X-Idempotency-Key` headers on all financial routes; Redis Redlock; state verification before bank instruction release. | **4 (Low)** | Senior Backend Engineer |
| **RSK-FID-03** | Fiduciary Risk | Escrow 1 or Escrow 2 balance discrepancy between bank and internal ledger. | **25 (Critical)** | **Automated daily Three-Way Reconciliation** (Bank vs Gateway vs Fineract); variance $> ₹0.00$ triggers P0 lockdown. | **5 (Low)** | Chief Financial Officer |
| **RSK-REG-01** | Regulatory Risk| Licensing rejection or prolonged delay in RBI PRAVAAH processing (Model A). | **20 (Critical)** | Pre-approval architectural audit; decoupled architecture allowing immediate pivot to Model B (LSP to licensed NBFC). | **8 (Med)** | Chief Executive Officer |
| **RSK-REG-02** | Regulatory Risk| Violation of statutory exposure caps (₹50K borrower cap / ₹50L lender cap). | **25 (Critical)** | Hard API gateway validation interceptor + PostgreSQL database constraints (`CHECK amount <= 5000000`). | **3 (Low)** | Compliance Officer |
| **RSK-REG-03** | Regulatory Risk| Advertising or UX misinterpreted as promising guaranteed returns (FMPP legacy risk). | **20 (Critical)** | Elimination of FMPP terminology; mandatory standardized APR display; prominent non-guaranteed statutory warnings. | **6 (Low)** | Head of Marketing / Compliance |
| **RSK-SEC-01** | Cyber & Privacy| Accidental storage of 12-digit Aadhaar numbers violating Section 29 of Aadhaar Act. | **25 (Critical)** | Masking pipeline (`XXXX-XXXX-1234`); Digilocker reference tokenization; automated SAST regex scans on code & database dumps. | **3 (Low)** | Chief Information Security Officer |
| **RSK-SEC-02** | Cyber & Privacy| Data breach leaking borrower PII or bank statement records (DPDP Act liability). | **20 (Critical)** | AES-256-GCM field-level envelope encryption; KMS customer-managed keys; 100% India-only data residency; no external VPC access. | **6 (Low)** | CISO |
| **RSK-OPS-01** | Operational | Recovery agents engaging in aggressive or abusive collection conduct violating FPC. | **20 (High)** | 100% recorded calls via telephony API; automated dialing window time-lock (08:00–19:00 IST); mandatory staff certification. | **6 (Low)** | Collections Manager |
| **RSK-OPS-02** | Operational | Rogue employee altering loan status or tampering with financial journal lines. | **20 (Critical)** | **Immutable append-only ledger invariant**; zero edit/delete permissions in admin portal; maker-checker on high-risk workflows. | **4 (Low)** | Head of Internal Audit |
| **RSK-MKT-01** | Marketplace | Supply/Demand imbalance: excessive lender capital sitting idle in Escrow 1 without loans. | **15 (High)** | T+1 automated escrow aging return daemon; dynamic borrower acquisition throttling; automated notification to lenders. | **8 (Med)** | Head of Product |
| **RSK-MKT-02** | Marketplace | Slow loan funding progress causing borrower drop-off (loans taking $>15$ days to fund). | **15 (High)** | Recommendation engine alerts diversified lenders; partial funding acceptance option (if $>75\%$ funded). | **7 (Med)** | Head of Growth |

---

## 3. Incident Escalation & Response Protocols

1. **Financial Discrepancy Protocol (Level 0):** If daily escrow reconciliation exhibits a variance $> ₹0.00$, automated disbursement triggers are frozen, and an emergency triage meeting of CFO, CTO, and CISO is convened within 30 minutes.
2. **Regulatory Notice Protocol (Level 1):** Any query, notice, or observation from the Reserve Bank of India or a Credit Information Company must be acknowledged within 24 hours, with an incident report submitted to the Board within 3 business days.
3. **Data Security Breach Protocol (Level 1):** Under the DPDP Act and CERT-In directions, any verified cybersecurity incident or unauthorized PII access must be reported to the Data Protection Board and CERT-In within the mandatory statutory notification window (within 6 hours for CERT-In).
