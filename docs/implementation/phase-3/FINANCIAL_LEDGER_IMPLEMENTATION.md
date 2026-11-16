# Financial General Ledger Implementation & Invariants
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  
**Standard Precision:** Strict 64-bit Signed Integer Paise (`BIGINT`). $1\text{ INR} = 100\text{ Paise}$. Zero floating point numbers.

---

## 1. Overview of the Double-Entry General Ledger

The General Ledger (`src/lib/financial/ledger.ts`) provides an immutable, double-entry financial accounting system. Every monetary movement across Escrow 1 (Lender Collection), Escrow 2 (Borrower Repayment), loan assets, platform fee revenue, and lender liabilities is captured as a balanced multi-line journal entry.

### Non-Negotiable Ledger Invariants
1. **Balanced Journal Entries:**
   For every journal entry $J$:
   $$\sum_{i=1}^{n} \text{DebitAmount}_i \equiv \sum_{j=1}^{m} \text{CreditAmount}_j$$
   Any attempt to post an unbalanced entry is rejected immediately by the ledger service with a validation error before hitting the database.
2. **Immutability:**
   Journal entries and journal lines are insert-only (`APPEND-ONLY`). Once written, rows in `journal_entries` and `journal_lines` are never updated or deleted. Corrections must be booked as new reversing journal entries.
3. **Idempotency Guard:**
   Every journal entry requires a unique `idempotency_key` and `transaction_uuid`. If an operation is retried, the system safely detects the duplicate and returns the previously posted entry without duplicating financial balances.

---

## 2. Standard Chart of Accounts (COA)

The platform implements a standard 5-digit Chart of Accounts structured according to institutional banking principles:

| Account Code | Account Name | Category | Normal Balance | Description |
|---|---|---|---|---|
| `1001` | Escrow 1 Bank Asset (Lender Collection) | `ASSET` | Debit | Funds held in ICICI Trustee Escrow 1 for lender investment pooling |
| `1002` | Escrow 2 Bank Asset (Borrower Repayments) | `ASSET` | Debit | Funds held in ICICI Trustee Escrow 2 from borrower EMI collections |
| `1010` | Loan Principal Outstanding Asset | `ASSET` | Debit | Aggregate outstanding principal lent to borrowers |
| `2001` | Lender Escrow Payable Liability | `LIABILITY` | Credit | Aggregate liability owed to lenders for unallocated or realized float |
| `2010` | Borrower Overpayment Float Liability | `LIABILITY` | Credit | Temporary liability for excess or unallocated borrower repayments |
| `3001` | Platform Retained Earnings | `EQUITY` | Credit | Cumulative retained earnings of the P2P platform entity |
| `4001` | Platform Facilitation & Processing Fee Revenue | `REVENUE` | Credit | Upfront processing fee deducted upon loan disbursement |
| `4002` | Platform Servicing Commission Revenue | `REVENUE` | Credit | Servicing fee deducted from realized interest collections |
| `5001` | Payment Gateway & Collection Expenses | `EXPENSE` | Debit | Direct transaction costs (eNACH presentation, BBPS charges) |
| `5002` | Trustee & Custody Administrative Expenses | `EXPENSE` | Debit | Professional trustee custody fees paid to ICICI Trusteeship |

---

## 3. Financial Event Journal Templates

### 3.1 Lender Capital Inflow (Lender Deposit into Escrow 1)
When a lender deposits ₹50,000 via NetBanking into Trustee Escrow 1:
- **Debit:** `1001` Escrow 1 Bank Asset — 5,000,000 paise
- **Credit:** `2001` Lender Escrow Payable — 5,000,000 paise
- **Net Balance Effect:** Total Debits = Total Credits = 5,000,000 paise.

### 3.2 Multi-Leg Loan Disbursement
When a ₹1,00,000 loan is disbursed to a borrower with a 2.00% + 18% GST upfront processing fee (₹2,360):
- **Debit:** `1010` Loan Principal Outstanding — 10,000,000 paise
- **Credit:** `1001` Escrow 1 Bank Asset (Disbursed to borrower) — 9,764,000 paise
- **Credit:** `4001` Platform Fee Revenue — 236,000 paise
- **Net Balance Effect:** $\text{Debit (10,000,000)} \equiv \text{Credit (9,764,000 + 236,000)} = 10,000,000\text{ paise}$.

### 3.3 Borrower Monthly EMI Realization in Escrow 2
When a borrower pays ₹8,884.88 EMI (₹7,884.88 principal + ₹1,000 interest):
- **Debit:** `1002` Escrow 2 Bank Asset — 888,488 paise
- **Credit:** `1010` Loan Principal Outstanding — 788,488 paise
- **Credit:** `2001` Lender Escrow Payable (Interest Component) — 100,000 paise
- **Net Balance Effect:** $\text{Debit (888,488)} \equiv \text{Credit (788,488 + 100,000)} = 888,488\text{ paise}$.

### 3.4 Lender Payout from Escrow 2 to Verified Bank Account
When the trustee transfers ₹8,884.88 from Escrow 2 to the lender's bank account:
- **Debit:** `2001` Lender Escrow Payable — 888,488 paise
- **Credit:** `1002` Escrow 2 Bank Asset — 888,488 paise
- **Net Balance Effect:** Debit = Credit = 888,488 paise.

---

## 4. Trial Balance Generation

The `LedgerService.generateTrialBalance()` method queries all active accounts, sums all debit lines and credit lines, and computes individual net balances:

```typescript
export interface TrialBalanceReport {
  generatedAt: string;
  totalDebitsPaise: bigint;
  totalCreditsPaise: bigint;
  isBalanced: boolean;
  accounts: {
    accountCode: string;
    name: string;
    category: string;
    debitTotalPaise: bigint;
    creditTotalPaise: bigint;
    netBalancePaise: bigint;
  }[];
}
```

### Trial Balance Invariant:
$$\text{TotalDebitsPaise} \equiv \text{TotalCreditsPaise}$$
Verified by the automated test suite (`tests/financial/ledger.test.ts`), confirming exact equality and zero residual paise across all multi-leg transactions.
