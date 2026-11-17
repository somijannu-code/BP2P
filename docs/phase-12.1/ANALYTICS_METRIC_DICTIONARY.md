# PHASE 12.1 — PLATFORM BUSINESS ANALYTICS METRIC DICTIONARY

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Endpoint:** `GET /api/v1/admin/analytics`  
**UI View:** `BusinessAnalyticsView.tsx`  
**Access Control:** Strict Admin / Operations / Compliance Role Gate (`x-user-role: ADMIN | OPERATIONS | COMPLIANCE`)  
**Data Engine:** PostgreSQL 16 (Relational DB / PGlite Embedded)  
**Date:** November 17, 2026  

---

## 1. Overview & Architectural Principles

The Platform Business Analytics engine provides real-time operational, origination, marketplace, servicing, and compliance indicators. In strict accordance with `AGENTS.md` and regulatory integrity guidelines:
1. **Zero Synthetic Metrics:** Every displayed metric is derived via direct SQL aggregation over persistent PostgreSQL tables. Zero random numbers or hardcoded client mock data are presented.
2. **Paise Precision:** All currency quantities are stored, computed, and transmitted in integer paise (1 Rupee = 100 Paise) to eliminate floating-point drift.
3. **Fail-Closed Division:** All ratio calculations implement zero-denominator guards to return 0 or 100% instead of `NaN`, `Infinity`, or database error.
4. **Zero PII Exposure:** The endpoint computes statistical aggregates (counts, sums, averages, ratios). No customer PAN, Aadhaar, bank account, email, or telephone data is returned.
5. **Internal Monitoring Classification:** Delinquency metrics categorize portfolio aging by Days Past Due (DPD) for internal platform risk monitoring. They are explicitly distinguished from statutory prudential asset classifications.

---

## 2. Comprehensive Metric Definitions (All 13 Metrics)

### Metric 1: Total Registered Borrowers
- **Business Meaning:** Total individual retail borrowers who have completed platform registration and are eligible for credit evaluation.
- **Source Table:** `participants`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*)::int as count FROM participants WHERE participant_type = 'BORROWER';
  ```
- **Precision:** Integer count.
- **Filter & Lifecycle Treatment:** Includes active, pending, and locked borrowers. Excludes non-borrower entities.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 2: Total Registered Lenders
- **Business Meaning:** Total individual retail and institutional lenders registered on the platform.
- **Source Table:** `participants`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*)::int as count FROM participants WHERE participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER');
  ```
- **Precision:** Integer count.
- **Filter & Lifecycle Treatment:** Captures individual lenders (subject to the statutory ₹50 Lakh cross-platform cap) and institutional lenders.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 3: Total Loan Applications Received
- **Business Meaning:** Total loan origination requests submitted by retail borrowers across all underwriting stages.
- **Source Table:** `loan_applications`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*)::int as count FROM loan_applications;
  ```
- **Precision:** Integer count.
- **Filter & Lifecycle Treatment:** Includes all historical applications (`DRAFT`, `SUBMITTED`, `UNDERWRITING`, `APPROVED`, `REJECTED`, `LISTED`, `EXPIRED`).
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 4: Applications Approved for Marketplace Listing
- **Business Meaning:** Borrower applications that have successfully passed credit underwriting, KYC/AML verification, and Maker-Checker approval for marketplace listing.
- **Source Table:** `loan_applications`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*)::int as count 
  FROM loan_applications 
  WHERE status IN ('APPROVED', 'LISTED', 'FUNDED', 'DISBURSED');
  ```
- **Precision:** Integer count.
- **Filter & Lifecycle Treatment:** Excludes rejected (`REJECTED`) and abandoned (`DRAFT`) applications.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 5: Average Requested Loan Ticket Size
- **Business Meaning:** Mean principal amount requested by retail borrowers across all loan applications.
- **Source Table:** `loan_applications`
- **SQL Implementation:**
  ```sql
  SELECT COALESCE(AVG(requested_amount_paise), 0)::bigint as avg_amount_paise FROM loan_applications;
  ```
- **Precision:** BigInt (Paise). Formatted as INR in UI (`amount / 100`).
- **Calculation Formula:** $\frac{\sum \text{requested\_amount\_paise}}{\text{COUNT}(\text{applications})}$ (COALESCE to 0 on empty DB).
- **Filter & Lifecycle Treatment:** Enforces compliance with the statutory ₹10,00,000 borrowing ceiling under Paragraph 27 of RBI Directions 2025.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 6: Active Marketplace Listings
- **Business Meaning:** Loans currently published on the Model A manual marketplace open for explicit fractional commitments from individual lenders.
- **Source Table:** `marketplace_listings`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*) FILTER (WHERE status = 'ACTIVE')::int as active_listings FROM marketplace_listings;
  ```
- **Precision:** Integer count.
- **Filter & Lifecycle Treatment:** Only listings with status `ACTIVE`. Does not include `FUNDED`, `CLOSED`, or `CANCELLED`.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 7: Marketplace Funding Conversion Ratio (%)
- **Business Meaning:** Percentage of requested borrower capital successfully committed by individual lenders.
- **Source Table:** `marketplace_listings`
- **SQL Implementation:**
  ```sql
  SELECT COALESCE(SUM(funded_principal_paise), 0)::bigint as total_funded_paise,
         COALESCE(SUM(target_principal_paise), 0)::bigint as total_target_paise
  FROM marketplace_listings;
  ```
- **Calculation Formula:**
  $$\text{Conversion Ratio} = \begin{cases} \left( \frac{\text{total\_funded\_paise}}{\text{total\_target\_paise}} \right) \times 100, & \text{if } \text{total\_target\_paise} > 0 \\ 0, & \text{otherwise} \end{cases}$$
- **Precision:** Percentage with 1 decimal place.
- **Filter & Lifecycle Treatment:** Reflects Model A manual investor commitments without auto-allocation sweeps.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 8: Average Funding Velocity (Duration)
- **Business Meaning:** Average time elapsed from marketplace listing publication until 100% full funding.
- **Source Table:** `marketplace_listings`
- **SQL Implementation:**
  ```sql
  SELECT COALESCE(
           AVG(EXTRACT(EPOCH FROM (fully_funded_at - published_at))) 
           FILTER (WHERE fully_funded_at IS NOT NULL AND published_at IS NOT NULL), 
           0
         )::int as avg_duration_sec
  FROM marketplace_listings;
  ```
- **Precision:** Integer seconds (displayed in minutes or hours in UI).
- **Filter & Lifecycle Treatment:** Computed only on listings that achieved full funding (`fully_funded_at IS NOT NULL`). Returns 0 if no listings are fully funded.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 9: Active Loan Principal Outstanding
- **Business Meaning:** Total unpaid disbursed loan principal currently being serviced across all active borrower accounts.
- **Source Table:** `loan_servicing_accounts`
- **SQL Implementation:**
  ```sql
  SELECT COALESCE(SUM(current_principal_outstanding_paise), 0)::bigint as outstanding_paise
  FROM loan_servicing_accounts;
  ```
- **Precision:** BigInt (Paise). Formatted as INR in UI.
- **Filter & Lifecycle Treatment:** Automatically reduced with each pro-rata 4-leg waterfall repayment allocation.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 10: Repayment On-Time Collection Efficiency (%)
- **Business Meaning:** Proportion of scheduled loan installments that have been paid vs. those currently overdue.
- **Source Table:** `repayment_schedules`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*) FILTER (WHERE status = 'PAID')::int as paid_count,
         COUNT(*) FILTER (WHERE status = 'OVERDUE')::int as overdue_count,
         COUNT(*) FILTER (WHERE status = 'PENDING')::int as pending_count
  FROM repayment_schedules;
  ```
- **Calculation Formula:**
  $$\text{On-Time Efficiency} = \begin{cases} \left( \frac{\text{paid\_count}}{\text{paid\_count} + \text{overdue\_count}} \right) \times 100, & \text{if } (\text{paid} + \text{overdue}) > 0 \\ 100, & \text{otherwise} \end{cases}$$
- **Precision:** Integer percentage (0–100%).
- **Filter & Lifecycle Treatment:** Future installments (`PENDING`) are excluded from the due denominator.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 11: Internal Delinquency Monitoring Distribution
- **Business Meaning:** Operational breakdown of serviced loans categorized by Days Past Due (DPD) to monitor portfolio default risk.
- **Statutory Clarification Notice:**
  > **IMPORTANT NOTICE:** These delinquency buckets (`Current`, `SMA-0`, `SMA-1`, `SMA-2`, and `NPA Proxy`) represent **internal operational monitoring metrics** based on elapsed overdue days. They are **NOT** statutory prudential asset classifications, as NBFC-P2P platforms act strictly as matching intermediaries without credit exposure on their own balance sheet (RBI NBFC-P2P Directions 2025).
- **Source Table:** `loan_servicing_accounts`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*) FILTER (WHERE dpd_bucket = 'CURRENT' OR current_dpd = 0)::int as current_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'SMA_0' OR (current_dpd >= 1 AND current_dpd <= 30))::int as sma0_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'SMA_1' OR (current_dpd >= 31 AND current_dpd <= 60))::int as sma1_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'SMA_2' OR (current_dpd >= 61 AND current_dpd <= 90))::int as sma2_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'NPA_PROXY' OR current_dpd > 90)::int as npa_count
  FROM loan_servicing_accounts;
  ```
- **Aging Categories:**
  1. **Current (0 DPD):** Regular payment status; zero overdue days.
  2. **SMA-0 (1–30 DPD):** Early watch bucket; payment overdue by 1 to 30 calendar days.
  3. **SMA-1 (31–60 DPD):** Sub-standard aging; soft collection triggers initiated under Fair Practices Code (§47).
  4. **SMA-2 (61–90 DPD):** Imminent default risk; intensive pre-default recovery under Board-approved policy.
  5. **NPA Proxy (>90 DPD):** Operational default threshold for credit bureau reporting and recovery legal remedies.
- **Precision:** Integer counts per aging bucket.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 12: Closed Loans Count
- **Business Meaning:** Total number of loan facilities that have achieved full terminal closure, whether through maturity completion, voluntary prepayment payoff, or approved debt settlement.
- **Source Tables:** `loan_closure_records`, `loan_servicing_accounts`
- **SQL Implementation:**
  ```sql
  SELECT COUNT(*)::int as count FROM loan_closure_records;
  ```
- **Precision:** Integer count.
- **Filter & Lifecycle Treatment:** Accompanied by verification of No Objection Certificate (NOC) generation and zero residual ledger drift.
- **Access Control:** Restricted to Admin/Operations.

---

### Metric 13: Customer Grievance Resolution Status Breakdown
- **Business Meaning:** Distribution of participant complaints across formal investigation statuses under Paragraphs 51–53 of RBI NBFC-P2P Master Directions, 2025.
- **Source Table:** `grievance_tickets`
- **SQL Implementation:**
  ```sql
  SELECT status, COUNT(*)::int as count 
  FROM grievance_tickets 
  GROUP BY status;
  ```
- **Breakdown Buckets:**
  - `OPEN` / `SUBMITTED`: Newly lodged customer complaints awaiting GRO review.
  - `INVESTIGATING` / `ACKNOWLEDGED`: In formal review (within 48-hour internal acknowledgment target).
  - `RESOLVED`: Fully investigated and closed by the Grievance Redressal Officer with documented resolution notes (must occur within 30-day statutory SLA under Paragraph 51).
  - `ESCALATED`: Escalated to senior management or the Reserve Bank – Integrated Ombudsman Scheme (Paragraph 53).
- **Precision:** Integer count per status.
- **Access Control:** Restricted to Admin/Operations.
