# Database & Data Layer Technical Audit
## Indian P2P Lending Platform — Phase 1 Technical Audit

---

### 1. Existing SQLite Schema (`lendenclub_p2p.db`)

The current prototype utilizes `better-sqlite3` with Write-Ahead Logging (`PRAGMA journal_mode = WAL`). The database comprises six primary tables:

```sql
-- 1. Users Table (Lenders & Borrowers)
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  lenderId TEXT NOT NULL,
  borrowerId TEXT NOT NULL,
  activeRole TEXT NOT NULL DEFAULT 'LENDER',
  isLoggedIn INTEGER NOT NULL DEFAULT 1,
  isLocked INTEGER NOT NULL DEFAULT 0,
  pin TEXT NOT NULL DEFAULT '1234',
  pan TEXT NOT NULL DEFAULT 'ABCDE1234F',
  panVerified INTEGER NOT NULL DEFAULT 1,
  aadhar TEXT NOT NULL DEFAULT 'XXXX-XXXX-9012',
  aadharVerified INTEGER NOT NULL DEFAULT 1,
  bankAccount TEXT NOT NULL DEFAULT '987654321098',
  bankIfsc TEXT NOT NULL DEFAULT 'ICIC0000011',
  bankVerified INTEGER NOT NULL DEFAULT 1,
  nomineeName TEXT NOT NULL DEFAULT 'Anjali Patel',
  nomineeRelation TEXT NOT NULL DEFAULT 'Spouse',
  masterAgreementSigned INTEGER NOT NULL DEFAULT 1,
  cibilScore INTEGER NOT NULL DEFAULT 780,
  cibilGrade TEXT NOT NULL DEFAULT 'A+'
);

-- 2. Escrow Wallets Table
CREATE TABLE escrow_wallets (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  balance REAL NOT NULL DEFAULT 145000.0,
  reservedBalance REAL NOT NULL DEFAULT 0.0,
  lockedPrincipal REAL NOT NULL DEFAULT 250000.0,
  returnsEarned REAL NOT NULL DEFAULT 32450.0,
  netIrr REAL NOT NULL DEFAULT 13.85,
  trusteeBank TEXT NOT NULL DEFAULT 'ICICI Trustee Services Limited'
);

-- 3. FMPP Auto-Diversification Investments
CREATE TABLE fmpp_investments (
  id TEXT PRIMARY KEY,
  lenderId TEXT NOT NULL,
  amount REAL NOT NULL,
  tenureMonths INTEGER NOT NULL,
  targetIrr REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  investedAt TEXT NOT NULL,
  maturityDate TEXT NOT NULL,
  monthlyPayout REAL NOT NULL,
  recoveredPrincipal REAL NOT NULL DEFAULT 0.0,
  interestEarned REAL NOT NULL DEFAULT 0.0,
  totalSlices INTEGER NOT NULL DEFAULT 250
);

-- 4. Borrower Loans (Marketplace Catalog)
CREATE TABLE borrower_loans (
  id TEXT PRIMARY KEY,
  borrowerId TEXT NOT NULL,
  borrowerName TEXT NOT NULL,
  purpose TEXT NOT NULL,
  loanAmount REAL NOT NULL,
  tenureMonths INTEGER NOT NULL,
  interestRate REAL NOT NULL,
  monthlyEmi REAL NOT NULL,
  cibilScore INTEGER NOT NULL,
  cibilGrade TEXT NOT NULL,
  riskScore INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'FUNDING',
  fundedAmount REAL NOT NULL DEFAULT 0.0,
  fundedPercent REAL NOT NULL DEFAULT 0.0,
  totalRepaidPrincipal REAL NOT NULL DEFAULT 0.0,
  totalRepaidInterest REAL NOT NULL DEFAULT 0.0,
  createdAt TEXT NOT NULL,
  disbursedAt TEXT,
  eNachActive INTEGER NOT NULL DEFAULT 1
);

-- 5. Fractional Loan Slices (P2P Matching Association)
CREATE TABLE loan_slices (
  id TEXT PRIMARY KEY,
  loanId TEXT NOT NULL,
  lenderId TEXT NOT NULL,
  fmppInvestmentId TEXT,
  sliceAmount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  recoveredPrincipal REAL NOT NULL DEFAULT 0.0,
  interestEarned REAL NOT NULL DEFAULT 0.0
);

-- 6. Financial Ledger / Transactions Table
CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMPLETED',
  referenceId TEXT NOT NULL,
  description TEXT NOT NULL,
  timestamp TEXT NOT NULL
);
```

---

### 2. Critical Flaws in Current Schema Design

#### Flaw 1: Use of Floating-Point `REAL` for Financial Quantities
* **Problem:** In SQLite, `REAL` is stored as an 8-byte IEEE-754 floating-point number.
* **Impact:** In fractional calculations (e.g., dividing an EMI payout of ₹1,447.92 across 250 slices), floating-point arithmetic produces fractional cent drift (e.g., `161447.91666666666`). In banking, this violates audit reconciliation and regulatory standards.
* **Requirement:** Must use **integer minor units (paise)** or SQL **`NUMERIC(18, 4)`**.

#### Flaw 2: Mutable Wallet Balances (`UPDATE balance = balance + ?`)
* **Problem:** The wallet balance is updated directly in-place without linking to atomic debit/credit journal line items.
* **Impact:** If a transaction fails mid-flight or a database restore occurs, wallet balances can diverge from the sum of ledger transactions.
* **Requirement:** Wallet balance must be a materialized view derived from immutable double-entry journal postings.

#### Flaw 3: Missing Foreign Key Constraints & Cascades
* **Problem:** `loan_slices` has columns `loanId` and `lenderId`, but neither is declared as a `FOREIGN KEY REFERENCES borrower_loans(id)` or `users(id)`.
* **Impact:** Orphaned slices can be created if loans are deleted or updated out-of-order.

#### Flaw 4: File-Level Write Locking & Concurrency Bottlenecks
* **Problem:** While SQLite in WAL mode allows multiple readers, it permits only **one single writer** at any given moment.
* **Impact:** In a production P2P platform where hundreds of borrowers pay EMIs and thousands of lenders invest concurrently, SQLite write-lock contention (`SQLITE_BUSY`) will trigger transaction failures.

---

### 3. Comparison with Apache Fineract Relational Schema

Apache Fineract's relational schema (designed for PostgreSQL/MySQL) demonstrates enterprise core banking practices:

| Capability | Current SQLite Prototype | Apache Fineract Enterprise Schema |
| :--- | :--- | :--- |
| **Monetary Types** | `REAL` (IEEE 754 float) | `DECIMAL(19, 6)` with explicit scale and rounding mode |
| **Client Identity** | Single table `users` with combined flags | `m_client`, `m_appuser`, `m_client_identifier`, `m_client_non_person` |
| **Loan Product & Amortization** | Hardcoded reducing-balance equations | `m_product_loan`, `m_loan`, `m_loan_repayment_schedule`, `m_loan_charge` |
| **Investor Allocation** | Simple `loan_slices` table | `m_investor_allocation`, `m_external_asset_owner_transfer` |
| **Accounting** | Single `transactions` table | `acc_gl_account`, `acc_gl_journal_entry` with balanced debits and credits |

---

### 4. Proposed PostgreSQL Authoritative Schema Migration

For Phase 2, the operational database will migrate to PostgreSQL 16+ using the following enterprise DDL:

```sql
-- Enforce UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Immutable Double-Entry Ledger Schema
CREATE TYPE account_type_enum AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');
CREATE TYPE transaction_type_enum AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'DISBURSAL', 'REPAYMENT', 'FEE', 'TAX');

CREATE TABLE accounts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_number VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(128) NOT NULL,
  type account_type_enum NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE journal_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  idempotency_key VARCHAR(64) UNIQUE NOT NULL,
  reference_id VARCHAR(64) NOT NULL,
  transaction_type transaction_type_enum NOT NULL,
  narration TEXT NOT NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE journal_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  debit_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (debit_amount_paise >= 0),
  credit_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_amount_paise >= 0),
  CHECK ((debit_amount_paise > 0 AND credit_amount_paise = 0) OR (credit_amount_paise > 0 AND debit_amount_paise = 0))
);

-- Invariant: Total debits must equal total credits per journal entry
```
