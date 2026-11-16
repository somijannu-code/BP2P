# CREDIT INFORMATION & BUREAU INTEGRATION ARCHITECTURE

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/kyc/adapters/` & `src/lib/safety/regulatory-gate.ts`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Authorities & Regulatory Mandates

Access, processing, and disclosure of customer credit data are strictly governed by:
- **Credit Information Companies (Regulation) Act, 2005 (CICRA)**:
  - **Section 15**: Regulated Entities must be members of all four authorized Credit Information Companies (CICs): TransUnion CIBIL, Equifax, Experian, and CRIF High Mark.
  - **Section 20 & 21**: Credit information may only be collected with explicit, documented consent from the data subject for specified credit evaluation purposes.
  - **Section 22**: Obligation of accuracy, confidentiality, and data protection regarding credit records.
- **RBI NBFC-P2P Directions 2025 §6(1)(vi)**: Mandatory submission of credit information (originations, repayments, and defaults) to all four credit bureaus on a monthly (or more frequent) basis.
- **Digital Lending Guidelines 2022 §7**: Full disclosure to borrowers of credit bureau reporting practices and delinquency reporting.

---

## 2. Consent-Gated Bureau Pull Architecture

A credit bureau pull is **strictly blocked** unless affirmative consent (`BUREAU_INQUIRY`) is granted and cryptographically hashed:

```mermaid
flowchart TD
    A[Borrower Applies for Loan] --> B{Affirmative Consent Granted?}
    B -- No --> C[Block Inquiry | Return 403 CONSENT_REQUIRED]
    B -- Yes --> D{Regulatory Gate: Live vs Sandbox?}
    D -- Sandbox --> E[Bureau Mock Adapter]
    E --> F[Generate Deterministic CIR Report]
    D -- Live --> G[Live CIC Gateway: CIBIL / Experian API]
    G --> H[Parse CIR XML / JSON Response]
    F --> I[Store Encrypted CIR in Document Vault]
    H --> I
    I --> J[Extract Score, DPD History, Tradelines & Inquiries]
    J --> K[Feed to Underwriting Engine & Customer Profile]
```

---

## 3. Credit Information Report (CIR) Data Contract

The bureau adapter normalizes heterogeneous responses from the 4 CICs into a unified credit profile structure:

```typescript
export interface NormalizedCreditReport {
  inquiryId: string;
  bureauName: "CIBIL" | "EXPERIAN" | "EQUIFAX" | "CRIF_HIGHMARK";
  score: number; // 300 to 900
  scoreBand: "POOR" | "FAIR" | "GOOD" | "EXCELLENT";
  inquiryDate: string;
  summary: {
    totalAccounts: number;
    activeAccounts: number;
    closedAccounts: number;
    overdueAccounts: number;
    totalSanctionedAmountPaise: number;
    currentOutstandingBalancePaise: number;
    overdueBalancePaise: number;
  };
  tradelines: Array<{
    accountType: "CREDIT_CARD" | "PERSONAL_LOAN" | "AUTO_LOAN" | "HOME_LOAN" | "P2P_LOAN";
    institutionType: "BANK" | "NBFC" | "NBFC_P2P";
    sanctionedDate: string;
    sanctionedAmountPaise: number;
    currentBalancePaise: number;
    repaymentTenureMonths: number;
    maxDpdLast24Months: number;
    isDefaulted: boolean;
    isSettledOrWrittenOff: boolean;
  }>;
  recentInquiriesLast90Days: number;
}
```

---

## 4. Multi-Platform P2P Exposure Aggregation

Under RBI NBFC-P2P Directions §6(1)(ii), the **aggregate borrowings of a borrower across all P2P platforms must never exceed ₹10,00,000 (100,000,000 paise)**.

### Cross-Platform Exposure Verification Protocol
1. The bureau adapter inspects all open tradelines categorized under institution type `NBFC_P2P`.
2. Outstanding balances across all identified P2P lenders are summed:
   $$\text{Total Existing P2P Exposure} = \sum_{\text{tradelines} \in \text{NBFC\_P2P}} \text{CurrentBalance}$$
3. Maximum Permitted Loan on LenDenClub:
   $$\text{Max Permitted Loan} = \max\Big(0, \; ₹10,00,000 - \text{Total Existing P2P Exposure}\Big)$$
4. If a borrower requests an amount that would breach the ₹10L total ceiling, the origination engine immediately restricts the loan request.

---

## 5. Security, Masking & Confidentiality Standards

- **Strict Access Control**: Raw Credit Information Reports are categorized as **Highly Confidential**.
- **Document Vault Storage**: CIR payloads are encrypted with AES-256-GCM before storage in the document vault.
- **Model A Marketplace Masking**: In the public marketplace listing visible to lenders, the CIR is stripped of all personal identifiers:
  - Account numbers masked.
  - Institution names anonymized.
  - Only aggregate metrics (Credit Score, Debt-to-Income ratio, DPD summary) are presented to prospective lenders.
