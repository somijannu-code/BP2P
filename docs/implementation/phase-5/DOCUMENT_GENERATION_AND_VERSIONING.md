# Digital Loan Agreement Generation & Versioning

**Service Module:** `src/lib/esign/agreement.ts`  
**Template Identifier:** `AGR_TPL_P2P_2025_V1`  
**Security Digest:** Cryptographic SHA-256 Immutability  

---

## 1. Document Assembly Engine

The `LoanAgreementService.generateLoanAgreement(loanId)` engine dynamically queries approved loan parameters, borrower identification, and co-funding lender allocations to generate an institutional peer-to-peer loan agreement.

### Structured Elements Included:
1. **Party Demographics:**
   - Borrower: Verified Name, Masked PAN (`XXXXX1234X`), Aadhaar Reference (`XXXX-9012`), City Tier.
   - Lenders: Identified co-funding lender syndicate members and allocated principal shares.
   - Platform Facilitator: Innofin Solutions Private Limited (LenDenClub).
   - Trustee Escrow: ICICI Trusteeship Services Limited.
2. **Financial Terms & KFS Disclosures:**
   - Sanctioned Principal (in INR and 64-bit integer paise).
   - Tenure (months).
   - Annual Reducing Balance Interest Rate (BPS).
   - Annual Percentage Rate (APR BPS) including origination fee and GST.
   - Standard Equated Monthly Installment (EMI).
   - Platform Processing Fee (2% + 18% GST).
   - Net Disbursal Amount to Borrower.
3. **Statutory Disclosures:**
   - IT Act 2000 Section 10A electronic contract execution notice.
   - Uncollateralized peer-to-peer facilitation notice under RBI regulations.
   - Dual trustee escrow transfer covenant.
   - Credit bureau reporting covenant (CIBIL, Equifax, Experian, CRIF).

---

## 2. Template Versioning & Immutability

- Every agreement references an immutable template in `loan_agreement_templates`.
- When loan terms are updated or re-sanctioned, a new `document_version` integer increment is assigned.
- The compiled agreement payload is serialized with deterministic bigint-safe formatting, hashed with SHA-256, and stored in `loan_agreements.contract_data_json`.
- Modifying agreement parameters after `SENT_FOR_SIGNATURE` is strictly prohibited by database state constraints.
