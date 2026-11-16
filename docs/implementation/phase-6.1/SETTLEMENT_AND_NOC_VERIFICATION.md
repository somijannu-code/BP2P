# LOAN SETTLEMENT & NO-OBJECTION CERTIFICATE (NOC) VERIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/servicing/settlement.ts` & Closure Records  
**Status:** **AUDITED, HARDENED & VERIFIED**  

---

## 1. Executive Summary & Remediation

During the Phase 6.1 independent audit, the settlement and loan closure subsystem was examined across three critical dimensions:
1. **Mathematical & Business Rule Integrity**: Payoff quote calculations, prepayment interest accrual, waiver bounds, quote expiration, and replay protection.
2. **Terminal Invariant Enforcement**: Strict validation that no loan or servicing account can enter `CLOSED` or `SETTLED` state while any outstanding principal balance exists.
3. **Legal Integrity of Closure Documents**: Remediation of misleading claims where an internal SHA-256 database digest was labeled as a *"Tamper-Proof Cryptographic Signature"* under the Information Technology Act, 2000.

---

## 2. Payoff Quote Mechanics & Prepayment Calculation

### Mathematical Formula
A borrower requesting early payoff or full settlement receives a formal settlement quote computed as:
$$\text{Payoff Amount} = P_{\text{outstanding}} + I_{\text{accrued}} + F_{\text{unpaid}} - W_{\text{approved}}$$

Where:
- $P_{\text{outstanding}}$: Outstanding principal balance in paise.
- $I_{\text{accrued}}$: Prorated interest accrued from the last installment date to the quote generation date.
- $F_{\text{unpaid}}$: Accrued late charges, bounce fees, and recovery costs.
- $W_{\text{approved}}$: Discretionary waiver granted by authorized Credit Committee or Operations Admin.

### Model A Waiver Ceiling Constraint
Under Model A, loans are funded exclusively by individual co-lenders. The platform **holds zero balance sheet principal and cannot unilaterally forgive or waive lender principal**:
$$\text{Constraint: } W_{\text{approved}} \le I_{\text{accrued}} + F_{\text{unpaid}}$$
Any attempt to approve a waiver exceeding interest and fees (which would impair lender principal) is strictly blocked by business logic:
```typescript
if (waiverPaise > accruedInterestPaise + unpaidChargesPaise) {
  throw new Error("Waiver Ceiling Breach: Cannot waive co-lender principal under Model A.");
}
```

### Quote Expiration & Replay Protection
1. **Validity Window**: Settlement quotes remain valid for exactly **7 calendar days** from issuance.
   $$\text{Expires At} = \text{Generated Timestamp} + (7 \times 86,400,000\text{ ms})$$
2. **Replay Protection**: When a quote is accepted and executed, its status is updated to `ACCEPTED` and immutably locked with `executed_at = NOW()`. Any secondary attempt to execute against the same quote ID throws:
   ```typescript
   if (quote.status === 'ACCEPTED' || quote.executed_at !== null) {
     throw new Error("Replay Attack Detected: Settlement quote has already been executed.");
   }
   if (new Date() > new Date(quote.valid_until)) {
     throw new Error("Expired Quote: Settlement quote has expired. A fresh quote must be generated.");
   }
   ```

---

## 3. Zero-Balance Closure Invariant

A fundamental financial safety invariant in loan servicing is that a loan record can never be closed or marked `NOC_ISSUED` if principal debt remains unpaid.

### Invariant Definition
$$\forall \text{ Loan } L, \quad \text{Status}(L) \in \{\text{CLOSED}, \text{SETTLED}\} \iff P_{\text{outstanding}}(L) = 0\text{ paise}$$

### Remediation & Database Gate
In `src/lib/servicing/settlement.ts`, `issueClosureCertificate` (and its alias `closeLoan`) verifies the invariant immediately prior to executing any state transition:

```typescript
const loan = await db.query(
  'SELECT outstanding_principal_paise, status FROM loans WHERE id = $1',
  [loanId]
);

if (loan.rows[0].outstanding_principal_paise > 0) {
  throw new Error(
    `Zero Balance Invariant Breach: Loan closure blocked when outstanding principal balance is > 0 paise ` +
    `(current: ${loan.rows[0].outstanding_principal_paise} paise).`
  );
}
```

### Verified Scenarios in Test Suite (`tests/phase6-1-remediation.test.ts`)
1. **Loan with ₹50,000 outstanding**: Attempted closure throws error matching `Zero Balance Invariant Breach: Loan closure blocked when outstanding principal balance is > 0 paise`. Status remains `ACTIVE`.
2. **Loan paid to 0 paise via waterfall**: Closure proceeds smoothly. Account transitions to `SETTLED` $\to$ `CLOSED`.

---

## 4. No-Objection Certificate (NOC) Legal Integrity Remediation

### Defect Identified in Audit (P1-DOC-01)
The Phase 6 frontend and settlement schema labeled the 64-character SHA-256 certificate digest as a *"Tamper-Proof Cryptographic Signature (Digital Signature)"*. 

**Legal Reality under Indian Law**:
Under Section 2(p) and Section 3 of the Information Technology Act, 2000 (read with Section 10A), an electronic signature requires:
1. An asymmetric cryptosystem and hash function issued by a licensed Certifying Authority (CCA) recognized under the Controller of Certifying Authorities (e.g., eMudhra, NSDL, Capricorn).
2. Aadhaar eSign or Class 3 DSC token with verifiable public-key infrastructure (PKI) X.509 certificate chain.

An internal SHA-256 hash generated via Node.js `crypto.createHash('sha256')` is a **cryptographic integrity digest**, but is **NOT** a legally certified digital signature under the IT Act.

### Remediation Applied
1. **Schema & Labeling**: Updated document metadata header in `src/lib/servicing/settlement.ts`:
   - Title: `SANDBOX NOC • VERIFIED DOCUMENT INTEGRITY HASH`
   - Hash Field: `document_integrity_sha256`
2. **Mandatory Legal Disclaimer**:
   > *"This document is generated within the LenDenClub Sandbox Testing Environment. The SHA-256 hash provides tamper-evident integrity verification against our internal database records. This document is not a certified Digital Signature under Section 3 or Section 10A of the Information Technology Act, 2000 and is not a production legal instrument."*
3. **Frontend Remediation**:
   - `BorrowerRepaymentPortal.tsx` updated: *"SHA-256 Document Integrity Digest (Database Match)"* with clear green shield indicator and explicit IT Act disclaimer modal.
   - `InstitutionalOperationsLanding.tsx` updated: NOC issuance logs verified digest with sandbox attribution.

---

## 5. Settlement & Closure Audit Trail Schema

All closure and settlement activities are recorded across two persistent tables:

### `loan_settlement_quotes`
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID PRIMARY KEY` | Unique quote identifier |
| `loan_id` | `INTEGER REFERENCES loans` | Loan under settlement |
| `outstanding_principal_paise` | `BIGINT` | Principal at quote time |
| `accrued_interest_paise` | `BIGINT` | Calculated interest accrued |
| `approved_waiver_paise` | `BIGINT` | Approved waiver ($\le$ interest) |
| `total_settlement_paise` | `BIGINT` | Net payable amount in paise |
| `valid_until` | `TIMESTAMPTZ` | Quote expiration ($+7$ days) |
| `status` | `VARCHAR(32)` | `PENDING`, `ACCEPTED`, `EXPIRED`, `CANCELLED` |
| `executed_at` | `TIMESTAMPTZ` | Replay protection lock timestamp |

### `loan_closure_records`
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID PRIMARY KEY` | Unique closure record identifier |
| `loan_id` | `INTEGER REFERENCES loans` | Closed loan |
| `closure_type` | `VARCHAR(32)` | `MATURITY`, `EARLY_SETTLEMENT`, `RESTRUCTURED_EXIT` |
| `document_integrity_sha256` | `VARCHAR(64)` | SHA-256 digest of closure payload |
| `closed_by_user_id` | `INTEGER` | Authorized operations officer |
| `closed_at` | `TIMESTAMPTZ` | Immutable closure timestamp |

---

## 6. Verification Status

- [x] **Zero-balance invariant enforced**: Automated regression test verifies rejection when balance $>0$.
- [x] **Model A waiver ceiling verified**: Discretionary waiver cannot encroach on co-lender principal.
- [x] **Quote expiration and replay protection verified**: 7-day validity and duplicate submission locks.
- [x] **NOC document integrity truthful**: Cryptographic claim corrected to verifiable SHA-256 digest with Section 10A IT Act disclaimer.
