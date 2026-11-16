# FINANCIAL REPAYMENT WATERFALL VERIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/servicing/allocation.ts` & Database Subledger  
**Status:** **VERIFIED & CORRECTED**  

---

## 1. Executive Summary & Legal Contract Alignment

The Phase 6 implementation established a 4-leg deterministic repayment allocation waterfall:
$$\text{Payment} \implies \text{Leg 1: Charges} \longrightarrow \text{Leg 2: Interest} \longrightarrow \text{Leg 3: Principal} \longrightarrow \text{Leg 4: Unallocated Remainder}$$

### Contractual & Pricing Alignment Review
The independent audit team evaluated this waterfall against:
1. **Phase 2 Pricing Specifications & Standard KFS:** The borrower agreement stipulates that late payment charges and statutory recovery costs take precedence over interest, and interest must be discharged prior to principal reduction. This mirrors standard Indian commercial debt priority rules (Rule of Appropriation under Sections 59–61 of the Indian Contract Act, 1872).
2. **Key Fact Statement (KFS) Disclosures:** The KFS provides that any penal interest or late charges levied must not be capitalized into principal. The 4-leg engine isolates charges into an independent leg without compounding or capitalizing overdue charges into principal debt.
3. **P2P Master Directions 2017/2019/2024:** Under Model A, the platform holds zero principal risk. Principal and interest collections belong strictly to the individual lenders in the syndicate, while fee/charges belong to the platform or trustee escrow.

---

## 2. Mathematical Proofs in 64-bit Integer Paise

All financial calculations are strictly executed in 64-bit BigInt integer paise ($1 \text{ Rupee} = 100 \text{ Paise}$).

### Fundamental Invariant
$$\text{Verified Payment Amount} = \text{Allocated Charges} + \text{Allocated Interest} + \text{Allocated Principal} + \text{Unallocated Remainder}$$

### Case 1: Exact Installment Payment
- **Principal Due:** 394,244 paise (₹3,942.44)
- **Interest Due:** 50,000 paise (₹500.00)
- **Charges Due:** 0 paise
- **Payment Submitted:** 444,244 paise (₹4,442.44)
- **Allocation Output:**
  - Charges: 0 paise
  - Interest: 50,000 paise
  - Principal: 394,244 paise
  - Remainder: 0 paise
- **Result:** Exact match. Installment status $\to$ `PAID`. Outstanding principal reduced by exactly 394,244 paise.

### Case 2: Underpayment (Partial Interest Only)
- **Principal Due:** 394,244 paise
- **Interest Due:** 50,000 paise
- **Charges Due:** 10,000 paise
- **Payment Submitted:** 25,000 paise
- **Allocation Output:**
  - Charges: 10,000 paise (clears all charges)
  - Interest: 15,000 paise (residual interest due remains 35,000 paise)
  - Principal: 0 paise (no payment reached principal leg)
  - Remainder: 0 paise
- **Result:** Invariant verified ($10,000 + 15,000 + 0 + 0 = 25,000$). Installment status $\to$ `PARTIALLY_PAID`.

### Case 3: Overpayment (Advance / Remainder Leg)
- **Remaining Dues:** Interest 35,000 paise, Principal 394,244 paise (Total due: 429,244 paise)
- **Payment Submitted:** 500,000 paise
- **Allocation Output:**
  - Charges: 0 paise
  - Interest: 35,000 paise
  - Principal: 394,244 paise
  - Remainder: 70,756 paise (unallocated float credited to borrower advance escrow)
- **Result:** Invariant verified ($0 + 35,000 + 394,244 + 70,756 = 500,000$). Installment status $\to$ `PAID`.

---

## 3. Co-Lender Syndicate Pro-Rata Distribution with Remainder Absorption

Under Model A, each loan is co-funded by a syndicate of individual lenders (capped at ₹50,000 per lender). When borrower EMI is realized, principal and interest shares are distributed pro-rata according to each lender's funded slice.

### Algorithm
For syndicate of $N$ lenders where lender $i$ funded $S_i$ out of total sanctioned principal $P_{\text{total}}$:
1. For lenders $i = 1$ to $N - 1$:
   $$P_{\text{share}, i} = \left\lfloor P_{\text{allocated}} \times \frac{S_i}{P_{\text{total}}} \right\rceil, \quad I_{\text{share}, i} = \left\lfloor I_{\text{allocated}} \times \frac{S_i}{P_{\text{total}}} \right\rceil$$
2. For the final lender $N$ (Remainder Absorption Leg):
   $$P_{\text{share}, N} = P_{\text{allocated}} - \sum_{j=1}^{N-1} P_{\text{share}, j}, \quad I_{\text{share}, N} = I_{\text{allocated}} - \sum_{j=1}^{N-1} I_{\text{share}, j}$$

### Verified Mathematical Audit Case
- **Sanctioned Total:** ₹50,000 (5,000,000 paise)
- **Lender A (50%):** Slice 2,500,000 paise
- **Lender B (30%):** Slice 1,500,000 paise
- **Lender C (20%):** Slice 1,000,000 paise
- **Distributed Amount:** Principal 394,244 paise + Interest 35,000 paise = 429,244 paise
- **Actual Distribution Output:**
  - Lender A: 214,622 paise
  - Lender B: 128,773 paise
  - Lender C: 85,849 paise (absorbed remainder)
- **Sum Across Lenders:** $214,622 + 128,773 + 85,849 = 429,244\text{ paise}$. Residual drift = **0 paise**.

---

## 4. Immutable Event Reversal Mechanics

Under financial audit standards, historical allocation records must **never be deleted or mutated**.
When an allocation reversal is executed (e.g. Due to bank debit return or duplicate webhook):
1. The original allocation record in `repayment_allocation_events` is immutably flagged `is_reversed = TRUE`.
2. A compensating credit event is logged in `loan_servicing_events` with type `ALLOCATION_REVERSED`.
3. The servicing account balance and repayment schedule installments are restored to their pre-allocation status.
4. Delinquency is dynamically re-evaluated from the oldest unpaid due date.
