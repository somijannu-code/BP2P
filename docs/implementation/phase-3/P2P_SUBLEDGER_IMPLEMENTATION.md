# Dedicated P2P Participant Subledger Implementation
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  

---

## 1. Architectural Need for a Dedicated Subledger

In a traditional banking core (such as Apache Fineract), a loan is typically a bilateral contract between the financial institution and a single borrower. In an Indian P2P Lending Platform under RBI regulations:
1. The platform is **never** a principal counterparty to the loan.
2. A single loan of ₹50,000 is fractionalized and funded across **N individual lenders** (e.g. Lender A: ₹20,000, Lender B: ₹15,000, Lender C: ₹15,000).
3. The platform cannot pool lender funds into a platform balance sheet or use blind auto-investment without explicit lender affirmative consent.
4. When an EMI repayment is collected from the borrower into Escrow 2, it must be subdivided pro-rata across the exact N lenders based on their principal contribution.

Because standard banking cores lack native concepts of 1-to-N fractional peer-to-peer risk allocation and statutory cap tracking, the **Dedicated P2P Participant Subledger** (`src/lib/financial/subledger.ts`) was implemented in PostgreSQL 16.

---

## 2. Statutory Exposure Limits & Validation Pipeline

Before any slice allocation is accepted into the subledger, `P2PSubledgerService.allocateLenderSlice()` enforces five strict validation gates:

```mermaid
flowchart TD
    Req["Lender Allocation Request (Loan ID, Lender ID, Slice Paise)"] --> Gate1{"Gate 1: Single Borrower Cap <= ₹50,000 (5,000,000 paise)"}
    Gate1 -- Breach --> Err1["Reject: Statutory Cap Breach (Max ₹50,000 per borrower)"]
    Gate1 -- Pass --> Gate2{"Gate 2: Lender Profile Exists & Active"}
    Gate2 -- No --> Err2["Reject: Lender Profile Not Found"]
    Gate2 -- Pass --> Gate3{"Gate 3: Aggregate Exposure <= ₹10L (No CA) or <= ₹50L (With CA)"}
    Gate3 -- Breach --> Err3["Reject: Aggregate Exposure Breach"]
    Gate3 -- Pass --> Gate4{"Gate 4: Escrow Float Balance >= Slice Amount"}
    Gate4 -- Insufficient --> Err4["Reject: Insufficient Unallocated Escrow Float"]
    Gate4 -- Pass --> Gate5{"Gate 5: Loan Headroom >= Slice Amount"}
    Gate5 -- Insufficient --> Err5["Reject: Loan Over-allocation"]
    Gate5 -- Pass --> Commit["Commit Slice to 'loan_allocations' & Log 'lender_approvals'"]
```

### Statutory Limits Enforced:
1. **Single Borrower Cap:**
   $$\text{SliceAmount} \le 5,000,000\text{ paise (₹50,000)}$$
   No single lender may lend more than ₹50,000 to the same borrower across all loans.
2. **Standard Aggregate Lender Cap:**
   $$\text{AggregateExposure} \le 100,000,000\text{ paise (₹10,00,000)}$$
   Applies to all retail lenders by default.
3. **High-Net-Worth Aggregate Lender Cap:**
   $$\text{AggregateExposure} \le 500,000,000\text{ paise (₹50,00,000)}$$
   Permitted only if `has_valid_ca_net_worth_cert = true` (certified net worth of at least ₹50 Lakhs by a practicing Chartered Accountant).

---

## 3. Individual Affirmative Consent Logging (`lender_approvals`)

RBI P2P Directions prohibit automatic matching engines from committing lender funds without prior affirmative approval of the specific loan terms.

Whenever an allocation slice is committed, the subledger atomically inserts a record into `lender_approvals`:
- `allocation_id`: Unique reference to the slice.
- `lender_id`: Participant ID of the lending party.
- `loan_id`: Unique loan reference.
- `consent_timestamp`: ISO-8601 timestamp with microsecond accuracy.
- `ip_address`: IPv4/IPv6 address of the lender client.
- `user_agent`: Browser or mobile device user agent string.
- `disclosed_risk_grade`: Borrower grade displayed at time of consent (e.g. `B1`).
- `disclosed_interest_rate_bps`: Net APR and interest rate disclosed to the lender.

This table provides immutable regulatory evidence for periodic RBI compliance audits.

---

## 4. Pro-Rata Realization & Largest Remainder Method

When a borrower makes an EMI payment of $P$ paise, the subledger distributes the realized amount across all $N$ participating lenders according to their investment share:

$$\text{Weight}_k = \text{SliceAmount}_k$$
$$\text{TotalWeight} = \sum_{k=1}^{N} \text{Weight}_k$$

### Zero Residual Drift Guarantee:
In integer integer arithmetic, straightforward proportional division $\lfloor (P \times W_k) / \text{TotalWeight} \rfloor$ produces rounding residual losses (e.g. ₹1,000 divided among 3 equal lenders yields $333.33 \times 3 = 999.99$, losing 1 paisa).

The platform implements the **Largest Remainder Method (Hamilton-Hare)**:
1. Compute the integer base quotient for each lender:
   $$\text{BaseAllocation}_k = \left\lfloor \frac{P \times W_k}{\text{TotalWeight}} \right\rfloor$$
2. Compute the exact remainder for each lender:
   $$\text{Remainder}_k = (P \times W_k) \pmod{\text{TotalWeight}}$$
3. Sort all lenders descending by their remainder value, with stable tie-breaking by original lender index.
4. Calculate the unallocated remainder deficit:
   $$\Delta = P - \sum_{k=1}^{N} \text{BaseAllocation}_k$$
5. Distribute exactly 1 paisa to the top $\Delta$ lenders.

### Mathematical Invariant:
$$\sum_{k=1}^{N} \text{AllocatedPaise}_k \equiv P$$
The sum of all lender payouts exactly equals the realized repayment with **zero drift, zero residual loss, and zero unallocated float**.
