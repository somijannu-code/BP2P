# Consent Purpose & Legal Processing Basis Matrix

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Statutory Frameworks:**
- Prevention of Money Laundering Act, 2002 (PMLA) Section 12 & PML Rules 2005 Rule 3
- Reserve Bank of India Master Direction – Know Your Customer (KYC) Direction, 2016 (updated 2025)
- Credit Information Companies (Regulation) Act, 2005 (CICRA) Section 20
- Indian Contract Act, 1872
- Digital Personal Data Protection Act, 2023 Sections 4(1)(b), 6(4)–(6), 7(c)
**Audit Milestone:** Phase 7.2.2  

---

## 1. Doctrinal Foundations: The Three Legal Processing Bases

Under modern data protection jurisprudence and specifically the DPDP Act 2023, data processing must be grounded in an authentic legal basis. Treating statutory obligations as "irrevocable consent" is fundamentally defective:
1. **Consent cannot be genuinely "freely given"** if the customer is prohibited by central banking law from opting out.
2. If processing is commanded by Parliament (e.g. anti-money laundering customer identification), the Data Fiduciary processes the data pursuant to **legal obligation**, not the Data Principal's revocable assent.
3. If processing is necessary to execute the loan agreement, the legal basis is **contractual necessity**.

```mermaid
flowchart TD
    A["Customer Data Processing on LenDenClub"] --> B{"Legal Processing Basis"}
    
    B -->|Statutory Command| C["PROCESSING_REQUIRED_BY_LAW"]
    B -->|Bilateral Service Contract| D["CONTRACTUAL_NECESSITY"]
    B -->|Freely Given Assent| E["CONSENT_BASED"]
    
    C --> C1["KYC, PAN, Bank, Bureau, Model A Declaration<br/>• Non-withdrawable via DSAR<br/>• 5-Year PMLA Clock Begins at Account Closure"]
    D --> D1["Terms of Service, Privacy Policy, Servicing Channels<br/>• Requires Platform Relationship Termination<br/>• Governed by Indian Contract Act 1872"]
    E --> E1["Marketing & Promotional Opt-in<br/>• Self-Service Withdrawal Anytime<br/>• Outbox Propagation & Suppression"]
```

---

## 2. Complete 11-Purpose Classification Matrix

Database table `consent_purposes` was enhanced with two columns:
- `processing_legal_basis`: `VARCHAR(50) CHECK (processing_legal_basis IN ('CONSENT_BASED', 'PROCESSING_REQUIRED_BY_LAW', 'CONTRACTUAL_NECESSITY'))`
- `withdrawal_behavior`: `VARCHAR(50) CHECK (withdrawal_behavior IN ('ALLOW_SELF_SERVICE', 'PROCESSING_REQUIRED_BY_LAW', 'CONTRACTUAL_TERMINATION_REQUIRED'))`

| Purpose Code | Applicable Party | Legal Basis (`processing_legal_basis`) | Withdrawal Behavior (`withdrawal_behavior`) | Mandatory? (`is_mandatory`) | Governing Statute & Precise Citation | Downstream Operational Effect of Withdrawal Request |
|---|---|---|---|---|---|---|
| `KYC_PROCESSING` | `ALL` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | PMLA 2002 §12(1)(c) & (e); RBI KYC Directions 2025 §16 | **Blocked with statutory error:** Processing mandated by law. Closing all accounts and terminating business relationship required to start retention countdown. |
| `PAN_VERIFICATION` | `ALL` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | Income Tax Act 1961 §139A; PMLA Rule 9(4); RBI KYC §16 | **Blocked with statutory error:** Statutory identity verification. Cannot be withdrawn. |
| `BANK_VERIFICATION` | `ALL` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | RBI NBFC-P2P Directions 2025 (Escrow routing to verified bank account) | **Blocked with statutory error:** Fund routing mandate. |
| `BUREAU_INQUIRY` | `BORROWER` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | CICRA 2005 §20; RBI Credit Underwriting Mandate | **Blocked with statutory error:** Statutory creditworthiness assessment command. |
| `CREDIT_REPORTING` | `BORROWER` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | CICRA 2005 §15; RBI NBFC-P2P Master Directions | **Blocked with statutory error:** Mandatory loan performance reporting to CICs. |
| `MARKETPLACE_ANONYMOUS_LISTING` | `BORROWER` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | RBI NBFC-P2P Directions 2025 §6(1)(iv) (Anonymous profile disclosure) | **Blocked with statutory error:** Core regulatory listing requirement under Model A. |
| `LENDER_MODEL_A_DECLARATION` | `LENDER` | **`PROCESSING_REQUIRED_BY_LAW`** | **`PROCESSING_REQUIRED_BY_LAW`** | `TRUE` | RBI NBFC-P2P Directions 2025 (Explicit individual lender consent per loan) | **Blocked with statutory error:** Regulatory operating model requirement. |
| `TERMS_OF_SERVICE` | `ALL` | **`CONTRACTUAL_NECESSITY`** | **`CONTRACTUAL_TERMINATION_REQUIRED`** | `TRUE` | Indian Contract Act, 1872 | **Blocked with contractual error:** Account closure and agreement termination required to cease contractual processing. |
| `PRIVACY_POLICY` | `ALL` | **`CONTRACTUAL_NECESSITY`** | **`CONTRACTUAL_TERMINATION_REQUIRED`** | `TRUE` | Indian Contract Act, 1872 & IT Act SPDI Rules 2011 | **Blocked with contractual error:** Platform relationship termination required. |
| `COMMUNICATION_CHANNELS` | `ALL` | **`CONTRACTUAL_NECESSITY`** | **`CONTRACTUAL_TERMINATION_REQUIRED`** | `TRUE` | Indian Contract Act, 1872 & RBI Fair Practices (Billing/recovery notices) | **Blocked with contractual error:** Essential servicing communications cannot be disabled on active account. |
| `MARKETING_OPT_IN` | `ALL` | **`CONSENT_BASED`** | **`ALLOW_SELF_SERVICE`** | `FALSE` | DPDP Act 2023 §6(4) / IT Act SPDI Rules 2011 | **Allowed immediately:** Self-service withdrawal supported. Outbox event published, `isConsentActive` returns `false`, suppression applied. |

---

## 3. Rejection & Assertion Mechanics in Code

In `src/lib/consent/manager.ts`, `withdrawConsent` enforces this classification hierarchy before inspecting record states:

```typescript
if (purpose.processing_legal_basis === 'PROCESSING_REQUIRED_BY_LAW' || purpose.withdrawal_behavior === 'PROCESSING_REQUIRED_BY_LAW') {
  throw new Error(
    `Processing Required by Law: Purpose '${purposeCode}' is mandated by applicable statutory and regulatory obligations (PMLA 2002 Section 12, PML Rules 2005 Rule 3, and RBI KYC Master Directions Section 16/58). Personal data processing cannot be unilaterally withdrawn under customer consent because consent is not the legal ground for this processing (DPDP Act Section 4(1)(b) / Section 7(c)). Ceasing the customer relationship and closing all accounts is required to initiate statutory retention countdown.`
  );
}

if (purpose.withdrawal_behavior === 'CONTRACTUAL_TERMINATION_REQUIRED' || purpose.processing_legal_basis === 'CONTRACTUAL_NECESSITY') {
  throw new Error(
    `Contractual Necessity: Purpose '${purposeCode}' is required for the performance of the platform service agreement under the Indian Contract Act, 1872. Account closure and relationship termination is required to terminate contractual processing.`
  );
}
```

This ensures that the platform never emits an inaccurate message claiming "irrevocable consent" for statutory processes.
