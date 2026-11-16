# Known Limitations & Open Regulatory Decisions
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Phase 4 Scope Boundaries

Phase 4 successfully delivers borrower loan origination, credit underwriting, manual marketplace discovery, and affirmative consent commitments. The following capabilities are explicitly deferred to subsequent phases:

| Feature / Domain | Current Phase 4 Status | Target Implementation Phase |
| :--- | :--- | :---: |
| **Live Bank / Escrow API Integration** | Simulated in local ledger / subledger | Phase 5 |
| **Live TransUnion CIBIL Bureau XML** | Scorecard uses local borrower profile fixture | Phase 5 |
| **Live SMS / WhatsApp OTP Gateway** | In-app notification queue | Phase 5 |
| **DigiLocker / Aadhaar eKYC XML** | Prototype PAN & Aadhaar last 4 validation | Phase 5 |
| **Live eSign (NeSL / Aadhaar OTP eSign)** | Cryptographic SHA-256 consent trail | Phase 5 |
| **Secondary Market / Loan Trading** | Strictly prohibited under RBI norms | Prohibited |
| **Algorithmic Auto-Invest Sweeper** | Strictly disabled under Model A | Future Regulatory Review |

---

## 2. Open Regulatory Questions from Phase 2

1. **Cooling-Off Period Policy:**  
   Under RBI guidelines, borrowers may be afforded a cooling-off period (e.g. 3 days) during which they may cancel without penalty. Whether this applies before or after escrow release is slated for operational sign-off in Phase 5.

2. **NBFC-P2P Certificate of Registration (CoR):**  
   The platform is currently operating in an institutional local development environment simulating NBFC-P2P regulatory constraints. Production deployment will require an active RBI NBFC-P2P registration certificate.
