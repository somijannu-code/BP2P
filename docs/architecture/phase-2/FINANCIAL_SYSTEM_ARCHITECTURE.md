# Financial System & Ledger Architecture Specification

**Document Reference:** `docs/architecture/phase-2/FINANCIAL_SYSTEM_ARCHITECTURE.md`  
**Classification:** Financial Engineering, Accounting Ledger & Core Banking Integration  
**Governing Standard:** Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** Strict Double-Entry Bookkeeping; Zero Floating-Point Precision Drift; Fiduciary Dual-Escrow Segregation

---

## 1. Core Financial Principles

In institutional financial architecture, balances are not simple mutable values. A balance is an immutable derivative of all historical, balanced debit and credit entries.

The platform establishes five non-negotiable financial axioms:
1. **Integer Minor Currency Units (Paise):** Every monetary amount is stored and calculated as a 64-bit BigInt representing **Paise** (`₹1.00 = 100 Paise`). Fractional paise are prohibited in ledger storage.
2. **Double-Entry Equilibrium:** Every transaction consists of a journal entry with at least one debit and one credit line such that:
   $$\sum \text{Debits} \equiv \sum \text{Credits}$$
3. **Immutability of Historical Journals:** Posted journal entries can never be modified or deleted. Errors are corrected exclusively through balanced, authorized reversing journal entries.
4. **Fiduciary Dual-Escrow Segregation:** Escrow 1 (Lenders) and Escrow 2 (Borrowers) represent legally distinct trust assets operated by an independent Bank-Promoted Trustee. They must never be commingled in the general ledger.
5. **Realization-Based Revenue Recognition:** Platform facilitation fees on borrower recovery are recognized in platform operating accounts **only after funds are realized** in Escrow 2.

---

## 2. P2P Dual-Escrow Chart of Accounts (COA)

The Chart of Accounts is configured in Apache Fineract (`acc_gl_account`) and mapped to the P2P Gateway:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       P2P GENERAL LEDGER CHART OF ACCOUNTS                  │
├───────┬────────────────────────────────────────┬───────────┬────────────────┤
│ Code  │ Account Name                           │ Type      │ Entity / Pool  │
├───────┼────────────────────────────────────────┼───────────┼────────────────┤
│ 1001  │ Bank Asset: Escrow 1 (Lender Pool)     │ Asset     │ Trustee Escrow │
│ 1002  │ Bank Asset: Escrow 2 (Borrower Pool)   │ Asset     │ Trustee Escrow │
│ 1003  │ Bank Asset: Platform Operational Acct  │ Asset     │ Platform Corp  │
│ 1010  │ Loan Principal Outstanding (Receivable)│ Asset     │ Platform Sub-GL│
│ 2001  │ Lender Payable: Unallocated Escrow 1   │ Liability │ Platform Sub-GL│
│ 2002  │ Borrower Disbursement Payable          │ Liability │ Platform Sub-GL│
│ 2010  │ Lender Payable: Realized EMI Clearing  │ Liability │ Platform Sub-GL│
│ 4001  │ Platform Facilitation Fee Income       │ Revenue   │ Platform Corp  │
│ 4002  │ Late Payment Penal Charge Income       │ Revenue   │ Platform Corp  │
│ 5001  │ Bank Trustee & Escrow Service Expense  │ Expense   │ Platform Corp  │
└───────┴────────────────────────────────────────┴───────────┴────────────────┘
```

---

## 3. Transaction Posting Scenarios (Debit / Credit Mechanics)

### Scenario A: Lender Deposits ₹50,000 into Escrow 1
When a verified lender deposits funds via NetBanking into the Trustee Escrow 1 virtual account:
- **Debit:** `1001` Bank Asset: Escrow 1 (Lender Pool) — `5,000,000 paise` (₹50,000.00)
- **Credit:** `2001` Lender Payable: Unallocated Escrow 1 (`Lender_ID`) — `5,000,000 paise` (₹50,000.00)
- **Invariant:** $\sum \text{Dr} = 5,000,000 \equiv \sum \text{Cr} = 5,000,000$.

### Scenario B: Loan Allocation & Disbursement (₹50,000 Loan; ₹1,000 Upfront Fee)
When the loan achieves 100% funding and the 72-hour cooling-off window expires:
1. **Internal Allocation to Disbursement Clearing:**
   - **Debit:** `2001` Lender Payable: Unallocated Escrow 1 — `5,000,000 paise`
   - **Credit:** `2002` Borrower Disbursement Payable (`Borrower_ID`) — `5,000,000 paise`
2. **Bank Trustee Executes Disbursement:**
   - **Debit:** `2002` Borrower Disbursement Payable — `5,000,000 paise`
   - **Credit:** `1001` Bank Asset: Escrow 1 (Transfer to Borrower Account) — `4,882,000 paise` (₹48,820 net)
   - **Credit:** `1001` Bank Asset: Escrow 1 (Transfer to Platform Operating) — `118,000 paise` (₹1,180 fee + GST)
   - **Debit:** `1010` Loan Principal Outstanding (Loan Asset Created) — `5,000,000 paise`
   - **Credit:** `2002` Borrower Settlement Clearing — `5,000,000 paise`

### Scenario C: Borrower Repays Monthly EMI (₹2,500 Total: ₹1,850 Principal + ₹650 Interest)
When the borrower's eNACH mandate realizes in Trustee Escrow 2:
1. **Receipt into Escrow 2:**
   - **Debit:** `1002` Bank Asset: Escrow 2 (Borrower Pool) — `250,000 paise` (₹2,500.00)
   - **Credit:** `1010` Loan Principal Outstanding — `185,000 paise` (₹1,850.00)
   - **Credit:** `2010` Lender Payable: Realized Interest — `65,000 paise` (₹650.00)
2. **Trustee Distributes to Lenders:**
   - **Debit:** `2010` Lender Payable: Realized Returns — `250,000 paise`
   - **Credit:** `1002` Bank Asset: Escrow 2 (Transfer to Lenders' Accounts) — `247,500 paise` (₹2,475.00)
   - **Credit:** `1002` Bank Asset: Escrow 2 (Transfer to Platform Operational) — `2,500 paise` (₹25.00 fee)

---

## 4. Reducing Balance Amortization Formula & Exact Precision

The platform enforces the standard reducing balance Equated Monthly Installment formula down to the exact paisa:

$$E = P \cdot r \cdot \frac{(1 + r)^n}{(1 + r)^n - 1}$$

Where:
- $P$ = Disbursed Principal in Paise.
- $r$ = Monthly periodic rate: $r = \frac{\text{Annual Rate}}{12 \times 100}$.
- $n$ = Number of monthly installments.

### 4.1 Fractional Remainder Handling (Largest Remainder Method)
In fractional slicing across $k$ lenders, rounding divisions produce minor remainder paise. The platform distributes remainders deterministically:
```typescript
export function distributeProRata(totalPaise: bigint, shares: bigint[]): bigint[] {
  const totalShares = shares.reduce((a, b) => a + b, 0n);
  const rawAllocations = shares.map(share => (totalPaise * share) / totalShares);
  const remainders = shares.map((share, idx) => ({
    idx,
    rem: (totalPaise * share) % totalShares
  }));

  // Sort by highest remainder
  remainders.sort((a, b) => (b.rem > a.rem ? 1 : -1));

  let distributedSum = rawAllocations.reduce((a, b) => a + b, 0n);
  let discrepancy = totalPaise - distributedSum;

  let result = [...rawAllocations];
  for (let i = 0; i < Number(discrepancy); i++) {
    result[remainders[i].idx] += 1n; // Allocate 1 paisa
  }

  return result; // Guaranteed: sum(result) === totalPaise
}
```

---

## 5. Three-Way Reconciliation Protocol

Daily at 06:00 IST, an automated batch reconciliation verifies financial balance across three independent systems:

```mermaid
flowchart TD
    subgraph "Three-Way Reconciliation Triangle"
        Bank["1. Bank Trustee MT940 / API<br/>(Physical Escrow 1 & 2 Balances)"]
        Gateway["2. P2P Gateway Journals<br/>(Transaction Outbox & State Store)"]
        Fineract["3. Apache Fineract General Ledger<br/>(Double-Entry Balance Sheet)"]
    end

    Bank <-->|Compare Credits/Debits| Gateway
    Gateway <-->|Compare Account Balances| Fineract
    Fineract <-->|Compare Trial Balance| Bank

    Variance{"Variance == 0 Paise?"}
    Bank -.-> Variance
    Gateway -.-> Variance
    Fineract -.-> Variance

    Variance -->|YES| Clean["Status: RECONCILED_BALANCED<br/>Automated disbursements active"]
    Variance -->|NO| Lock["Status: VARIANCE_BREACH<br/>P0 Emergency Alert to CFO & CTO<br/>Automated disbursements FROZEN"]
```
