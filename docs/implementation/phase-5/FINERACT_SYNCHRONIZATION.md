# Apache Fineract Synchronization & General Ledger Mirroring

**Core Engine:** Apache Fineract 1.10+  
**Integration Module:** `src/lib/fineract/sync.ts`  
**Test Suite:** `tests/fineract/sync.test.ts` (19 passed assertions)  
**Tables:** `transactional_outbox`, `fineract_sync_events`, `fineract_gl_mappings`  

---

## 1. Architectural Role of Apache Fineract

In the LenDenClub platform, Apache Fineract serves as the institutional General Ledger and regulatory core banking engine. While the Next.js platform handles high-speed retail P2P origination, credit underwriting, and borrower UI interactions, Apache Fineract provides the immutable core banking double-entry backbone.

### Core Mapped Entities:
1. **Borrowers & Lenders:** Synchronized as Fineract Clients (`/clients`).
2. **P2P Loans:** Synchronized as Fineract Loan Accounts (`/loans`).
3. **Double-Entry Journal Entries:** Synchronized as balanced Fineract Journal Entries (`/journalentries`).

---

## 2. General Ledger Account Mapping Matrix

| App Account Code | Account Name | Fineract GL Code | GL Type |
| :--- | :--- | :--- | :--- |
| `1001` | Bank Asset: Escrow 1 (Lender Pool) | `1001-ESC-DISB` | ASSET |
| `1002` | Bank Asset: Escrow 2 (Borrower Pool) | `1002-ESC-COLL` | ASSET |
| `1010` | Loan Principal Outstanding (Receivable) | `1010-LOANS-OUT` | ASSET |
| `2001` | Lender Payable: Unallocated Escrow 1 | `2001-LENDER-CAP`| LIABILITY |
| `2002` | Borrower Disbursement Payable | `2002-BORR-DISB` | LIABILITY |
| `4001` | Platform Facilitation Fee Income | `4001-FEE-INC`  | INCOME |

---

## 3. Transactional Outbox Pattern & Dead-Letter Progression

To guarantee zero transaction loss between the platform database and Fineract:
1. Every business event (loan disbursal, repayment collection) is written to `transactional_outbox` in the same database transaction as the business operation.
2. The `FineractSyncService` consumes pending events asynchronously.
3. Every synchronization attempt is audited in `fineract_sync_events`.
4. **Retry & Backoff:** If Fineract is temporarily unreachable (network timeout or HTTP 503), the event retry count is incremented.
5. **Dead-Letter Handling:** After 3 failed attempts (`retry_count >= 3`), the event automatically transitions to `DEAD_LETTER` status, alerting operations without blocking subsequent outbox events.
6. **Trial Balance Reconciliation:** Daily comparison validates that internal ledger balances match Fineract GL balances with 100% zero variance.
