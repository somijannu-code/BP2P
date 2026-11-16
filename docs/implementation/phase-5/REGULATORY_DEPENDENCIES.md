# Regulatory Source Register & Statutory Dependencies
**Project:** LenDenClub — Institutional Indian Peer-to-Peer Lending Platform  
**Phase:** 5 — Institutional Integrations, Escrow Architecture, eSign, Collections & Frontend Redesign  
**Standard:** Reserve Bank of India (NBFC-P2P Directions, 2017 as updated & Digital Lending Guidelines, 2022)

---

## 1. Authoritative Regulatory Source Register

| Source Title | Issuing Authority | Publication Date | Applicable Provision | Implementation Implication | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Master Directions – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2017** | Reserve Bank of India (RBI/DNBR/2017-18/54) | October 4, 2017 (as amended) | Section 5 (Scope of Activities) | The platform shall only act as an intermediary providing loan marketplace services; shall not raise deposits; shall not lend on its own; shall not provide credit enhancement or guarantee. | **VERIFIED & ENFORCED** |
| **RBI Master Directions – NBFC-P2P (Fund Transfer Mechanism)** | Reserve Bank of India | October 4, 2017 (as amended) | Section 9 (Fund Transfer Mechanism) | Fund transfer between participants shall strictly take place through dual escrow accounts maintained with a trustee-mandated bank (ICICI Trustee). Platform operator shall have zero unauthorized debit authority. | **VERIFIED & ENFORCED** |
| **RBI Master Directions – NBFC-P2P (Prudential Norms & Exposure Limits)** | Reserve Bank of India | December 23, 2019 amendment | Section 7 (Prudential Limits) | 1. Aggregate exposure of a lender across all P2P platforms $\le ₹50,00,000$ (with CA net worth certificate $> ₹10\text{L}$).<br>2. Single lender to single borrower limit $\le ₹50,000$.<br>3. Aggregate borrowing of a borrower across all P2P platforms $\le ₹50,000$.<br>4. Max tenure $\le 36$ months. | **VERIFIED & ENFORCED** |
| **Guidelines on Digital Lending** | Reserve Bank of India (RBI/2022-23/111) | September 2, 2022 | Section 3 (Disbursement & Repayment) | All loan disbursements and repayments shall be executed directly between the borrower's bank account and the escrow account without pass-through via third-party or platform pooling accounts. Standardized Key Fact Statement (KFS) is mandatory. | **VERIFIED & ENFORCED** |
| **Fair Practices Code for NBFCs** | Reserve Bank of India | Updated 2023 | Chapter V (Transparent Disclosures) | All charges, processing fees, reducing balance interest rates, and APR must be explicitly disclosed. Explainable adverse action reasons must be provided for credit rejections. | **VERIFIED & ENFORCED** |
| **UIDAI Aadhaar Act & Privacy Regulations** | Unique Identification Authority of India (UIDAI) | 2016 (amended 2019) | Section 29 (Protection of Information) | Core biometric information and unencrypted 12-digit Aadhaar numbers must never be collected or stored. Only last 4 digits or 16-digit Virtual ID (VID) may be retained. | **VERIFIED & ENFORCED** |
| **Information Technology Act, 2000** | Ministry of Electronics and IT (MeitY) | June 9, 2000 | Section 10A & Second Schedule | Digital contracts and electronic records are legally binding when executed with legally recognized digital signature certificates (eSign via NeSL / Aadhaar OTP). | **VERIFIED & ENFORCED** |
| **National Automated Clearing House (NACH) Procedural Guidelines** | National Payments Corporation of India (NPCI) | 2021 | eNACH / eMandate Rules | Electronic mandates must be authenticated via NetBanking or Debit Card. Exact mandate max amount, frequency, and validity period must be recorded. | **VERIFIED & ENFORCED** |

---

## 2. Unresolved Legal & Operational Decisions (Preserved from Phase 2)

The following operational and regulatory questions remain under formal institutional review and are preserved without premature implementation:

1. **Borrower Cooling-Off Period Operational Mechanics:**
   - Under RBI Digital Lending Guidelines, a cooling-off period must be provided during which the borrower can exit without penalty.
   - *Status:* In Phase 5, the state machine models `COOLING_OFF` between `FULLY_FUNDED` and `DISBURSED`. Formal sign-off on exact fee waiver vs processing fee refund policies is pending credit committee review.
2. **NBFC-P2P Certificate of Registration (CoR):**
   - The platform operates in sandbox/simulation mode in local development. Live production activation is contingent upon obtaining an active NBFC-P2P Certificate of Registration from the Department of Non-Banking Supervision, RBI.
3. **Escrow Bank Service Level Agreement (SLA):**
   - The integration architecture is modeled after the ICICI Trustee Services API and batch reconciliation protocol. Execution of production agreements and key exchange remains a prerequisite for Phase 6.
