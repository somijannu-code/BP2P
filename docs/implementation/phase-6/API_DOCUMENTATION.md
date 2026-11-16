# Phase 6 Servicing API Documentation

## 1. Servicing Accounts Endpoints

### 1.1 List Servicing Accounts
- **Endpoint:** `GET /api/v1/servicing/loans`
- **Query Parameters:**
  - `status` (string, optional): Filter by lifecycle status (`ACTIVE`, `OVERDUE`, `DELINQUENT`, `SETTLED`, `CLOSED`)
  - `dpd_bucket` (string, optional): Filter by bucket (`CURRENT`, `SMA_0`, `SMA_1`, `SMA_2`, `NPA_PROXY`)
  - `borrower_id` (number, optional): Filter by borrower ID
- **Response Example (200 OK):**
```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "loan_id": 88001,
      "account_number": "LDC-SRV-88001-123456",
      "status": "ACTIVE",
      "current_principal_outstanding_paise": "5000000",
      "current_interest_outstanding_paise": "0",
      "total_principal_paid_paise": "0",
      "total_interest_paid_paise": "0",
      "current_dpd": 0,
      "dpd_bucket": "CURRENT",
      "next_installment_due_date": "2026-12-01",
      "next_installment_amount_paise": "444244",
      "borrower_name": "Verified Borrower"
    }
  ]
}
```

---

### 1.2 Get Loan Servicing Account Details
- **Endpoint:** `GET /api/v1/servicing/loans/[id]`
- **Response Example (200 OK):**
```json
{
  "success": true,
  "data": {
    "servicingAccount": { ... },
    "repaymentSchedule": [ ... ],
    "allocations": [ ... ],
    "delinquencyHistory": [ ... ],
    "events": [ ... ],
    "closureCertificate": null
  }
}
```

---

## 2. Repayment & Waterfall Allocations

### 2.1 Allocate Repayment
- **Endpoint:** `POST /api/v1/servicing/loans/[id]/repayments`
- **Request Body:**
```json
{
  "amountPaise": 444244,
  "chargesPaise": 0,
  "transactionId": "TXN_UPI_1234567890",
  "actorId": "BORROWER_PORTAL"
}
```
- **Response Example (200 OK):**
```json
{
  "success": true,
  "message": "Repayment successfully allocated according to waterfall rules",
  "data": {
    "allocation": {
      "allocation_uuid": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      "payment_amount_paise": "444244",
      "allocated_charges_paise": "0",
      "allocated_interest_paise": "50000",
      "allocated_principal_paise": "394244",
      "unallocated_remainder_paise": "0",
      "balance_after_paise": "4605756"
    },
    "isInstallmentFullyPaid": true,
    "lenderPayoutsCount": 2
  }
}
```

---

## 3. Settlement & Closure Endpoints

### 3.1 Prepayment & Settlement Operations
- **Endpoint:** `POST /api/v1/servicing/loans/[id]/settlement`
- **Actions:**
  - `GENERATE_QUOTE`:
    ```json
    { "action": "GENERATE_QUOTE", "waiverPaise": 50000 }
    ```
  - `EXECUTE_SETTLEMENT`:
    ```json
    {
      "action": "EXECUTE_SETTLEMENT",
      "quoteUuid": "quote_uuid_here",
      "paymentAmountPaise": 5280928,
      "transactionId": "TXN_SETTLE_12345"
    }
    ```

### 3.2 Execute Loan Closure & Issue NOC
- **Endpoint:** `POST /api/v1/servicing/loans/[id]/close`
- **Request Body:**
```json
{
  "closureType": "NORMAL_MATURITY",
  "closedByUserId": "OPERATIONS_ADMIN"
}
```
- **Response Example (200 OK):**
```json
{
  "success": true,
  "message": "Loan successfully closed and No-Objection Certificate issued",
  "data": {
    "loan_id": 88005,
    "closure_type": "NORMAL_MATURITY",
    "certificate_hash": "4a7f29b6e828d15a9e3a73c09f3e9b11267b2d5a3c9b74e8912e604fbc812a45",
    "noc_document_json": {
      "certificate_id": "NOC-LDC-SRV-88005-M3A79X",
      "issuer": "LenDenClub NBFC-P2P Platform",
      "closed_date": "2026-11-16"
    }
  }
}
```

---

## 4. Collections & Reconciliation Endpoints

### 4.1 List Collections Cases
- **Endpoint:** `GET /api/v1/servicing/collections`
- **Query Parameters:** `status`, `priority`, `officer_id`, `case_id`

### 4.2 Record Collections Action / PTP
- **Endpoint:** `POST /api/v1/servicing/collections`
- **Action Types:** `RECORD_ACTION`, `RECORD_PTP`, `ASSIGN_OFFICER`, `RESOLVE`

### 4.3 Trigger 5-Way Financial Reconciliation
- **Endpoint:** `POST /api/v1/servicing/reconciliation`
- **Request Body:** `{ "reconciliationDate": "2026-11-16" }`
- **Response Example (200 OK):**
```json
{
  "success": true,
  "message": "5-Way Servicing Reconciliation balanced successfully",
  "data": {
    "batch_uuid": "batch_uuid_here",
    "reconciliation_date": "2026-11-16",
    "is_5way_balanced": true,
    "discrepancy_count": 0,
    "status": "BALANCED"
  }
}
```
