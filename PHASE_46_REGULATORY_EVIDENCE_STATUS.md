# PHASE 46 — REGULATORY EVIDENCE STATUS & INTAKE CHECKLIST

Owner has stated that regulatory, legal, financial, and operational approvals are complete. Per Bankscart governance, documentary records must be attached and independently verified before any live financial capability can be authorized.

| # | Requirement | Documentary Evidence Received | Verification Status | Legal / Compliance Review Needed? |
| :- | :--- | :--- | :--- | :--- |
| 1 | RBI NBFC-P2P Certificate of Registration (CoR) | None attached | `MISSING_DOCUMENTARY_EVIDENCE` | Yes — verify entity name, CoR number, and scope |
| 2 | Minimum ₹2 Crore Net Owned Fund (NOF) | None attached | `MISSING_DOCUMENTARY_EVIDENCE` | Yes — CA certificate currency & RBI Para 13 compliance |
| 3 | Dual Escrow Banking Arrangements (ICICI Trustee Services Ltd / approved bank) | None attached | `MISSING_DOCUMENTARY_EVIDENCE` | Yes — executed trustee & escrow account agreements |
| 4 | eNACH & eSign Provider Documentation | None attached | `MISSING_DOCUMENTARY_EVIDENCE` | Yes — NPCI / ASP / CCA authorization |
| 5 | Apache Fineract Core GL & Chart of Accounts Sign-Off | None attached | `MISSING_DOCUMENTARY_EVIDENCE` | Finance & engineering reconciliation sign-off |
| 6 | Legal-Approved Participant Agreements | Draft templates only | `LEGAL_REVIEW_PENDING` | Yes — borrower & lender Model A agreements |
| 7 | Board-Approved KYC / AML Policies | Provisional policy in DB | `PROVISIONAL_INTERNAL_POLICY` | Yes — formal Board approval & effective date |
| 8 | Grievance Redressal & Nodal Officer Appointment | Placeholder config (`PENDING_BOARD_APPOINTMENT`) | `MISSING_DOCUMENTARY_EVIDENCE` | Yes — Principal GRO contact & RB-IOS 2021 applicability |
| 9 | DPDP & Information Security Policies | Schema implemented (Migration 038) | `LEGAL_REVIEW_PENDING` | Yes — Board-approved DPDP & InfoSec policy pack |
| 10 | Regulatory Reporting Sign-Off | Code-level CIC / RBI modules | `TECHNICAL_CONTROLS_VERIFIED` | Compliance sign-off on reporting cadence |
| 11 | Business Continuity & Disaster Recovery Evidence | Local staging backups only | `MISSING_OFFSITE_DR_EVIDENCE` | S3 encrypted backup + isolated restore DR test |
