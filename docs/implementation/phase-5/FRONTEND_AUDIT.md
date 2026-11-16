# Frontend Truthfulness & Compliance Audit Report

**Audited Modules:** `src/components/Navbar.tsx`, `src/components/lender/LenderDashboard.tsx`, `src/components/borrower/BorrowerDashboard.tsx`, `src/app/page.tsx`  
**Governing Standard:** RBI Fair Practices Code & Advertising Truthfulness Guidelines  

---

## 1. Audit Findings & Remediations

Prior to Phase 5, the frontend contained multiple simulated badges, marketing promises, and pooled-investment controls that did not reflect actual development state or Model A regulatory constraints. All of these have been comprehensively audited and remediated:

| Screen / Component | Original Non-Compliant Claim | Root Defect | Remediated Status / Label |
| :--- | :--- | :--- | :--- |
| `Navbar.tsx` | "RBI NBFC-P2P" green badge | Suggests formal regulatory registration in a dev environment. | `Sandbox Demo • Pre-Disbursement Lock` |
| `Navbar.tsx` | "FMPP Plan • 15.2% IRR" nav button | Violates Model A explicit selection rule; promotes auto-investment. | **Completely Removed** from active navigation. |
| `LenderDashboard.tsx` | "Escrow Trustee Verified" | Implies live bank API certification of simulated balance. | `Sandbox Escrow Simulator` |
| `LenderDashboard.tsx` | "Fineract GL Synced" | Implies live active socket synchronization. | `Pre-Disbursement Lock` |
| `LenderDashboard.tsx` | "Net Realized IRR: 15.2%" | Forward-looking promotional return promise prohibited by RBI. | `Weighted Portfolio APR` (Model A Non-Pooled Return) |
| `LenderDashboard.tsx` | "Monthly auto-compounding active" | Factually false in uncollateralized P2P lending without auto-reinvest. | `Realized upon verified borrower EMI receipt` |
| `LenderDashboard.tsx` | "Fractional Marginal Peer Pool (FMPP) Card" | Promotes pooled investment and algorithmic slicing. | **Completely Removed**; replaced with Manual Marketplace discovery. |
| `LenderDashboard.tsx` | "Live Cash-Flow Engine: Simulate Monthly Payout" | Overstated marketing terminology. | `Sandbox Mode • Daily Collections & Escrow Settler` |
| `BorrowerDashboard.tsx` | "Access instant peer-to-peer personal funding..." | Implies automated instant sanction without underwriting. | `Transparent loan origination subject to automated underwriting & review` |
| `BorrowerDashboard.tsx` | "CIBIL TransUnion Score" | Suggests live bureau pull. | `Simulated Bureau Score (Sandbox Profile)` |
| `BorrowerDashboard.tsx` | "Penny-Drop Verified" | Simulated bank account check. | `NPCI eNACH Simulator` |

---

## 2. Model A Enforcement

Under Model A (Manual Marketplace Listing & Explicit Selection):
1. **Zero Auto-Investment:** Lenders must manually navigate listings and affirmatively check the consent checkbox for every slice allocated.
2. **Zero Platform Wallets:** Lenders and borrowers transfer funds directly to and from trustee-managed escrow accounts.
3. **No Target Returns:** Projected return claims are replaced with factual weighted average APRs of underwritten loans.
