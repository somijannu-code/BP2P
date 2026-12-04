# PHASE 45 — REGULATORY & FINANCIAL EVIDENCE REGISTER

Owner has stated that regulatory, legal, financial, and operational approvals are complete. Per Bankscart release governance, an owner statement does not substitute for documentary evidence; each requirement remains `MISSING_DOCUMENTARY_EVIDENCE` until the supporting record is attached and independently verified.

| # | Requirement | Evidence Received | Verification Status | Expiry / Validity | Remaining Action |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | RBI NBFC-P2P Certificate of Registration (CoR) | None attached (owner verbal confirmation only) | `MISSING_DOCUMENTARY_EVIDENCE` | Per RBI CoR terms | Attach RBI CoR & verify entity/scope; legal review |
| 2 | Minimum ₹2 Crore Net Owned Fund (NOF) | None attached | `MISSING_DOCUMENTARY_EVIDENCE` | Annual / semi-annual CA cert | Attach signed CA NOF certificate |
| 3 | Dual Escrow Banking Arrangements (ICICI Trustee Services Ltd / approved bank) | None attached (simulated in sandbox) | `MISSING_DOCUMENTARY_EVIDENCE` | Per trustee agreement | Attach executed escrow agreements & live credentials |
| 4 | eNACH Provider Agreement & Authorization | None attached (simulated in sandbox) | `MISSING_DOCUMENTARY_EVIDENCE` | Annual NPCI recertification | Attach sponsor-bank / NPCI API sign-off |
| 5 | eSign Provider Agreement & Compliance Evidence | None attached (simulated in sandbox) | `MISSING_DOCUMENTARY_EVIDENCE` | Annual ASP/CCA audit | Attach licensed ASP agreement & compliance cert |
| 6 | Apache Fineract Core GL & Chart of Accounts | None attached (`FINERACT_API_URL` unset) | `MISSING_DOCUMENTARY_EVIDENCE` | Continuous reconciliation | Provision isolated prod Fineract & attach COA sign-off |
| 7 | Lending, Borrower & Lender Agreements | Draft templates in codebase (Phase 25) | `LEGAL_REVIEW_PENDING` | Per legal sign-off | Attach final legal-approved executed templates |
| 8 | KYC / AML Policies & Operational Evidence | Code-level policy engine (`PROVISIONAL` status in DB) | `PROVISIONAL_INTERNAL_POLICY` | Board approval required | Attach Board-approved KYC/AML policy |
| 9 | Grievance Redressal & Nodal Officer Details | Placeholder config (`PENDING_BOARD_APPOINTMENT`) | `MISSING_DOCUMENTARY_EVIDENCE` | Ongoing SLA (30d / 48h) | Appoint Principal GRO & update `grievance_governance_config` |
| 10 | Privacy Policy, Data Retention, Consent & InfoSec Policies | DPDP schema (Migration 038) implemented | `LEGAL_REVIEW_PENDING` | Annual InfoSec/DPDP review | Attach Board-approved DPDP & InfoSec policies |
| 11 | Audit Trails & Regulatory Reporting | Immutable audit tables implemented (Migrations 018, 030, 036) | `TECHNICAL_CONTROLS_VERIFIED` | Continuous | Attach compliance reporting schedule sign-off |
| 12 | Business Continuity & Disaster Recovery Evidence | Local staging backups verified; off-box S3 DR unconfigured | `MISSING_OFFSITE_DR_EVIDENCE` | Quarterly DR drill | Complete S3 encrypted backup & isolated restore test |
