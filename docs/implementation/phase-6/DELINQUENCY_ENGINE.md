# Delinquency Engine & Days Past Due (DPD) Tracking Specification

## 1. Overview

The Delinquency Engine provides automated, calendar-accurate tracking of Days Past Due (DPD) and regulatory asset classification for all active loan accounts.

It runs daily as an end-of-day (EOD) batch process and can also be triggered in real-time upon loan events (such as installment due dates or payment receipts).

---

## 2. DPD Calculation Formula

DPD is computed strictly from the calendar due date of the **oldest unpaid or partially paid installment**:

$$\text{DPD} = \max\left(0, \left\lfloor \frac{\text{AsOfDate} - \text{Oldest Unpaid Due Date}}{86,400,000 \text{ ms}} \right\rfloor\right)$$

If an account has zero unpaid installments past their due date, $\text{DPD} = 0$.

---

## 3. Regulatory Delinquency Buckets

Accounts are categorized into standardized Indian operational and regulatory buckets:

| Bucket Code | DPD Range | Classification Category | Regulatory Severity | Platform Action |
|---|---|---|---|---|
| `CURRENT` | 0 Days | Performing Asset | Normal | Standard monthly autopay |
| `SMA_0` | 1 – 30 Days | Special Mention Account 0 | Early Warning | Automated SMS/Email reminder |
| `SMA_1` | 31 – 60 Days | Special Mention Account 1 | Moderate Risk | Collections case opened (MEDIUM priority) |
| `SMA_2` | 61 – 90 Days | Special Mention Account 2 | High Delinquency | Officer assigned, direct phone follow-up |
| `NPA_PROXY` | > 90 Days | Non-Performing Asset Proxy | Substandard / Default | Legal notice, recovery agency escalation |

> [!NOTE]
> P2P lending platforms act as financial intermediaries under RBI regulations; the platform does not assume balance sheet credit risk or offer default loss guarantees (DLG 2022). Delinquency metrics inform participating peer lenders directly.

---

## 4. Daily Batch Execution (`runDailyDelinquencyBatch`)

The daily delinquency batch executes according to the following idempotent lifecycle:

```
[SCHEDULED EOD TRIGGER]
           │
           ▼
Query all active servicing accounts (status NOT IN ('CLOSED', 'CANCELLED'))
           │
           ▼
For each loan:
  1. Fetch all unpaid installments where due_date <= AsOfDate
  2. Compute exact DPD against oldest unpaid installment
  3. Determine operational DPD bucket
  4. Aggregate total overdue principal, interest, and charges
  5. Upsert daily snapshot into delinquency_history
  6. Transition servicing status (ACTIVE -> OVERDUE -> DELINQUENT)
  7. If DPD == 0 and status == OVERDUE -> CURE to ACTIVE
  8. Synchronize legacy delinquency_cases table
           │
           ▼
Return DailyDelinquencyBatchSummary (evaluated count, delinquent count, total overdue volume)
```

---

## 5. Delinquency History Snapshot Schema

Daily snapshots are immutably recorded in `delinquency_history`:

```sql
CREATE TABLE delinquency_history (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(id),
    recalculated_date DATE NOT NULL,
    dpd INT NOT NULL CHECK (dpd >= 0),
    dpd_bucket VARCHAR(20) NOT NULL CHECK (dpd_bucket IN ('CURRENT', 'SMA_0', 'SMA_1', 'SMA_2', 'NPA_PROXY')),
    overdue_principal_paise BIGINT NOT NULL DEFAULT 0,
    overdue_interest_paise BIGINT NOT NULL DEFAULT 0,
    total_overdue_paise BIGINT NOT NULL DEFAULT 0,
    oldest_unpaid_due_date DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_loan_delinquency_date UNIQUE (loan_id, recalculated_date)
);
```

The unique constraint `uq_loan_delinquency_date` guarantees that re-running the delinquency batch on the same calendar day updates the existing snapshot idempotently rather than duplicating records.
