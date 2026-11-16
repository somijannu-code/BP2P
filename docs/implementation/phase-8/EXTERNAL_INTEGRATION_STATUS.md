# EXTERNAL INTEGRATION STATUS & TRUTH-IN-ADVERTISING MATRIX

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Compliance Invariant:** Strict Truth-in-Advertising (Zero False Claims of Live Bank Connection)

---

## 1. Executive Summary

Fintech systems frequently interact with external statutory registries, payment switches, credit bureaus, and banking gateways. In a development testbed, conflating simulated local stubs with genuine live production connections is a severe regulatory and architectural hazard.

This document presents the **Truth-in-Advertising Matrix** for all eight external integrations within the LenDenClub platform, documenting current operational status, simulation fidelity, fail-closed barriers, and mandatory criteria for live cutover.

---

## 2. Comprehensive Provider Integration Matrix (All 8 Providers)

| # | Integration Domain | Target Production Provider | Current Implementation Status | Simulation Mode & Fidelity | Fail-Closed Barrier Status | Live Cutover Requirements |
|---|---|---|---|---|---|---|
| **1** | PAN Checksum & Identity | NSDL / Protean eGov / ITD | **Local Deterministic Simulator** | Regex checksum validation + 98% fuzzy name match against declared KYC name | **FAIL-CLOSED** (Sandbox only) | Production Protean API keys, corporate digital signature certificate (DSC) |
| **2** | Bank Account Penny-Drop | NPCI IMPS / RazorpayX / Cashfree | **Local Deterministic Simulator** | Simulates 100 paise credit + returns masked account holder name and match score | **FAIL-CLOSED** (Sandbox only) | Live institutional merchant account, NPCI penny-drop webhook endpoint |
| **3** | Digital KYC & Registry | CERSAI CKYC / Digilocker | **Local Deterministic Simulator** | Simulates 14-digit CKYC search and verified demographic XML ingestion | **FAIL-CLOSED** (Sandbox only) | CERSAI institutional membership, SFTP key exchange, RSA encryption |
| **4** | Credit Bureau & History | TransUnion CIBIL / Experian | **Local Deterministic Simulator** | Evaluates declared debts, generates 780 CIBIL score, tradelines, and FOIR | **FAIL-CLOSED** (Sandbox only) | CICRA regulatory license, commercial bureau API credentials, IP whitelisting |
| **5** | Aadhaar Offline Verification | UIDAI / Digilocker e-Sign | **Local Deterministic Simulator** | Validates masked 4-digit Aadhaar UID and OTP simulation | **FAIL-CLOSED** (Sandbox only) | UIDAI AUA/KUA sub-license or authorized Digilocker gateway provider |
| **6** | Dual Escrow Banking Rails | ICICI Bank Trustee Escrow | **In-Memory Dual Escrow Simulator** | Simulates separate Collection and Disbursement escrow accounts | **FAIL-CLOSED** (Blocked by `RegulatoryExecutionGate`) | Formal Tripartite Trustee Agreement, ICICI CMS API integration, SFTP e-Collection |
| **7** | Core Banking Accounting | Apache Fineract 1.10 GL | **Integrated Local GL Engine** | Full balanced double-entry accounting modeled on Fineract 1.10 GL schemas | **ACTIVE IN-PROCESS** (Internal Engine) | Multi-node Fineract server deployment, database replication, GL outbox listener |
| **8** | RBI Regulatory Reporting | RBI ORFS / CIMS Gateway | **Local XBRL / JSON Export Stub** | Generates compliant data structures for P2P quarterly returns | **STUB / AUDIT EXPORT** | Formal RBI NBFC-P2P Certificate of Registration, RBI CIMS portal access |

---

## 3. Detailed Provider Technical Profiles

### 3.1 NSDL / Protean PAN Verification
- **Current Behavior:** Verifies 10-character alphanumeric PAN format (`[A-Z]{5}[0-9]{4}[A-Z]`). Enforces 4th character identity rules (`P` for Individual, `C` for Company). Executes Levenshtein distance string similarity between declared name and simulated PAN database name.
- **Fail-Closed Gate:** External HTTP calls are disabled. No unvetted network requests are made.

### 3.2 NPCI IMPS Penny-Drop Bank Account Verification
- **Current Behavior:** Inspects bank account number length (9–18 digits) and IFSC structure (`^[A-Z]{4}0[A-Z0-9]{6}$`). Returns deterministic penny-drop status (`MATCHED`) and verifies name match score (>= 70% threshold).
- **Safety Boundary:** No real 1 INR currency is transmitted or debited from any external bank account.

### 3.3 Credit Information Companies (CIC) Bureau Pull
- **Current Behavior:** Ingests applicant declared debt, combines with simulated historical repayment track record, and assigns an algorithmic bureau score between 300 and 900.
- **Underwriting Integration:** The bureau score feeds directly into `UnderwritingEngine` to enforce risk tier cutoffs (Grade A+: 750+, Grade A: 700-749, Grade B: 650-699, Grade C / Reject: < 650).

### 3.4 ICICI Trustee Escrow & Dual Escrow Banking Rails
- **Current Behavior:** Implements the two-tier escrow architecture mandated by RBI P2P directions:
  - Account 1: Borrower Repayment Collection Escrow.
  - Account 2: Lender Disbursement & Payout Escrow.
- **Safety Gate:** `FinancialExecutionGate.assertOperationAllowed(operation)`:
  - `LIVE_ESCROW_ENABLED = false`
  - `isCompletelyLocked = true`
- **Integrity Rule:** In all UI consoles and reports, the platform displays:
  > *"Development Architecture Testbed • Sandbox Simulation (Dual Escrow Adapter)"*

### 3.5 Apache Fineract 1.10 General Ledger Engine
- **Current Behavior:** Operates within the application database using strict balanced double-entry accounting. Maintains chart of accounts, journal entries, journal lines, and trial balance generation.
- **Outbox Pattern:** Implements an idempotent outbox queue table (`fineract_outbox_events`) to decouple domain state transitions from general ledger journal postings.

---

## 4. Cutover Readiness Checklist for Production Deployment

Before transitioning any provider from Sandbox to Live:
- [ ] Receive formal RBI Certificate of Registration as NBFC-P2P.
- [ ] Execute Tripartite Trustee Agreement with ICICI Bank Trusteeship Services.
- [ ] Complete NPCI / Payment Aggregator commercial onboarding.
- [ ] Execute CICRA member agreements with CIBIL and Experian.
- [ ] Underwrite production penetration testing and CERT-In security audit.
- [ ] Flip `RegulatoryExecutionGate.isRbiRegistrationGranted` to `true` via signed production configuration key.
