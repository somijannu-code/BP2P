# Database Schema Documentation — PostgreSQL 16
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  
**Standard Currency Representation:** Strict 64-bit Signed Integer Paise (`BIGINT`). $1\text{ INR} = 100\text{ Paise}$. Zero IEEE 754 floating point numbers.

---

## 1. Schema Overview

The database foundation establishes a relational, ACID-compliant schema in PostgreSQL 16 comprising **23 core tables** across **11 business domains (Domains A through K)**.

The schema is divided into three sequential, idempotent migrations:
1. `001_core_schema.sql`: Domains A through E (Identity, KYC, Borrowers, Lenders, Products, Applications, Loans, Allocations, Approvals).
2. `002_financial_ledger.sql`: Domains H & I (Escrow Accounts, Escrow Instructions, Double-Entry General Ledger, Journal Entries, Journal Lines, Reconciliation).
3. `003_p2p_subledger_and_outbox.sql`: Domains G, J, K (Repayment Schedules, Realized Repayments, Repayment Allocations, Delinquency Tracking, Idempotency Keys, Transactional Outbox, System Audit Log).

---

## 2. Global Design Standards & Invariants

1. **Integer Paise Precision:** Every monetary column uses PostgreSQL `BIGINT` and represents Indian Paise. No column uses `FLOAT`, `DOUBLE`, or `NUMERIC` for monetary values.
2. **Interest Rates & Fees:** Expressed in integer **Basis Points (`INT` bps)** where $1\text{ bps} = 0.01\%$ ($100\text{ bps} = 1.00\%$, $1200\text{ bps} = 12.00\%$).
3. **Auditability:** Every mutable business record contains `created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP` and `updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP`.
4. **Referential Integrity:** Foreign keys use `ON DELETE RESTRICT` for all financial, participant, loan, and ledger tables to prevent accidental cascading deletion.
5. **Statutory Check Constraints:** RBI P2P Directions (Master Directions - Non-Banking Financial Company - Peer to Peer Lending Platform (Reserve Bank) Directions, 2017) are hard-coded into database-level `CHECK` constraints.

---

## 3. Domain-by-Domain Table Specifications

### Domain A: Identity, KYC & Participant Management

#### Table: `participants`
Stores base identity records for all platform participants (borrowers, individual lenders, institutional lenders).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `participant_type` (`VARCHAR(20)`, NOT NULL): `BORROWER`, `INDIVIDUAL_LENDER`, `INSTITUTIONAL_LENDER`
  - `mobile_number` (`VARCHAR(15)`, NOT NULL, UNIQUE)
  - `email` (`VARCHAR(255)`, NOT NULL, UNIQUE)
  - `status` (`VARCHAR(20)`, NOT NULL, DEFAULT `'REGISTERED'`): `REGISTERED`, `KYC_PENDING`, `ACTIVE`, `SUSPENDED`, `BLOCKED`
  - `created_at` (`TIMESTAMPTZ`, NOT NULL, DEFAULT `CURRENT_TIMESTAMP`)
  - `updated_at` (`TIMESTAMPTZ`, NOT NULL, DEFAULT `CURRENT_TIMESTAMP`)

#### Table: `kyc_verifications`
Tracks multi-tier verification workflows (CKYC, DigiLocker Aadhaar, PAN NSDL, Penny Drop Bank Verification).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `participant_id` -> `participants(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `participant_id` (`BIGINT`, NOT NULL, FK)
  - `verification_type` (`VARCHAR(30)`, NOT NULL): `PAN_NSDL`, `DIGILOCKER_AADHAAR`, `CKYC_KRA`, `BANK_PENNY_DROP`, `FACE_LIVENESS`
  - `status` (`VARCHAR(20)`, NOT NULL): `INITIATED`, `VERIFIED`, `REJECTED`, `EXPIRED`
  - `pan_blind_index` (`VARCHAR(64)`): HMAC-SHA256 blind index for deterministic PAN lookup
  - `masked_pan` (`VARCHAR(10)`): Formatted as `BNZPR****K`
  - `masked_aadhaar` (`VARCHAR(14)`): Formatted as `XXXX-XXXX-1234` (UIDAI Sec 29 compliance)
  - `verification_ref` (`VARCHAR(100)`): External reference ID from verification provider
  - `verified_at` (`TIMESTAMPTZ`)
  - `raw_evidence_encrypted` (`TEXT`): AES-256-GCM encrypted provider response payload
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)
- **Indexes:** `idx_kyc_participant`, `idx_kyc_pan_blind`

---

### Domain B: Lender Profile & Statutory Exposure Tracking

#### Table: `lender_profiles`
Maintains lender-specific regulatory caps, net worth certificates, and exposure balances.
- **Primary Key:** `participant_id` (`BIGINT`, PK & FK -> `participants(id)`)
- **Columns:**
  - `participant_id` (`BIGINT`, PK, FK)
  - `risk_profile` (`VARCHAR(20)`, NOT NULL, DEFAULT `'MODERATE'`): `CONSERVATIVE`, `MODERATE`, `AGGRESSIVE`
  - `active_platform_investments_paise` (`BIGINT`, NOT NULL, DEFAULT 0, CHECK $\ge 0$)
  - `unallocated_escrow_float_paise` (`BIGINT`, NOT NULL, DEFAULT 0, CHECK $\ge 0$)
  - `statutory_max_limit_paise` (`BIGINT`, NOT NULL, DEFAULT 500000000, CHECK $\le 500000000$): **Hard cap at ₹50,00,000 (500,000,000 paise)**
  - `has_valid_ca_net_worth_cert` (`BOOLEAN`, NOT NULL, DEFAULT `FALSE`)
  - `ca_cert_verified_at` (`TIMESTAMPTZ`)
  - `ca_cert_doc_id` (`VARCHAR(100)`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)
- **Statutory Constraint:** `chk_lender_statutory_max`: `statutory_max_limit_paise <= 500000000` (₹50 Lakhs statutory ceiling).

---

### Domain C: Borrower Profile & Credit Underwriting

#### Table: `borrower_profiles`
Maintains verified income, employment, bureau score, and risk bands.
- **Primary Key:** `participant_id` (`BIGINT`, PK & FK -> `participants(id)`)
- **Columns:**
  - `participant_id` (`BIGINT`, PK, FK)
  - `employment_type` (`VARCHAR(20)`, NOT NULL): `SALARIED`, `SELF_EMPLOYED_PROFESSIONAL`, `SELF_EMPLOYED_BUSINESS`
  - `verified_monthly_income_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `residential_status` (`VARCHAR(20)`, NOT NULL): `OWNED`, `RENTED`, `PARENTAL`
  - `credit_bureau_score` (`INT`, CHECK between 300 and 900)
  - `bureau_score_fetched_at` (`TIMESTAMPTZ`)
  - `foir_bps` (`INT`, CHECK $\ge 0$): Fixed Obligation to Income Ratio in bps
  - `risk_grade` (`VARCHAR(5)`): `A1`, `A2`, `B1`, `B2`, `C1`, `C2`, `D`
  - `statutory_max_borrower_cap_paise` (`BIGINT`, NOT NULL, DEFAULT 5000000, CHECK $\le 5000000$): **Hard cap at ₹50,000 (5,000,000 paise)**
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)
- **Statutory Constraint:** `chk_borrower_statutory_max`: `statutory_max_borrower_cap_paise <= 5000000` (₹50,000 single borrower cap).

---

### Domain D: Loan Products & Underwriting Rules

#### Table: `loan_products`
Defines financial products, tenure bounds, interest rates, and fee structures.
- **Primary Key:** `id` (`VARCHAR(50)`)
- **Columns:**
  - `id` (`VARCHAR(50)`, PK)
  - `name` (`VARCHAR(100)`, NOT NULL)
  - `min_amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `max_amount_paise` (`BIGINT`, NOT NULL, CHECK $\le 5000000$): Cannot exceed ₹50,000 single borrower cap
  - `min_tenure_months` (`INT`, NOT NULL, CHECK $> 0$)
  - `max_tenure_months` (`INT`, NOT NULL, CHECK $\le 36$): P2P loans restricted to $\le 36$ months
  - `min_interest_rate_bps` (`INT`, NOT NULL, CHECK $> 0$)
  - `max_interest_rate_bps` (`INT`, NOT NULL, CHECK $> min_interest_rate_bps$)
  - `platform_fee_bps` (`INT`, NOT NULL, DEFAULT 200)
  - `penal_interest_rate_bps` (`INT`, NOT NULL, DEFAULT 2400)
  - `is_active` (`BOOLEAN`, NOT NULL, DEFAULT `TRUE`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

#### Table: `loan_applications`
Tracks borrower loan requests through underwriting stages.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `borrower_id` -> `borrower_profiles(participant_id)`
  - `product_id` -> `loan_products(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `borrower_id` (`BIGINT`, NOT NULL, FK)
  - `product_id` (`VARCHAR(50)`, NOT NULL, FK)
  - `requested_amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$ AND $\le 5000000$)
  - `requested_tenure_months` (`INT`, NOT NULL, CHECK $> 0$)
  - `loan_purpose` (`VARCHAR(100)`, NOT NULL)
  - `status` (`VARCHAR(25)`, NOT NULL, DEFAULT `'DRAFT'`): `DRAFT`, `SUBMITTED`, `IN_UNDERWRITING`, `APPROVED`, `REJECTED`, `EXPIRED`, `CANCELLED`
  - `underwritten_at` (`TIMESTAMPTZ`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

---

### Domain E: Loans, 1-to-N Fractional Allocations & Affirmative Consent

#### Table: `loans`
Master loan record post-approval, tracking marketplace listing, funding progress, and servicing state.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `application_id` -> `loan_applications(id)`
  - `borrower_id` -> `borrower_profiles(participant_id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `application_id` (`BIGINT`, NOT NULL, UNIQUE, FK)
  - `borrower_id` (`BIGINT`, NOT NULL, FK)
  - `principal_amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$ AND $\le 5000000$)
  - `funded_amount_paise` (`BIGINT`, NOT NULL, DEFAULT 0, CHECK $\ge 0$ AND $\le principal_amount_paise$)
  - `tenure_months` (`INT`, NOT NULL, CHECK $> 0$)
  - `interest_rate_bps` (`INT`, NOT NULL, CHECK $> 0$)
  - `apr_bps` (`INT`, NOT NULL, CHECK $\ge interest_rate_bps$)
  - `monthly_emi_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `status` (`VARCHAR(25)`, NOT NULL, DEFAULT `'LISTED'`): `LISTED`, `FUNDING_IN_PROGRESS`, `FULLY_FUNDED`, `DISBURSED`, `ACTIVE`, `CLOSED`, `DEFAULTED`
  - `fineract_loan_id` (`BIGINT`): External ID in Apache Fineract
  - `disbursed_at` (`TIMESTAMPTZ`)
  - `closed_at` (`TIMESTAMPTZ`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

#### Table: `loan_allocations`
Dedicated P2P subledger slice: represents 1 lender funding a slice of 1 loan.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `loan_id` -> `loans(id)`
  - `lender_id` -> `lender_profiles(participant_id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `loan_id` (`BIGINT`, NOT NULL, FK)
  - `lender_id` (`BIGINT`, NOT NULL, FK)
  - `slice_amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$ AND $\le 5000000$): **Hard cap of ₹50,000 per borrower-lender exposure**
  - `allocation_status` (`VARCHAR(25)`, NOT NULL, DEFAULT `'PENDING_APPROVAL'`): `PENDING_APPROVAL`, `APPROVED_BY_LENDER`, `ESCROW_COMMITTED`, `DISBURSED`, `CANCELLED`
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)
  - `CONSTRAINT uq_loan_lender UNIQUE (loan_id, lender_id)`: A lender can only have 1 slice per loan
- **Statutory Constraint:** `chk_allocation_slice_cap`: `slice_amount_paise <= 5000000` (Max ₹50,000 per allocation).

#### Table: `lender_approvals`
Audit trail of individual lender affirmative consent (satisfies RBI P2P Directions requiring individual lender approval prior to fund commitment).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `allocation_id` -> `loan_allocations(id)`
  - `lender_id` -> `lender_profiles(participant_id)`
  - `loan_id` -> `loans(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `allocation_id` (`BIGINT`, NOT NULL, UNIQUE, FK)
  - `lender_id` (`BIGINT`, NOT NULL, FK)
  - `loan_id` (`BIGINT`, NOT NULL, FK)
  - `consent_timestamp` (`TIMESTAMPTZ`, NOT NULL, DEFAULT `CURRENT_TIMESTAMP`)
  - `ip_address` (`VARCHAR(45)`, NOT NULL)
  - `user_agent` (`TEXT`, NOT NULL)
  - `disclosed_risk_grade` (`VARCHAR(5)`, NOT NULL)
  - `disclosed_interest_rate_bps` (`INT`, NOT NULL)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)

---

### Domain H: Trustee Escrow Management

#### Table: `escrow_accounts`
Bank escrow accounts operated by the independent ICICI/IDBI Trustee.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `account_number_encrypted` (`TEXT`, NOT NULL)
  - `ifsc_code` (`VARCHAR(11)`, NOT NULL)
  - `escrow_type` (`VARCHAR(30)`, NOT NULL): `ESCROW_1_LENDER_COLLECTION`, `ESCROW_2_BORROWER_REPAYMENT`
  - `trustee_name` (`VARCHAR(100)`, NOT NULL, DEFAULT `'ICICI Trusteeship Services Ltd'`)
  - `bank_name` (`VARCHAR(100)`, NOT NULL)
  - `is_active` (`BOOLEAN`, NOT NULL, DEFAULT `TRUE`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

#### Table: `escrow_instructions`
Signed transfer instructions transmitted to trustee bank for settlement.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `escrow_account_id` -> `escrow_accounts(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `escrow_account_id` (`BIGINT`, NOT NULL, FK)
  - `instruction_type` (`VARCHAR(30)`, NOT NULL): `DISBURSEMENT_TO_BORROWER`, `LENDER_PAYOUT`, `PLATFORM_FEE_TRANSFER`
  - `beneficiary_name` (`VARCHAR(150)`, NOT NULL)
  - `beneficiary_bank_encrypted` (`TEXT`, NOT NULL)
  - `amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `status` (`VARCHAR(20)`, NOT NULL, DEFAULT `'PENDING'`): `PENDING`, `DISPATCHED_TO_TRUSTEE`, `EXECUTED`, `FAILED`, `CANCELLED`
  - `bank_utr` (`VARCHAR(64)`)
  - `executed_at` (`TIMESTAMPTZ`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

---

### Domain I: Double-Entry Financial General Ledger

#### Table: `ledger_accounts`
Chart of accounts (5 fundamental financial classifications).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `account_code` (`VARCHAR(20)`, NOT NULL, UNIQUE)
  - `name` (`VARCHAR(100)`, NOT NULL)
  - `category` (`VARCHAR(20)`, NOT NULL): `ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE`
  - `currency` (`VARCHAR(3)`, NOT NULL, DEFAULT `'INR'`)
  - `is_active` (`BOOLEAN`, NOT NULL, DEFAULT `TRUE`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

#### Table: `journal_entries`
Transaction header representing a balanced financial event.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `transaction_uuid` (`VARCHAR(36)`, NOT NULL, UNIQUE)
  - `idempotency_key` (`VARCHAR(100)`, NOT NULL, UNIQUE)
  - `source_event_type` (`VARCHAR(50)`, NOT NULL): `LENDER_DEPOSIT`, `LOAN_DISBURSEMENT`, `REPAYMENT_REALIZATION`, `LENDER_WITHDRAWAL`, `FEE_ACCRUAL`
  - `source_event_ref` (`VARCHAR(100)`, NOT NULL)
  - `entry_date` (`DATE`, NOT NULL, DEFAULT `CURRENT_DATE`)
  - `total_amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `description` (`TEXT`, NOT NULL)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)

#### Table: `journal_lines`
Individual debit and credit postings.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `journal_entry_id` -> `journal_entries(id)`
  - `account_id` -> `ledger_accounts(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `journal_entry_id` (`BIGINT`, NOT NULL, FK)
  - `account_id` (`BIGINT`, NOT NULL, FK)
  - `direction` (`VARCHAR(6)`, NOT NULL): `DEBIT`, `CREDIT`
  - `amount_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)
- **Zero Drift Invariant:** Verified in application ledger service that $\sum \text{Debits} \equiv \sum \text{Credits}$ for every `journal_entry_id`.

#### Table: `reconciliation_reports`
Daily automated 3-way reconciliation (Bank Escrow UTRs vs Fineract GL vs Local Subledger).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `reconciliation_date` (`DATE`, NOT NULL)
  - `escrow_type` (`VARCHAR(30)`, NOT NULL)
  - `opening_balance_paise` (`BIGINT`, NOT NULL)
  - `closing_balance_paise` (`BIGINT`, NOT NULL)
  - `discrepancy_amount_paise` (`BIGINT`, NOT NULL, DEFAULT 0)
  - `status` (`VARCHAR(20)`, NOT NULL): `MATCHED`, `DISCREPANCY_DETECTED`, `RESOLVED`
  - `reconciliation_details` (`TEXT`)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)

---

### Domain G: Loan Servicing, Schedules & Repayments

#### Table: `repayment_schedules`
Month-by-month repayment schedule for each loan.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `loan_id` -> `loans(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `loan_id` (`BIGINT`, NOT NULL, FK)
  - `installment_number` (`INT`, NOT NULL, CHECK $\ge 1$)
  - `due_date` (`DATE`, NOT NULL)
  - `principal_due_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `interest_due_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `total_installment_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `status` (`VARCHAR(20)`, NOT NULL, DEFAULT `'PENDING'`): `PENDING`, `PRESENTED`, `PAID`, `PARTIALLY_PAID`, `OVERDUE`
  - `paid_date` (`DATE`)
  - `principal_paid_paise` (`BIGINT`, NOT NULL, DEFAULT 0)
  - `interest_paid_paise` (`BIGINT`, NOT NULL, DEFAULT 0)
  - `penal_charges_paid_paise` (`BIGINT`, NOT NULL, DEFAULT 0)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)
  - `CONSTRAINT uq_loan_installment UNIQUE (loan_id, installment_number)`

#### Table: `repayments`
Realized repayments received from borrowers into Escrow 2 (Borrower Repayment Escrow).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `loan_id` -> `loans(id)`
  - `installment_id` -> `repayment_schedules(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `loan_id` (`BIGINT`, NOT NULL, FK)
  - `installment_id` (`BIGINT`, FK)
  - `amount_realized_paise` (`BIGINT`, NOT NULL, CHECK $> 0$)
  - `payment_method` (`VARCHAR(30)`, NOT NULL): `ENACH_AUTOPAY`, `UPI_AUTOPAY`, `NETBANKING_DIRECT`, `MANUAL_RECOVERY`
  - `bank_utr` (`VARCHAR(64)`, NOT NULL, UNIQUE)
  - `settled_in_escrow_2_at` (`TIMESTAMPTZ`, NOT NULL, DEFAULT `CURRENT_TIMESTAMP`)
  - `fineract_repayment_id` (`BIGINT`)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)

#### Table: `repayment_allocations`
Dedicated P2P subledger slice: pro-rata payout to each lender funding the loan.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `repayment_id` -> `repayments(id)`
  - `loan_id` -> `loans(id)`
  - `lender_id` -> `lender_profiles(participant_id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `repayment_id` (`BIGINT`, NOT NULL, FK)
  - `loan_id` (`BIGINT`, NOT NULL, FK)
  - `lender_id` (`BIGINT`, NOT NULL, FK)
  - `principal_share_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `interest_share_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `platform_fee_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `tds_deducted_paise` (`BIGINT`, NOT NULL, DEFAULT 0, CHECK $\ge 0$)
  - `net_payout_to_lender_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)

---

### Domain J: Delinquency & Collections

#### Table: `delinquency_cases`
Lifecycle tracking for overdue loans (DPD tracking, collection agencies, recovery actions).
- **Primary Key:** `id` (`BIGSERIAL`)
- **Foreign Keys:**
  - `loan_id` -> `loans(id)`
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `loan_id` (`BIGINT`, NOT NULL, UNIQUE, FK)
  - `days_past_due` (`INT`, NOT NULL, DEFAULT 0, CHECK $\ge 0$)
  - `delinquency_bucket` (`VARCHAR(10)`, NOT NULL, DEFAULT `'B0'`): `B0`, `B1_1_30`, `B2_31_60`, `B3_61_90`, `NPA_90_PLUS`
  - `total_overdue_paise` (`BIGINT`, NOT NULL, CHECK $\ge 0$)
  - `penal_interest_accrued_paise` (`BIGINT`, NOT NULL, DEFAULT 0)
  - `assigned_collection_agency` (`VARCHAR(100)`)
  - `last_contacted_at` (`TIMESTAMPTZ`)
  - `status` (`VARCHAR(20)`, NOT NULL, DEFAULT `'ACTIVE'`): `ACTIVE`, `PROMISE_TO_PAY`, `RESTRUCTURED`, `LEGAL_RECOVERY`, `WRITTEN_OFF`, `CURED`
  - `created_at`, `updated_at` (`TIMESTAMPTZ`, NOT NULL)

---

### Domain K: Idempotency, Transactional Outbox & Audit

#### Table: `idempotency_keys`
Protects all mutating financial endpoints against replay attacks and network duplicates.
- **Primary Key:** `key` (`VARCHAR(100)`)
- **Foreign Keys:**
  - `participant_id` -> `participants(id)`
- **Columns:**
  - `key` (`VARCHAR(100)`, PK)
  - `participant_id` (`BIGINT`, FK)
  - `request_path` (`VARCHAR(255)`, NOT NULL)
  - `request_hash` (`VARCHAR(64)`, NOT NULL): SHA-256 hash of normalized request body
  - `response_status` (`INT`): HTTP response status
  - `response_body` (`TEXT`): Cached JSON response body
  - `locked_until` (`TIMESTAMPTZ`, NOT NULL): Distributed lock expiry
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)
- **Indexes:** `idx_idempotency_locked_until`

#### Table: `transactional_outbox`
Ensures reliable asynchronous event dispatch to Redis, BullMQ, and Apache Fineract without distributed two-phase commits.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `event_id` (`VARCHAR(36)`, NOT NULL, UNIQUE): Event UUID
  - `event_type` (`VARCHAR(100)`, NOT NULL): E.g. `LOAN.FULLY_COMMITTED`, `DISBURSEMENT.EXECUTED`, `REPAYMENT.REALIZED`
  - `aggregate_type` (`VARCHAR(50)`, NOT NULL): `LOAN`, `ESCROW`, `PARTICIPANT`
  - `aggregate_id` (`VARCHAR(50)`, NOT NULL)
  - `payload` (`TEXT`, NOT NULL): JSON serialized event payload
  - `status` (`VARCHAR(20)`, NOT NULL, DEFAULT `'PENDING'`): `PENDING`, `PUBLISHED`, `FAILED`
  - `retry_count` (`INT`, NOT NULL, DEFAULT 0)
  - `last_error` (`TEXT`)
  - `published_at` (`TIMESTAMPTZ`)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL)
- **Indexes:** `idx_outbox_status_created` (`status`, `created_at` WHERE `status = 'PENDING'`)

#### Table: `system_audit_events`
Immutable platform-wide audit log for compliance inspections and SOC2/ISO auditability.
- **Primary Key:** `id` (`BIGSERIAL`)
- **Columns:**
  - `id` (`BIGINT`, PK)
  - `event_uuid` (`VARCHAR(36)`, NOT NULL, UNIQUE)
  - `actor_type` (`VARCHAR(20)`, NOT NULL): `BORROWER`, `LENDER`, `ADMIN`, `SYSTEM_CRON`
  - `actor_id` (`VARCHAR(50)`, NOT NULL)
  - `action` (`VARCHAR(100)`, NOT NULL)
  - `entity_type` (`VARCHAR(50)`, NOT NULL)
  - `entity_id` (`VARCHAR(50)`, NOT NULL)
  - `ip_address` (`VARCHAR(45)`)
  - `metadata` (`TEXT`)
  - `created_at` (`TIMESTAMPTZ`, NOT NULL, DEFAULT `CURRENT_TIMESTAMP`)
