# Automated 3-Way Escrow Reconciliation Engine

**Engine Module:** `src/lib/escrow/reconciliation.ts`  
**Test Suite:** `tests/escrow/escrow.test.ts` (16 passed assertions)  
**Regulatory Frequency:** Daily End-of-Day (EOD) Mandatory Clearing  

---

## 1. 3-Way Reconciliation Principles

The automated escrow reconciliation engine executes daily comparison across three distinct sources of truth:
1. **Bank Statement Feed (Trustee Records):** Actual credit/debit transaction lines reported by ICICI Bank MT940 / API statement lines.
2. **Platform Transaction Requests (`escrow_transfer_requests`):** Internal transaction dispatch records and generated UTR references.
3. **Double-Entry Financial Ledger (`journal_lines` / `accounts`):** Exact monetary debit/credit balances in the general ledger.

```mermaid
flowchart TD
    BankFeed["Trustee Bank Statement (escrow_statement_lines)"]
    AppTransfers["Application Transfers (escrow_transfer_requests)"]
    Ledger["Double-Entry General Ledger (journal_lines)"]

    ReconEngine["Automated Escrow Reconciliation Engine"]
    BankFeed --> ReconEngine
    AppTransfers --> ReconEngine
    Ledger --> ReconEngine

    ReconEngine --> Matched["MATCHED (100% Zero Variance)"]
    ReconEngine --> Discrepancy["DISCREPANCY_FLAGGED (Exceptions Queue)"]
    Discrepancy --> MakerChecker["Maker-Checker Investigation Queue"]
```

---

## 2. Discrepancy Exception Types

| Exception Code | Severity | Description | Action Required |
| :--- | :--- | :--- | :--- |
| `MISSING_IN_BANK` | HIGH | Application transfer marked successful, but missing on bank statement. | Contact bank trustee; verify NEFT/RTGS UTR clearing status. |
| `MISSING_IN_APP` | CRITICAL | Bank statement records an unidentified debit/credit not present in application. | Immediate freeze on batch; operations investigation for foreign entry. |
| `AMOUNT_MISMATCH` | CRITICAL | Bank transaction amount differs from application expected amount. | Maker-checker review; verify bank charges or fee deductions. |
| `TIMING_LAG` | MEDIUM | Transaction initiated on Date $T$ but settled on $T+1$. | Re-evaluated on subsequent clearing cycle. |

---

## 3. Database Audit Persistence

Reconciliation outcomes are immutably logged into:
- `escrow_reconciliation_batches`: Tracks batch UUID, calendar date, total credits, total debits, matched count, unmatched count, and batch status (`MATCHED` or `DISCREPANCY_FLAGGED`).
- `reconciliation_exceptions`: Individual line-item discrepancies detailing expected vs actual paise amounts, UTR reference, and investigation notes for maker-checker resolution.
