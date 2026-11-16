# Database Entity-Relationship Diagram — PostgreSQL 16
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  

---

## 1. Complete Entity-Relationship Diagram (23 Tables)

```mermaid
erDiagram
    participants ||--o{ kyc_verifications : "has KYC checks"
    participants ||--o| lender_profiles : "has lender profile"
    participants ||--o| borrower_profiles : "has borrower profile"
    participants ||--o{ idempotency_keys : "owns request keys"

    borrower_profiles ||--o{ loan_applications : "applies for"
    loan_products ||--o{ loan_applications : "governs"

    loan_applications ||--|| loans : "converts to approved"

    loans ||--o{ loan_allocations : "sliced into 1-to-N"
    lender_profiles ||--o{ loan_allocations : "commits capital to"

    loan_allocations ||--|| lender_approvals : "backed by affirmative consent"

    loans ||--o{ repayment_schedules : "scheduled into"
    loans ||--o{ repayments : "serviced by"
    repayment_schedules ||--o{ repayments : "matched to"

    repayments ||--o{ repayment_allocations : "realized pro-rata across"
    lender_profiles ||--o{ repayment_allocations : "receives net payout from"

    loans ||--o| delinquency_cases : "escalates to"

    escrow_accounts ||--o{ escrow_instructions : "dispatches transfers from"

    ledger_accounts ||--o{ journal_lines : "accumulates postings"
    journal_entries ||--o{ journal_lines : "composed of balanced"

    participants {
        bigint id PK
        varchar participant_type
        varchar mobile_number UK
        varchar email UK
        varchar status
    }

    kyc_verifications {
        bigint id PK
        bigint participant_id FK
        varchar verification_type
        varchar status
        varchar pan_blind_index
        varchar masked_pan
        varchar masked_aadhaar
    }

    lender_profiles {
        bigint participant_id PK, FK
        bigint active_platform_investments_paise
        bigint unallocated_escrow_float_paise
        bigint statutory_max_limit_paise
        boolean has_valid_ca_net_worth_cert
    }

    borrower_profiles {
        bigint participant_id PK, FK
        varchar employment_type
        bigint verified_monthly_income_paise
        int credit_bureau_score
        int foir_bps
        bigint statutory_max_borrower_cap_paise
    }

    loan_products {
        varchar id PK
        varchar name
        bigint min_amount_paise
        bigint max_amount_paise
        int min_tenure_months
        int max_tenure_months
        int min_interest_rate_bps
        int max_interest_rate_bps
        int platform_fee_bps
    }

    loan_applications {
        bigint id PK
        bigint borrower_id FK
        varchar product_id FK
        bigint requested_amount_paise
        int requested_tenure_months
        varchar status
    }

    loans {
        bigint id PK
        bigint application_id UK, FK
        bigint borrower_id FK
        bigint principal_amount_paise
        bigint funded_amount_paise
        int tenure_months
        int interest_rate_bps
        bigint monthly_emi_paise
        varchar status
        bigint fineract_loan_id
    }

    loan_allocations {
        bigint id PK
        bigint loan_id FK
        bigint lender_id FK
        bigint slice_amount_paise
        varchar allocation_status
    }

    lender_approvals {
        bigint id PK
        bigint allocation_id UK, FK
        bigint lender_id FK
        bigint loan_id FK
        timestamptz consent_timestamp
        varchar ip_address
        text user_agent
        varchar disclosed_risk_grade
    }

    repayment_schedules {
        bigint id PK
        bigint loan_id FK
        int installment_number
        date due_date
        bigint principal_due_paise
        bigint interest_due_paise
        bigint total_installment_paise
        varchar status
    }

    repayments {
        bigint id PK
        bigint loan_id FK
        bigint installment_id FK
        bigint amount_realized_paise
        varchar payment_method
        varchar bank_utr UK
        timestamptz settled_in_escrow_2_at
    }

    repayment_allocations {
        bigint id PK
        bigint repayment_id FK
        bigint loan_id FK
        bigint lender_id FK
        bigint principal_share_paise
        bigint interest_share_paise
        bigint platform_fee_paise
        bigint net_payout_to_lender_paise
    }

    delinquency_cases {
        bigint id PK
        bigint loan_id UK, FK
        int days_past_due
        varchar delinquency_bucket
        bigint total_overdue_paise
        varchar status
    }

    escrow_accounts {
        bigint id PK
        text account_number_encrypted
        varchar ifsc_code
        varchar escrow_type
        varchar trustee_name
        varchar bank_name
    }

    escrow_instructions {
        bigint id PK
        bigint escrow_account_id FK
        varchar instruction_type
        varchar beneficiary_name
        bigint amount_paise
        varchar status
        varchar bank_utr
    }

    ledger_accounts {
        bigint id PK
        varchar account_code UK
        varchar name
        varchar category
        varchar currency
    }

    journal_entries {
        bigint id PK
        varchar transaction_uuid UK
        varchar idempotency_key UK
        varchar source_event_type
        varchar source_event_ref
        bigint total_amount_paise
    }

    journal_lines {
        bigint id PK
        bigint journal_entry_id FK
        bigint account_id FK
        varchar direction
        bigint amount_paise
    }

    reconciliation_reports {
        bigint id PK
        date reconciliation_date
        varchar escrow_type
        bigint opening_balance_paise
        bigint closing_balance_paise
        bigint discrepancy_amount_paise
        varchar status
    }

    idempotency_keys {
        varchar key PK
        bigint participant_id FK
        varchar request_path
        varchar request_hash
        int response_status
        text response_body
        timestamptz locked_until
    }

    transactional_outbox {
        bigint id PK
        varchar event_id UK
        varchar event_type
        varchar aggregate_type
        varchar aggregate_id
        text payload
        varchar status
        int retry_count
    }

    system_audit_events {
        bigint id PK
        varchar event_uuid UK
        varchar actor_type
        varchar actor_id
        varchar action
        varchar entity_type
        varchar entity_id
    }
```

---

## 2. Key Architectural Invariants Enforced by Relationships

1. **Borrower Exposure Boundary:**
   `borrower_profiles.statutory_max_borrower_cap_paise <= 5000000` (₹50,000) prevents any borrower profile from exceeding the RBI P2P single-borrower cap.
2. **Lender Aggregate Exposure Boundary:**
   `lender_profiles.statutory_max_limit_paise <= 500000000` (₹50,00,000) enforces the maximum statutory limit across all P2P platforms under RBI Master Directions.
3. **1-to-N Fractional Allocation:**
   A single `loans` row can have multiple `loan_allocations` rows, each bound by `chk_allocation_slice_cap <= 5000000` (₹50,000 max single lender exposure to a single borrower).
4. **Affirmative Approval Traceability:**
   Each `loan_allocations` record requires a corresponding `lender_approvals` entry with IP address, timestamp, and disclosed loan terms before funds are committed in Escrow 1.
5. **Zero-Residual Pro-Rata Distribution:**
   When a `repayments` entry is recorded, it generates child `repayment_allocations` records where $\sum \text{Allocations} \equiv \text{Realized Repayment}$ using the Largest Remainder Method.
6. **Double-Entry General Ledger Balance:**
   Every `journal_entries` header has at least 2 `journal_lines` child rows where $\sum \text{Debits} \equiv \sum \text{Credits}$.
