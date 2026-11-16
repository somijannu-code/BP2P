# Conceptual Domain Model Specification

**Document Reference:** `docs/architecture/phase-2/CONCEPTUAL_DOMAIN_MODEL.md`  
**Classification:** Domain-Driven Design (DDD) & Conceptual Data Architecture  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** Conceptual Entities, Relationships, and Domain Events; Zero SQL Migrations

---

## 1. Domain Model Overview & Bounded Contexts

The P2P lending domain is organized into six core Bounded Contexts:
1. **Identity & Participant Context:** Manages legal identity, Aadhaar/PAN KYC, bank validation, and consents.
2. **Underwriting & Credit Risk Context:** Manages bureau pulls, risk grading, affordability scoring, and adverse actions.
3. **Marketplace & Matching Context:** Manages loan listings, fractional allocations, and individual lender approvals.
4. **Loan Agreement & Contracting Context:** Manages KFS generation, multiparty contracts, and Aadhaar eSignatures.
5. **Fiduciary Escrow & Banking Context:** Manages Trustee Escrow 1 and Escrow 2 instructions, disbursements, and refunds.
6. **Core Accounting & Servicing Context:** Manages double-entry ledgers, repayment schedules, collections, and write-offs.

---

## 2. Entity-Relationship Conceptual Diagram

```mermaid
erDiagram
    PARTICIPANT ||--o| LENDER : "specializes as"
    PARTICIPANT ||--o| BORROWER : "specializes as"
    PARTICIPANT ||--o{ IDENTITY_RECORD : "possesses"
    PARTICIPANT ||--o{ BANK_ACCOUNT : "registers"
    PARTICIPANT ||--o{ CONSENT_RECORD : "grants"
    PARTICIPANT ||--o{ AUDIT_EVENT : "triggers"

    BORROWER ||--o{ LOAN_APPLICATION : "submits"
    BORROWER ||--o| CREDIT_PROFILE : "holds"
    LOAN_APPLICATION ||--o| RISK_DECISION : "evaluated by"
    LOAN_APPLICATION ||--o| LOAN_OFFER : "results in"
    LOAN_OFFER ||--o| LOAN_CONTRACT : "formalized in"

    LOAN_CONTRACT ||--o| LOAN : "activates"
    LOAN ||--o{ LOAN_MATCH : "funded by"
    LENDER ||--o{ LENDER_APPROVAL : "executes"
    LENDER_APPROVAL ||--|| LOAN_MATCH : "authorizes"

    LOAN ||--o{ REPAYMENT_SCHEDULE : "amortized via"
    LOAN ||--o{ REPAYMENT : "receives"
    REPAYMENT ||--o{ PAYMENT_ALLOCATION : "split into"
    PAYMENT_ALLOCATION ||--o| LENDER : "distributed to"

    LOAN ||--o{ DELINQUENCY_CASE : "tracked in"
    DELINQUENCY_CASE ||--o{ RECOVERY_CASE : "escalates to"

    ESCROW_INSTRUCTION ||--o{ ESCROW_TRANSACTION : "executes"
    ESCROW_TRANSACTION ||--o| JOURNAL_ENTRY : "mapped to"
    JOURNAL_ENTRY ||--|{ JOURNAL_LINE : "contains"
    JOURNAL_LINE }|--|| LEDGER_ACCOUNT : "debits/credits"

    RECONCILIATION_REPORT ||--o{ RECONCILIATION_BREAK : "identifies"
    PARTICIPANT ||--o{ GRIEVANCE : "lodges"
    REGULATORY_REPORT }|--o{ LOAN : "aggregates"
```

---

## 3. Core Conceptual Entities & Attributes

### 3.1 Participant & Identity Context
- **`Participant`:** Common base entity representing an onboarded Indian legal person (User ID, Mobile Number, Email, Account Status, Registered At).
- **`Lender`:** Extended participant entity (Active Invested Capital in Paise, Unallocated Escrow Float in Paise, P2P Investment Self-Declaration, CA Net Worth Certificate Status, Nominee Details).
- **`Borrower`:** Extended participant entity (Employment Type, Employer Name, Monthly Income in Paise, Current Address, Bureau Score Category).
- **`IdentityRecord`:** Verifiable identity artifacts (PAN Masked Hash, Digilocker XML Hash, Masked Aadhaar `XXXX-XXXX-1234`, UIDAI Reference Token).
- **`BankAccount`:** Verified destination/source accounts (Account Holder Name, Masked Account Number, IFSC, Verification Status, Penny-Drop Reference UTR).
- **`ConsentRecord`:** Explicit statutory consents (Purpose, Consent Text Version, Grant Timestamp, IP Address, Device Fingerprint, Digital Signature).

### 3.2 Underwriting & Origination Context
- **`LoanApplication`:** Applicant borrowing request (Requested Principal in Paise, Purpose, Requested Tenure in Months, Submission Timestamp, Workflow Status).
- **`CreditProfile`:** Synthesized financial health snapshot (Bureau Score, Bureau Pull Date, Tradeline Count, 36-Month DPD History, Verified Cash-Flow Surplus in Paise).
- **`RiskDecision`:** Deterministic scorecard result (Calculated Score, Assigned Risk Grade A–D, Calculated FOIR Ratio, Knock-Out Trigger Results, Adverse Action Reason Codes).
- **`LoanOffer`:** Approved borrowing parameters (Sanctioned Principal in Paise, Nominal Interest Rate, APR, Monthly EMI in Paise, Maximum Permissible Tenure).

### 3.3 Marketplace, Contracting & Matching Context
- **`LoanMatch`:** Fractional slice pairing a lender to a specific loan (Loan ID, Lender ID, Slice Amount in Paise, Assigned Risk Grade, Creation Timestamp).
- **`LenderApproval`:** Affirmative individual consent from lender (Lender ID, Loan ID, Slice Amount, Consent Timestamp, Signer IP, Contract Version).
- **`LoanContract`:** Multiparty legal instrument (Borrower ID, Lender IDs, Sanctioned Amount, Standard KFS Payload, Aadhaar OTP eSign Certificate Hashes, Storage URL).

### 3.4 Servicing & Collections Context
- **`Loan`:** Active post-disbursement debt obligation (Loan ID, Disbursed Principal in Paise, Balance Outstanding in Paise, Disbursed Date, Status `ACTIVE` / `NPA` / `CLOSED`).
- **`RepaymentSchedule`:** Month-by-month amortization schedule (Installment Number, Due Date, Principal Due in Paise, Interest Due in Paise, Status).
- **`Repayment`:** Inbound EMI installment clearing through Escrow 2 (Payment ID, Loan ID, Amount Realized in Paise, Bank UTR, Realized Timestamp).
- **`PaymentAllocation`:** Pro-rata distribution slice payable to participating lender (Repayment ID, Lender ID, Principal Share in Paise, Interest Share in Paise, Fee Share in Paise).
- **`DelinquencyCase`:** Default monitoring record (Loan ID, Current DPD, Classification `SMA-0` / `SMA-1` / `SMA-2` / `NPA`, Total Overdue in Paise).
- **`RecoveryCase`:** Legal and field recovery actions (Case ID, Loan ID, Assigned Agent ID, Notice Type Section 138 / Section 25, Call Disposition History).

### 3.5 Fiduciary Escrow & Double-Entry Accounting Context
- **`EscrowInstruction`:** Platform command sent to Bank Trustee (Instruction Type `DISBURSE` / `DISTRIBUTE` / `REFUND`, Source Escrow, Destination Account, Amount in Paise, Idempotency Key).
- **`EscrowTransaction`:** Bank-confirmed fund movement (Bank Reference UTR, Settled Timestamp, Realized Amount in Paise, Bank Fee).
- **`LedgerAccount`:** Apache Fineract Chart of Accounts node (Account Code 1001/1002/2001/4001, Name, Type `ASSET` / `LIABILITY` / `EQUITY` / `REVENUE` / `EXPENSE`).
- **`JournalEntry`:** Atomic financial transaction container (Entry ID, Transaction Date, Reference Event, Description, Posted Timestamp, Maker ID, Checker ID).
- **`JournalLine`:** Debit or credit leg within a journal entry (Entry ID, Account Code, Direction `DEBIT` / `CREDIT`, Amount in Paise).
- **`ReconciliationReport`:** Daily three-way audit summary (Reconciliation Date, Escrow 1 Variance in Paise, Escrow 2 Variance in Paise, Status `BALANCED` / `BREACH`).

### 3.6 Regulatory & Governance Context
- **`Grievance`:** Customer formal dispute ticket (Ticket ID, Complainant ID, Category, SLA Expiry Date, Escalation Tier, Resolution Summary).
- **`RegulatoryReport`:** Generated statutory extract (Report Type `SBR_BASE_LAYER` / `COSMOS_XML` / `TUDF_BUREAU`, Filing Quarter, Submission Status).
- **`AuditEvent`:** Immutable security and operational event log (Actor ID, Action, Target Entity, IP Address, Previous State Hash, New State Hash, Timestamp).

---

## 4. Key Domain Events

The system communicates between contexts via asynchronous domain events:
- `ParticipantKYCVerifiedEvent`
- `LoanApplicationSubmittedEvent`
- `UnderwritingCompletedEvent`
- `LoanApprovedForListingEvent`
- `LenderSliceCommittedEvent`
- `LoanFullyFundedEvent`
- `LoanContractSignedEvent`
- `CoolingOffExpiredEvent`
- `DisbursementExecutedEvent`
- `RepaymentRealizedInEscrow2Event`
- `ProRataPayoutExecutedEvent`
- `LoanClassifiedNPAEvent`
- `EscrowAgingLimitBreachedEvent`
- `ReconciliationDiscrepancyDetectedEvent`
