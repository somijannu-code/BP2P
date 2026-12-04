# PHASE 45 — FINANCIAL CAPABILITY ACTIVATION MATRIX

Every capability remains **LOCKED** (`FINANCIAL_ENVIRONMENT=sandbox`, `LIVE_*_ENABLED=false`). Each capability requires independent verification across all 7 columns before Phase 46 activation.

| Capability | Technical Readiness | Provider Readiness | Regulatory Evidence | UAT Evidence | Security Approval | Owner Authorization | Rollback Procedure |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Loan Origination | READY (sandbox) | N/A (internal) | `LEGAL_REVIEW_PENDING` | PASS (UAT-05) | Pending Prod Cutover | `NOT_AUTHORIZED` | Set feature/maintenance lock |
| Loan Approval (Underwriting) | READY (sandbox) | Bureau `NOT_INTEGRATED` | `PROVISIONAL_INTERNAL_POLICY` | PASS (UAT-04) | Pending Prod Cutover | `NOT_AUTHORIZED` | Revert underwriting approval gate |
| Lender Investment | READY (sandbox) | Escrow `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | PASS (UAT-05) | Pending Prod Cutover | `NOT_AUTHORIZED` | Disable marketplace commitment route |
| Disbursement (`LIVE_DISBURSEMENT_ENABLED`) | READY (gate-locked) | Escrow `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Set `LIVE_DISBURSEMENT_ENABLED=false` |
| Escrow Integration (`LIVE_ESCROW_ENABLED`) | READY (gate-locked) | `SIMULATED` (ICICI Trustee pending) | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Set `LIVE_ESCROW_ENABLED=false` |
| Repayment Collection (`LIVE_COLLECTIONS_ENABLED`) | READY (gate-locked) | `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Set `LIVE_COLLECTIONS_ENABLED=false` |
| eNACH Mandates | READY (gate-locked) | `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Disable eNACH live adapter |
| eSign (`LIVE_ESIGN_ENABLED`) | READY (gate-locked) | `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Set `LIVE_ESIGN_ENABLED=false` |
| Fineract Live Ledger (`LIVE_FINERACT_POSTING_ENABLED`) | READY (gate-locked) | `NOT_CONFIGURED` | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Set `LIVE_FINERACT_POSTING_ENABLED=false` |
| Refunds & Reversals | READY (sandbox) | Escrow `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | PASS (UAT-07) | Pending Prod Cutover | `NOT_AUTHORIZED` | Freeze reversal queue |
| Settlement & Reconciliation | READY (sandbox) | Escrow `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | PASS (UAT-07) | Pending Prod Cutover | `NOT_AUTHORIZED` | Halt settlement batch |
| Regulatory Reporting (`LIVE_REGULATORY_REPORTING_ENABLED`) | READY (gate-locked) | CIC / RBI `SIMULATED` | `MISSING_DOCUMENTARY_EVIDENCE` | Sandbox only | Pending Prod Cutover | `NOT_AUTHORIZED` | Set `LIVE_REGULATORY_REPORTING_ENABLED=false` |
