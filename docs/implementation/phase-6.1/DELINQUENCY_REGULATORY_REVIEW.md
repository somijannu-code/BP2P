# DELINQUENCY & REGULATORY CLASSIFICATION REVIEW

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/servicing/delinquency.ts` & Delinquency Engine  
**Status:** **CORRECTED & VERIFIED**  

---

## 1. Executive Summary & Defect Remediation (P0-FIN-01)

### Defect Identified in Baseline (Phase 6)
During the independent baseline inspection, the audit team discovered that `src/lib/servicing/allocation.ts` was unconditionally zeroing DPD and resetting the operational bucket to `CURRENT` upon *any* allocation:
```typescript
// DEFECT IN PHASE 6:
await client.query(`UPDATE loan_servicing_accounts SET current_dpd = 0, dpd_bucket = 'CURRENT' ...`);
```
**Impact:** If a borrower with an overdue installment of ₹10,000 overdue by 45 days made a token partial payment of ₹500, the account was prematurely and incorrectly classified as cured (`CURRENT`, 0 DPD), hiding real delinquency from operations and lenders.

### Remediation Applied in Phase 6.1
1. **Dynamic Delinquency Recalculation:** Removed hardcoded DPD zeroing from `allocation.ts`. After allocating installment legs, `DelinquencyService.calculateLoanDelinquency(loanId, new Date(), client)` is invoked.
2. **Oldest Unpaid Due Date Rule:** DPD is strictly derived from the oldest unpaid or partially paid installment due on or before the evaluation date.
3. **Curing Invariant:** An account transitions back to `ACTIVE` (0 DPD, `CURRENT`) **only when all overdue installments are fully cleared**.
4. **Verified Test Coverage:** Demonstrated in `tests/phase6-1-remediation.test.ts` (assertion passed: partial payment of ₹500 leaves DPD at 45 days and bucket at `SMA_1`).

---

## 2. Distinction: Operational Aging vs Statutory Regulatory Classifications

### Critical Regulatory Finding
Under the **Reserve Bank of India Master Directions – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2017** (and updates through 2024):
- An NBFC-P2P operates exclusively as an **intermediary marketplace**.
- NBFC-P2P platforms **do not hold loans on their own balance sheet** and are strictly prohibited from providing credit enhancement, capital guarantees, or default loss guarantees.
- Consequently, traditional bank prudential provisioning norms (IRAC norms for asset classification of standard, sub-standard, doubtful, and loss assets) **do not apply to P2P platforms in the same legal manner as credit-bearing NBFCs**.

### Classification Taxonomy Adopted

| Operational Bucket | DPD Range | Internal Category | Regulatory & Public Label | Operational Action |
| :--- | :--- | :--- | :--- | :--- |
| `CURRENT` | 0 DPD | Standard Performing | Standard Performing Asset | Normal servicing; scheduled NACH presentations |
| `SMA_0` | 1–30 DPD | Early Warning | Operational Watch (SMA-0) | Automated in-app notification & soft reminder |
| `SMA_1` | 31–60 DPD | Delinquent | Special Mention Category (SMA-1) | Case assigned to collections officer; PTP tracking |
| `SMA_2` | 61–90 DPD | Severe Delinquency | Critical Watch (SMA-2) | Escalated collections; demand notice issuance |
| `NPA_PROXY` | >90 DPD | High-Risk Watch | **Internal High-Risk Watch Flag**<br>*(Not Statutory RBI NPA)* | Secondary recovery protocols; legal notice review |

> [!IMPORTANT]
> The platform strictly prohibits advertising `NPA_PROXY` as an "Official RBI NPA Classification". All dashboard cards, reports, and audit certificates display the explicit disclaimer: *"Internal operational monitoring flag; loans are bilateral peer contracts without balance sheet risk."*

---

## 3. Indian Standard Time (IST) Calendar DPD Mechanics

To avoid date drift, time zone conversions, and hour offsets, all DPD calculations use `calculateCalendarDpdIst`:
1. Both the installment `due_date` and reference `asOfDate` are converted to integer date tuples `[YYYY, MM, DD]` under Indian Standard Time (UTC+05:30).
2. The day difference is calculated using pure UTC calendar midnight timestamps:
   $$\text{DPD} = \max\left(0, \left\lfloor \frac{\text{Date.UTC}(ry, rm-1, rd) - \text{Date.UTC}(dy, dm-1, dd)}{86,400,000} \right\rfloor\right)$$
3. **Leap Year & Month-End Verification:** Verified across leap-year February 29 (e.g. 2024-02-28 to 2024-03-01 evaluates to exactly 2 days past due).
