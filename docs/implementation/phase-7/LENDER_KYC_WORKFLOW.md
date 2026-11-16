# LENDER ONBOARDING & SUITABILITY WORKFLOW SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/onboarding/lender.ts` & `LenderOnboardingWizard.tsx`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Regulatory Context & Statutory Investment Limits

Under the Reserve Bank of India Master Directions for NBFC-P2P (2017 & amendments through August 2024 / 2025 codification):
1. **Aggregate Exposure Cap (§7(1))**: An individual lender cannot invest more than **₹50,00,000 (500,000,000 paise)** in aggregate across **all peer-to-peer platforms in India**.
2. **CA Net-Worth Certificate (§7(1))**: If an individual lender declares or invests more than **₹10,00,000 (100,000,000 paise)** across all P2P platforms, a certified Chartered Accountant Net-Worth Certificate confirming minimum net worth of **₹50,00,000** is mandatory.
3. **Single Borrower Slice Limit (§7(2))**: The exposure of a single lender to the same borrower across all P2P platforms cannot exceed **₹50,000 (5,000,000 paise)**.
4. **Model A Manual Consent (§12)**: Every investment requires explicit, manual affirmative consent on a slice-by-slice basis. Auto-invest sweeps, pooled reinvestments, and platform wallets are strictly prohibited.

---

## 2. Lender Onboarding Journey Architecture

```mermaid
flowchart TD
    L1[Step 1: Investor Profile & Nominee] --> L2[Step 2: Statutory Exposure Declaration]
    L2 --> L3{Total Exposure > 10 Lakhs?}
    L3 -- Yes --> CA[Mandatory CA Net-Worth Certificate Verification]
    L3 -- No --> L4[Step 3: Identity & Bank Return Account]
    CA --> L4
    L4 --> L5[Step 4: Model A Affirmative Capital-at-Risk Acknowledgment]
    L5 --> L6[Automated Screening & Activation]
```

### Stage 1: Investor Profile & Nominee Coordinates
- Legal Demographics: Name, Date of Birth, Occupation, Source of Funds (`BUSINESS_PROFITS`, `SALARY`, `INVESTMENT_RETURNS`).
- Nominee Information: Nominee Name, Relationship (`Spouse`, `Parent`, `Child`, `Sibling`), Emergency Contact Number.

### Stage 2: Statutory Exposure & CA Net-Worth Gate
The investor must declare:
- $E_{\text{platform}}$: Planned investment amount on this platform.
- $E_{\text{outside}}$: Active investment commitments across other P2P platforms.
- **Statutory Cap Enforcement**:
  $$E_{\text{total}} = E_{\text{platform}} + E_{\text{outside}} \le ₹50,00,000 \quad (500,000,000\text{ paise})$$
- **CA Certificate Enforcement**:
  $$\text{If } E_{\text{total}} > ₹10,00,000 \implies \text{CA Certificate Required } (\text{Minimum Net Worth } \ge ₹50\text{ Lakhs})$$

### Stage 3: PAN & Disbursal Bank Account
- PAN verification against issuing database via `PanVerificationAdapter`.
- Bank account verification via simulated penny-drop (`BankAccountVerificationAdapter`) to ensure funds can only return to verified investor-owned accounts (Dual Escrow Return Account Requirement).

### Stage 4: Model A Affirmative Risk Disclosure
Under Paragraph 12 of the Master Directions, the platform must obtain explicit affirmative risk acknowledgment:
> *"Peer-to-peer lending is not a deposit product. Investment involves risk of capital loss. The platform does not guarantee any return on investment nor does it provide credit guarantee or insurance. Each loan slice (max ₹50,000 per borrower) requires explicit manual affirmative consent."*

---

## 3. Implementation Code Reference (`src/lib/onboarding/lender.ts`)

```typescript
// 1. Statutory Aggregate Exposure Cap Validation
const totalExposure = input.plannedP2pExposurePaise + input.declaredOutsideP2pExposurePaise;
if (totalExposure > this.STATUTORY_MAX_LENDER_EXPOSURE_PAISE) {
  throw new Error(
    `Statutory Exposure Limit Breach: RBI NBFC-P2P Directions cap aggregate lender investment ` +
    `across all P2P platforms at ₹50,00,000 (${this.STATUTORY_MAX_LENDER_EXPOSURE_PAISE} paise). ` +
    `Declared: ${totalExposure} paise.`
  );
}

// 2. CA Net-Worth Certificate Requirement (> ₹10 Lakhs)
const caCertRequired = totalExposure > this.CA_CERTIFICATE_THRESHOLD_PAISE;
if (caCertRequired && !input.hasCaNetWorthCert) {
  throw new Error(
    `CA Net-Worth Certificate Mandatory: When aggregate P2P exposure exceeds ₹10,00,000 ` +
    `(${this.CA_CERTIFICATE_THRESHOLD_PAISE} paise), a certified Chartered Accountant net-worth certificate ` +
    `stipulating minimum ₹50,00,000 net worth is mandatory under RBI P2P Directions §7(1).`
  );
}
```

---

## 4. Verification Status

- [x] **Aggregate ₹50L cap tested**: Exposure breach of ₹60L strictly rejected in automated test Suite 9.3.
- [x] **CA Certificate requirement tested**: Exposure of ₹15L without certificate strictly rejected in automated test Suite 9.4.
- [x] **Nominee fields captured**: Stored in `lender_profiles`.
- [x] **Visual Wizard verified**: High-resolution screenshot captured in `04_lender_onboarding_profile.png` and `05_lender_onboarding_statutory_exposure.png`.
