# Indian P2P Lending Platform — Engineering Rules & Agent Guidelines

## 1. Domain Authority & Purpose

This project is an **Indian Peer-to-Peer (P2P) Lending Platform**, subject to the regulatory oversight of the **Reserve Bank of India (RBI)** under the **Master Directions – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2017 (as amended/updated 2025)**. It is **not** a generic loan management or retail banking application.

Every agent, engineer, and process operating within this codebase must adhere strictly to these permanent engineering rules.

---

## 2. Core Regulatory & Architectural Mandates

1. **Indian P2P Regulatory Scope:** Build strictly within the boundaries of an Indian NBFC-P2P. Do not implement generic microfinance or payday lending models that contravene RBI directives.
2. **RBI NBFC-P2P Compliance (2025 Directions):** Comply with all statutory requirements including participant verification, information security, grievance redressal, and fair practices code.
3. **No Customer-Held Platform Wallets:** The platform must **never** store customer funds in proprietary or closed-loop digital wallets. 
4. **No Guaranteed Returns or Principal Protection:** Never promise, advertise, display, or model guaranteed returns, capital protection, or guaranteed liquidity. All lending involves risk born solely by lenders.
5. **Enforce Unsecured P2P Mandates:** All P2P personal and business loans must remain unsecured as mandated by RBI directions; do not model collateralized lending workflows.
6. **No Lending on Own Book:** The platform must **never** lend from its own balance sheet, provide credit guarantees, or take on credit risk.
7. **Strict Exposure Caps:**
   - Aggregate lending limit: Maximum **₹50,00,000** across all P2P platforms per lender.
   - Single borrower exposure limit: Maximum **₹50,000** by an individual lender to a single borrower across all tenures.
   - Aggregate borrowing limit: Maximum **₹10,00,000** across all P2P platforms per borrower.
   - Maximum tenure: **36 months**.
8. **Individual Loan Contracts & Borrower Approval:** Require explicit loan contracts executed between each individual lender and borrower (or their legally bound fractional participation agreements) with digitally signed Key Fact Statements (KFS).
9. **Trustee Escrow Fund Movement:** All monetary transactions must pass strictly through a dual-escrow bank mechanism operated by an independent Bank Trustee (e.g., ICICI Trustee Services Limited):
   - Escrow 1: Funds received from lenders pending disbursement.
   - Escrow 2: Funds collected from borrowers pending remittance to lenders.
10. **Authoritative Operational Database:** **PostgreSQL** is the authoritative operational ledger and persistent relational database, replacing local file-based SQLite prototypes for production architecture.

---

## 3. Financial Engineering, Ledger & Math Invariants

11. **Zero Floating-Point Arithmetic for Money:** Never use JavaScript `Number`, IEEE-754 floating-point, or SQLite REAL for monetary storage or calculation. Use integer minor units (paise) or precise arbitrary-precision decimal libraries (`decimal.js` / `bignumber.js` / SQL `NUMERIC(18, 4)`).
12. **Explicit Currency Handling:** Store currency code explicitly (`INR`) with ISO 4217 minor unit conversions.
13. **Immutability of Financial Journal Entries:** Never edit, update (`UPDATE`), or delete (`DELETE`) posted financial ledger entries or transactions.
14. **Compensating Journal Entries for Reversals:** All adjustments, refunds, chargebacks, and corrections must be recorded as new offsetting credit/debit compensating entries with full audit lineage.
15. **Strict Idempotency:** Every financial operation, payment gateway webhook, and repayment processing endpoint must require and enforce an `Idempotency-Key` to prevent duplicate ledger postings.
16. **Authenticated & Validated Financial Webhooks:** All incoming payment and mandate webhooks (UPI, eNACH, payment gateway) must be cryptographically verified using HMAC signatures before processing.
17. **Independent Payment Confirmation:** Never mark a payment or deposit as `COMPLETED` based solely on a frontend redirect. Require out-of-band webhook confirmation or authoritative polling against the gateway/escrow bank API.

---

## 4. Security, Data Privacy & Synthetic Fixtures

18. **Zero Hardcoded Credentials:** Never hardcode API keys, private keys, database passwords, webhook secrets, or environment secrets in source code, tests, or documentation.
19. **Synthetic Test Data Only:** Development fixtures and automated tests must **never** contain real customer PAN, Aadhaar, bank account numbers, IFSC codes, salary slips, or credit bureau reports. Use synthetic, format-compliant mock data only.
20. **Zero External Exfiltration of Customer PII:** Never send real customer financial, KYC, or transactional data to external AI model endpoints or cloud code review tools.
21. **Security & Auditability:** All endpoints must maintain comprehensive structured audit logging (actor, timestamp, IP, action, resource, outcome).

---

## 5. Development Workflow & Verification Standards

22. **Human Production Gate:** Never deploy to production environments without explicit human sign-off and approval.
23. **Automated Test Coverage:** Every domain feature, loan calculation, and matching algorithm must be accompanied by automated unit and integration tests.
24. **Evidence-Based Completion:** A feature is not complete simply because a user interface exists. Completion requires verified backend integration, ledger integrity, schema alignment, and automated regression passes.
25. **No Convenience Compromises:** Never compromise regulatory, escrow, or double-entry accounting integrity for frontend convenience or simplified mockups.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
