# Database Changes & Migration 004 Documentation
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Migration Overview

- **Migration File:** `src/db/migrations/004_marketplace_and_underwriting.sql`
- **Engine Support:** PostgreSQL 16 Cluster / In-Process WebAssembly PostgreSQL (`PGlite`)
- **Safety Policy:** Forward-only, idempotent, non-destructive alterations.

---

## 2. Table Modifications

### 2.1 `loan_applications` Table
- Expanded status check constraint to include:
  `'DRAFT', 'SUBMITTED', 'UNDERWRITING', 'IN_UNDERWRITING', 'APPROVED', 'REJECTED', 'LISTED', 'FULLY_FUNDED', 'CANCELLED'`.
- Added column: `underwritten_at TIMESTAMP WITH TIME ZONE`.

### 2.2 `loans` Table
- Expanded status check constraint to include:
  `'APPROVED_FOR_LISTING', 'LISTED', 'FUNDING_IN_PROGRESS', 'FULLY_FUNDED', 'COOLING_OFF', 'DISBURSED', 'ACTIVE', 'DELINQUENT_SMA', 'NPA', 'CLOSED', 'CANCELLED'`.
- Added column: `updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP`.

---

## 3. Newly Created Tables

### 3.1 `underwriting_rule_sets`
Stores versioned credit assessment parameters, minimum scorecards, and maximum FOIR ceilings.

### 3.2 `underwriting_evaluations`
Stores evaluation execution results:
- `application_id`: Unique reference to submitted application.
- `score`: Total points achieved (0 - 1000).
- `risk_grade`: `GRADE_A`, `GRADE_B`, `GRADE_C`, `GRADE_D`, `REJECT`.
- `recommendation`: `APPROVE`, `MANUAL_REVIEW`, `REJECT`.
- `knockout_triggered`: Boolean flag.
- `dimension_scores`: JSONB breakdown across the 5 scorecard dimensions.
- `adverse_reasons`: Array of adverse action strings.

### 3.3 `manual_review_tasks`
Operational maker-checker tasks for borderline scores (600–699).

### 3.4 `marketplace_listings`
Published manual marketplace opportunities:
- `anonymized_borrower_code`: Format `BL-XXXX`.
- `target_principal_paise`: Total funding target.
- `funded_principal_paise`: Current committed capital.
- `remaining_principal_paise`: Unfunded capacity.
- `status`: `ACTIVE`, `FUNDING_IN_PROGRESS`, `PAUSED`, `FULLY_FUNDED`, `CLOSED`.
- `expires_at`: 30-day listing lifespan.

### 3.5 `listing_state_history`
Immutable state transition ledger documenting every lifecycle change.

### 3.6 `lender_consent_records`
Cryptographic affirmative consent audit trail recording UUID, SHA-256 KFS digest, IP address, and User-Agent.

### 3.7 `in_app_notifications`
Asynchronous participant notification queue.
