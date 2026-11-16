# Loan Settlement, Prepayment Payoff & Closure Certification

## 1. Overview

The **Loan Settlement & Closure Service** (`src/lib/servicing/settlement.ts`) manages borrower prepayment requests, negotiated penalty waivers, final settlement payments, and the legal issuance of digital **No-Objection Certificates (NOC)**.

---

## 2. Prepayment & Settlement Quote Engine

When a borrower requests an early payoff or restructuring, a deterministic settlement quote is generated:

### 2.1 Payoff Calculation Formula
$$\text{Principal Balance} = \sum_{\text{unpaid}} (\text{principal\_due} - \text{principal\_paid})$$
$$\text{Accrued Interest} = \sum_{\text{unpaid}} (\text{interest\_due} - \text{interest\_paid})$$
$$\text{Total Settlement Amount} = \text{Principal Balance} + \text{Accrued Interest} - \text{Approved Waiver}$$

### 2.2 Prepayment Waiver Invariants
1. **Interest Ceiling Invariant:** Prepayment waivers cannot exceed total accrued interest:
   $$\text{Prepayment Waiver} \le \text{Accrued Interest}$$
2. **Strict Positivity Invariant:** The total settlement amount must be strictly greater than zero:
   $$\text{Total Settlement Amount} > 0$$
3. **Validity Period:** Every quote expires after 7 calendar days (`valid_until`), after which a new quote must be re-evaluated.

---

## 3. Settlement Execution Workflow

When a payment matching the settlement quote is processed:
1. `RepaymentAllocationService.allocateRepayment` distributes the settlement payment.
2. All remaining installments in `repayment_schedules` are updated to `status = 'PAID'` and `paid_date = CURRENT_DATE`.
3. The settlement quote is marked `is_accepted = TRUE`.
4. The loan servicing account transitions to `SETTLED`.
5. Outstanding balances (`current_principal_outstanding_paise`, `current_interest_outstanding_paise`, `current_dpd`) are zeroed out.

---

## 4. Final Loan Closure & Cryptographic NOC Certification

### 4.1 Zero Balance Invariant
> [!IMPORTANT]
> A loan account **cannot be closed** if outstanding principal is greater than zero:
> $$\text{current\_principal\_outstanding\_paise} \equiv 0 \quad (\text{or closure\_type} == \text{'WRITE\_OFF'})$$
> Any closure attempt violating this invariant immediately throws an error and fails closed.

### 4.2 Cryptographic SHA-256 Certificate Hash
To guarantee tamper-proof authenticity under Indian legal standards (Information Technology Act, 2000), a SHA-256 cryptographic hash is generated across the closure parameters:

$$\text{Certificate Hash} = \text{SHA-256}\Big(\text{loan\_id} \parallel \text{account\_number} \parallel \text{disbursed\_at} \parallel \text{principal\_paid} \parallel \text{interest\_paid} \parallel \text{closure\_type} \parallel \text{closed\_by} \parallel \text{timestamp}\Big)$$

### 4.3 NOC Document JSON Structure
```json
{
  "certificate_id": "NOC-LDC-SRV-88005-M3A79X",
  "loan_id": 88005,
  "loan_account_number": "LDC-SRV-88005-123456",
  "borrower_name": "Verified Borrower",
  "borrower_pan_masked": "XXXXX9999X",
  "original_loan_amount_paise": "5000000",
  "total_principal_cleared_paise": "5000000",
  "total_interest_cleared_paise": "330928",
  "closure_type": "EARLY_SETTLEMENT",
  "closed_date": "2026-11-16",
  "issuer": "LenDenClub NBFC-P2P Platform",
  "regulatory_declaration": "This is a certified digital No-Objection Certificate confirming full liquidation of obligations under RBI NBFC-P2P Directions.",
  "sha256_hash": "4a7f29b6e828d15a9e3a73c09f3e9b11267b2d5a3c9b74e8912e604fbc812a45"
}
```

### 4.4 Terminal State Transition
Upon closure:
- `loan_servicing_accounts.status` transitions to `CLOSED`.
- `loans.status` in core loans table transitions to `CLOSED`.
- All subsequent attempts to post repayments or alter balances are rejected.
