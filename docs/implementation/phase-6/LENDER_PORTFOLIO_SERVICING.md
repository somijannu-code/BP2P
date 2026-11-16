# Lender Portfolio Servicing & Returns Dashboard

## 1. Overview

The **Lender Portfolio Servicing Dashboard** (`src/components/lender/LenderServicingDashboard.tsx`) provides individual and institutional peer lenders with real-time visibility into the performance of their co-funded loan portfolios.

Under **Model A**, lenders have explicit legal and economic claims on individual borrower repayments held in the ICICI Trustee Escrow Account.

---

## 2. Key Capabilities & Portfolio Metrics

### 2.1 Aggregated Portfolio Metrics
- **Active Outstanding Principal:** Total principal currently deployed across live, non-closed borrower loan accounts.
- **Principal Recovered:** Cumulative principal repaid by borrowers and credited back into the lender's escrow float.
- **Interest Realized:** Gross interest yield earned from borrower repayments (net of applicable TDS and transparent platform servicing fees).
- **Portfolio Delinquency Health:** Real-time asset quality breakdown across `Current`, `SMA` (1–90 days), and `NPA Proxy` (> 90 days).

### 2.2 Co-Funded Loan Performance Table
Lenders can inspect every loan in their active portfolio:
- **Account Number:** Unique servicing account identifier (`LDC-SRV-XXXX`).
- **Anonymized Borrower Code:** Privacy-compliant anonymized identifier (`BL-XXXX`) preventing PII leakage while preserving loan identification.
- **Contractual Interest Rate:** Fixed APR (e.g., 14.00% p.a.).
- **Lender's Deployed Slice:** Exact principal slice committed by the lender (strictly $\le ₹50,000$ per statutory cap).
- **Next Amortisation Due Date:** Scheduled calendar date for the next monthly EMI distribution.
- **Delinquency Status Badge:** Live DPD status and operational bucket.

### 2.3 Transparent Statutory Disclosures
In compliance with the RBI NBFC-P2P Master Directions and the Digital Lending Guidelines (2022), the dashboard prominently features the statutory disclosure:
> *"Returns shown represent actual borrower repayments received into the ICICI Trustee Escrow Account. Peer-to-peer lending is not a bank deposit and involves credit risk without platform capital guarantee or default loss guarantee (DLG 2022)."*
