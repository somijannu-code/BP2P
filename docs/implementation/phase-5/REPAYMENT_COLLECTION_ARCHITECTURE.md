# Repayment Collection & Mandate Architecture

**Clearing Network:** NPCI National Automated Clearing House (NACH) / eNACH  
**Alternative Rail:** NPCI UPI Autopay (Recurring Collections)  
**Implementation Modules:** `src/lib/repayment/types.ts`, `src/lib/repayment/schedule.ts`, `src/lib/repayment/mandate.ts`, `src/lib/repayment/sandbox-provider.ts`  

---

## 1. Statutory Clearing Standards

Under RBI Digital Lending Guidelines (2022) and NPCI Operating Guidelines:
- Repayment collections must be executed via automated recurring debits against pre-authenticated borrower mandates.
- Borrowers must authorize mandates via NetBanking, Debit Card, or UPI PIN authentication.
- Cash collections in the field are strictly prohibited in the primary workflow.
- All collected repayments must credit directly to the Collection Escrow Account (`ESC_COLL_01`) operated by the bank trustee.

---

## 2. Reducing-Balance Amortization Math

Repayments follow an exact reducing-balance formula executed with 64-bit BigInt integer paise:

$$\text{Monthly Rate } r = \frac{\text{annualInterestRateBps}}{10000 \times 12}$$

$$\text{Monthly EMI } E = \text{round}\left( P \times \frac{r(1+r)^N}{(1+r)^N - 1} \right)$$

For each installment $m = 1 \dots N$:
1. **Interest Due:**
   $$I_m = \text{round}(B_{m-1} \times r)$$
2. **Principal Due:**
   $$P_m = \begin{cases} E - I_m, & m < N \\ P - \sum_{k=1}^{N-1} P_k, & m = N \end{cases}$$
3. **Closing Balance:**
   $$B_m = B_{m-1} - P_m$$

### Mathematical Invariant:
$$\sum_{m=1}^{N} P_m \equiv P \quad (\text{Exact Zero-Paise Variance})$$
The final installment $m=N$ absorbs any rounding remainder, guaranteeing that the total principal repaid equals the sanctioned principal to the single integer paise.
