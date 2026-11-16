# Phase 6 Known Limitations & Operational Boundaries

## 1. Environment & Operational Boundaries

All Phase 6 implementations are production-architected but operate strictly within the **Sandbox Development Environment**:

1. **Simulated Money Movement:** Repayments and disbursements are routed through the simulated ICICI Trustee Escrow provider adapter. No live banking APIs, NPCI eNACH rails, or real bank balances are debited or credited.
2. **Fail-Closed Financial Execution Gates:** The safety gate `FINANCIAL_ENVIRONMENT=sandbox` is hard-coded to reject live transactions. Enabling live processing requires setting explicit production environment flags and configuring live trustee credentials.
3. **Simulated Credit Bureau Reporting:** Delinquency history snapshots and NPA proxy flags are recorded in `delinquency_history` and staged in the transactional outbox; live SFTP upload of monthly bureau data files (TUDF format) to TransUnion CIBIL, Experian, or CRIF High Mark is not enabled.
4. **Embedded Database Engine:** The local development environment uses embedded PostgreSQL 16 WebAssembly (PGlite). Production deployments must target an enterprise high-availability cluster (e.g., AWS Aurora PostgreSQL or Google Cloud SQL).
5. **No Algorithmic Pooling (Strict Model A):** The platform maintains zero algorithmic fund pooling, auto-invest sweeps, or platform liquidity facilities. Every investment requires explicit, affirmative lender selection of specific borrower listings.
