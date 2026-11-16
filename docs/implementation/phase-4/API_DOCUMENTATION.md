# Phase 4 REST API Specification
**Base URL:** `/api/v1`  
**Protocol:** HTTPS / JSON  
**Authentication & Context:** Session / Header-based (`x-user-id`, `x-admin-id`)  
**Monetary Standard:** All amounts in request/response bodies are in **integer paise** (`1 Rupee = 100 Paise`).

---

## 1. Borrower Application Endpoints

### 1.1 Create Draft Loan Application
- **Method:** `POST /api/v1/borrower/applications`
- **Request Body:**
  ```json
  {
    "borrowerId": "901",
    "requestedAmountPaise": 5000000,
    "tenureMonths": 12,
    "purpose": "Medical & Healthcare",
    "employmentType": "SALARIED",
    "monthlyIncomePaise": 7500000,
    "existingEmisPaise": 1500000,
    "cityTier": "TIER_1"
  }
  ```
- **Response (200 OK):**
  ```json
  {
    "success": true,
    "application": {
      "id": "1",
      "borrowerId": "901",
      "status": "DRAFT",
      "requestedAmountPaise": "5000000",
      "tenureMonths": 12,
      "purpose": "Medical & Healthcare",
      "createdAt": "2026-11-16T14:00:00Z"
    }
  }
  ```

### 1.2 Update Draft Application
- **Method:** `PATCH /api/v1/borrower/applications/{id}`
- **Request Body:** Any partial fields from Section 1.1 plus `bankAccount`, `bankIfsc`, `pan`, `aadhaarLast4`.
- **Response (200 OK):** Updated application record.

### 1.3 Submit Application for Underwriting
- **Method:** `POST /api/v1/borrower/applications/{id}/submit`
- **Request Body:** `{ "consentAccepted": true }`
- **Response (200 OK):**
  ```json
  {
    "success": true,
    "applicationId": "1",
    "newStatus": "APPROVED",
    "evaluation": {
      "score": 780,
      "riskGrade": "B",
      "recommendation": "APPROVE",
      "adverseReasons": []
    }
  }
  ```

---

## 2. Operations & Maker-Checker Endpoints

### 2.1 Fetch Review Tasks
- **Method:** `GET /api/v1/admin/tasks`
- **Response (200 OK):** Array of pending review tasks with applicant financials, score, and adverse warnings.

### 2.2 Resolve Review Task (Maker-Checker)
- **Method:** `POST /api/v1/admin/tasks/{id}`
- **Request Body:**
  ```json
  {
    "action": "APPROVE",
    "reviewerId": "ops_manager_01",
    "notes": "Bank statement and salary slip verified"
  }
  ```

### 2.3 Publish, Pause, or Resume Listing
- **Method:** `POST /api/v1/admin/marketplace/{id}`
- **Request Body:**
  ```json
  {
    "action": "PUBLISH",
    "adminId": "ops_manager_01",
    "borrowerCityTier": "TIER_1_METRO",
    "borrowerIndustry": "Technology",
    "borrowerIncomeBracket": "75k-100k"
  }
  ```

---

## 3. Marketplace & Lender Investment Endpoints

### 3.1 Fetch Active Marketplace Listings
- **Method:** `GET /api/v1/marketplace/listings?status=ACTIVE&riskGrade=B`
- **Response (200 OK):** Array of anonymized listing cards (`anonymizedBorrowerId: "BL-1901"`).

### 3.2 Fetch Listing Details & Disclosures
- **Method:** `GET /api/v1/marketplace/listings/{id}`
- **Response (200 OK):** Complete KFS breakdown, borrower risk grade, city tier, remaining capacity.

### 3.3 Preview Investment Returns
- **Method:** `POST /api/v1/lender/investments/preview`
- **Request Body:**
  ```json
  {
    "listingId": "1",
    "amountPaise": 3000000
  }
  ```
- **Response (200 OK):**
  ```json
  {
    "success": true,
    "preview": {
      "previewUuid": "c6a2e411-...",
      "slicePrincipalPaise": "3000000",
      "expectedMonthlyPayoutPaise": "269372",
      "totalExpectedInterestPaise": "232464",
      "targetAnnualYieldPercent": 14.0,
      "kfsHash": "sha256_...",
      "statutoryWarnings": ["..."]
    }
  }
  ```

### 3.4 Commit Investment with Affirmative Consent
- **Method:** `POST /api/v1/lender/investments/commit`
- **Request Body:**
  ```json
  {
    "previewUuid": "c6a2e411-...",
    "listingId": "1",
    "amountPaise": 3000000,
    "lenderId": "911",
    "consentGiven": true,
    "statutoryConsentAcknowledged": true
  }
  ```
- **Response (200 OK):**
  ```json
  {
    "success": true,
    "allocationId": "1",
    "remainingListingCapacityPaise": "2000000",
    "isListingFullyFunded": false,
    "consentUuid": "8e31a890-..."
  }
  ```
