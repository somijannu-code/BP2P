# User Acceptance Criteria & BDD Test Scenarios

**Document Reference:** `docs/product-spec/phase-2/USER_ACCEPTANCE_CRITERIA.md`  
**Classification:** Quality Assurance, Test Engineering & Verification Baseline  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Format:** Behavior-Driven Development (BDD / Gherkin Syntax)  

---

## 1. Quality Assurance Architecture

Every core capability defined in the Product Requirements Document must satisfy verifiable, executable acceptance criteria. These Gherkin scenarios form the foundation of automated integration and regression suites in Phase 3–6.

---

## 2. Core Functional Acceptance Scenarios

### Scenario 1: Lender Investment Limit & CA Net Worth Check
```gherkin
Feature: Lender Exposure Cap Enforcement (RBI 2025 Master Directions)

  Scenario: Retail lender attempts investment under ₹10,00,000 threshold
    Given a registered lender "L101" with verified Aadhaar and PAN
    And "L101" has active platform investments of ₹8,00,000 (80,000,000 paise)
    When "L101" submits an investment allocation of ₹1,50,000 (15,000,000 paise)
    Then the platform accepts the allocation
    And the total platform exposure is updated to ₹9,50,000
    And the account status remains "ACTIVE"

  Scenario: Retail lender crosses ₹10,00,000 without CA Net Worth certificate
    Given a registered lender "L102" with active investments of ₹9,50,000
    And "L102" has not uploaded a verified CA Net Worth certificate
    When "L102" attempts an investment allocation of ₹1,00,000 (bringing total to ₹10,50,000)
    Then the API rejects the request with HTTP 403 Forbidden
    And returns error code "ERR_CA_CERTIFICATE_MANDATORY"
    And the user is prompted: "Investments exceeding ₹10 Lakhs require a certified CA Net Worth Certificate of ₹50 Lakhs or more."

  Scenario: High Net Worth lender with verified CA certificate hits ₹50,00,000 statutory cap
    Given a lender "L103" with an approved CA certificate verifying Net Worth > ₹50,00,000
    And "L103" has active platform investments of ₹49,50,000
    When "L103" attempts an investment allocation of ₹1,00,000 (bringing total to ₹50,50,000)
    Then the API rejects the request with HTTP 422 Unprocessable Entity
    And returns error code "ERR_STATUTORY_MAX_LENDER_EXPOSURE_EXCEEDED"
    And zero funds are locked or debited
```

---

### Scenario 2: Single Borrower Exposure Cap (₹50,000 Limit)
```gherkin
Feature: Single Borrower Concentration Limit

  Scenario: Lender attempts to invest more than ₹50,000 into a single loan
    Given an approved borrower loan "LN-501" of ₹2,00,000 in the marketplace
    And a verified lender "L201" with unallocated Escrow 1 balance of ₹1,00,000
    When "L201" submits an individual investment slice of ₹60,000 (6,000,000 paise) for "LN-501"
    Then the input validation rejects the transaction
    And returns error code "ERR_SINGLE_BORROWER_LIMIT_EXCEEDED"
    And displays message: "Maximum permissible investment by a single lender into one borrower is ₹50,000."

  Scenario: Lender allocates exactly ₹50,000 into a single loan
    Given an approved borrower loan "LN-502" of ₹2,00,000
    And lender "L201" with zero existing exposure to borrower "LN-502"
    When "L201" allocates exactly ₹50,000 (5,000,000 paise)
    Then the allocation is recorded with status "PENDING_ESIGN"
    And the loan's funded amount increases by ₹50,000
```

---

### Scenario 3: Individual Lender Affirmative Consent
```gherkin
Feature: Prohibition of Blind Auto-Invest & Mandatory Individual Approval

  Scenario: Recommendation engine generates diversification basket
    Given a lender "L301" who requests a diversified ₹20,000 allocation
    When the matching engine generates a basket of 20 loans at ₹1,000 each
    Then the platform renders a detailed review screen showing:
      | Field | Value |
      | Anonymized Borrower ID | e.g. #BL-8812 |
      | Platform Risk Grade | Grade A or Grade B |
      | Loan Purpose | e.g. Education / Medical |
      | Annual Percentage Rate (APR) | Exact % p.a. |
      | Slice Amount | ₹1,000 |
    And NO funds are moved from Escrow 1
    And NO contract is executed until "L301" clicks "Approve & Allocate"
```

---

### Scenario 4: Cooling-Off Period & Atomic Disbursement
```gherkin
Feature: Statutory Cooling-Off & Escrow 1 Disbursement

  Scenario: Loan achieves 100% funding and enters cooling-off
    Given a borrower loan "LN-601" of ₹1,00,000 with 100% lender slice commitments
    And all multiparty contracts are digitally signed via Aadhaar eSign
    When the loan enters state "COOLING_OFF"
    Then the disbursement timer is initialized for exactly 72 hours (3 calendar days)
    And no API call is dispatched to the Bank Trustee during this window

  Scenario: Borrower exercises cooling-off right within 72 hours
    Given loan "LN-601" is in state "COOLING_OFF" at hour 40
    When the borrower clicks "Cancel Loan Request"
    Then the loan transitions to state "CANCELLED_COOLING_OFF"
    And all committed lender tranches are restored to unallocated status in Escrow 1
    And zero cancellation charges or fees are levied on the borrower

  Scenario: Cooling-off expires without cancellation
    Given loan "LN-601" is in state "COOLING_OFF"
    When the 72-hour timer completes
    Then the P2P Gateway dispatches an atomic instruction to the Bank Trustee:
      | Instruction | Target | Amount |
      | Disburse Principal | Borrower Verified Bank Account | Net Disbursement Amount |
      | Disburse Fee | Platform Operating Account | Upfront Processing Fee |
    And upon receipt of bank UTR, loan transitions to "ACTIVE"
```

---

### Scenario 5: Pro-Rata Repayment Waterfall in Escrow 2
```gherkin
Feature: Fractional Realization-Based Repayment Distribution

  Scenario: Borrower EMI clears into Escrow 2
    Given an active loan "LN-701" of ₹50,000 funded equally by Lender A (50%) and Lender B (50%)
    When borrower's eNACH mandate realizes a monthly installment of ₹2,500 (250,000 paise) in Escrow 2
    Then Apache Fineract posts double-entry journal entries:
      | Account | Debit (Paise) | Credit (Paise) |
      | Escrow 2 Asset (Bank) | 250000 | 0 |
      | Loan Principal Receivable | 0 | 185000 |
      | Loan Interest Income | 0 | 65000 |
    And the Gateway instructs Bank Trustee to distribute realized funds:
      | Recipient | Amount (Paise) | Destination |
      | Lender A | 123750 | Lender A Verified Bank Account |
      | Lender B | 123750 | Lender B Verified Bank Account |
      | Platform Operating | 2500 | Platform Management Fee |
    And the sum of payouts (123750 + 123750 + 2500) equals exactly 250,000 paise
```

---

### Scenario 6: T+1 Escrow 1 Aging Control
```gherkin
Feature: Return of Idle Escrow Funds (T+1 Bank Working Day Rule)

  Scenario: Unallocated lender deposit sits idle for more than 1 bank working day
    Given lender "L401" deposited ₹25,000 into Escrow 1 on Monday at 10:00 IST
    And "L401" did not allocate these funds to any approved borrower by Tuesday 18:00 IST
    When the automated Escrow Aging Daemon executes at Tuesday 18:05 IST
    Then the daemon flags transaction as "ESCROW_AGING_LIMIT_BREACH"
    And issues an automated refund instruction to Bank Trustee:
      | Target Account | Lender L401 Verified Bank Account |
      | Refund Amount | ₹25,000 (2,500,000 paise) |
    And notifies lender via SMS: "Unallocated escrow funds returned in compliance with RBI escrow aging directions."
```

---

### Scenario 7: Daily Three-Way Escrow Reconciliation Check
```gherkin
Feature: Automated Three-Way Financial Reconciliation

  Scenario: Daily reconciliation detects zero variance
    Given the daily reconciliation batch runs at 06:00 IST
    When Bank Trustee Escrow statement balance equals Gateway transaction sum
    And Gateway transaction sum equals Apache Fineract general ledger balance
    Then reconciliation status is recorded as "RECONCILED_BALANCED"
    And automated payment triggers remain active

  Scenario: Reconciliation detects unmapped variance (> ₹0.00)
    Given the daily reconciliation batch runs at 06:00 IST
    When Bank Escrow 1 balance is ₹50,00,250 and Fineract ledger balance is ₹50,00,000
    Then reconciliation status is flagged as "CRITICAL_VARIANCE_DETECTED"
    And system automatically suspends automated disbursement triggers
    And dispatches a SEV-0 emergency page to CFO, CTO, and Chief Auditor
```
