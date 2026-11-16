# Frontend & Origination Statutory Limit Corrections

## 1. Overview of the Statutory Limit Conflation Bug

During the Phase 6 audit of loan origination and underwriting code, a critical regulatory conflation was identified and resolved.

In earlier iterations (Phase 4), the platform mistakenly restricted the **borrower's total loan application amount** to ₹50,000, confusing:
1. **The Single Lender per Borrower Cap (§6(2)):** No individual lender may commit more than ₹50,000 to the same borrower across all P2P platforms.
2. **The Aggregate Borrower Borrowing Cap (§6(1)(ii)):** A borrower may borrow up to an aggregate of **₹10,00,000 (₹10 Lakh)** across all P2P platforms at any given point in time.

---

## 2. Structural Fixes Implemented

### 2.1 Borrower Application Service (`src/lib/borrower/application.ts`)
- **Before:**
  ```ts
  public static readonly STATUTORY_MAX_BORROWER_CAP_PAISE = 5000000n; // ₹50,000
  ```
- **After:**
  ```ts
  /**
   * Statutory Aggregate Cap for P2P Borrower across all platforms: Max ₹10,00,000 (100,000,000 paise)
   * (RBI NBFC-P2P Directions 2017/2019/2024 §6(1)(ii))
   */
  public static readonly STATUTORY_MAX_BORROWER_CAP_PAISE = 100000000n; // ₹10 Lakh
  ```
- Updated error messages to explicitly reference §6(1)(ii) and the ₹10 Lakh aggregate limit.

### 2.2 Credit Assessment & Underwriting Engine (`src/lib/underwriting/engine.ts`)
- **Before:** Knock-out rule `KO-REG-001` rejected any loan application exceeding ₹50,000 (`5000000n`).
- **After:** `KO-REG-001` evaluates applications against the true statutory borrower cap of **₹10,00,000 (`100000000n`)**:
  ```ts
  // KO-REG-001: Statutory Aggregate Borrower Cap (₹10,00,000 / 100,000,000 paise under §6(1)(ii))
  if (requestedAmountPaise > 100000000n) {
    knockouts.push('KO-REG-001');
    adverseReasons.push('Requested loan amount exceeds statutory P2P aggregate borrower cap of ₹10,00,000 across all platforms');
  }
  ```

### 2.3 Loan Application Wizard (`src/components/borrower/LoanApplicationWizard.tsx`)
- Updated informational alert:
  > *"Under statutory NBFC-P2P norms, a borrower can borrow a maximum aggregate of ₹10,00,000 (₹10 Lakh) across all P2P platforms at any given point in time (co-funded by individual peer lenders contributing up to ₹50,000 each)."*
- Extended requested principal range slider from ₹50,000 max to **₹10,00,000 max**.
- Updated statutory consent checkbox to affirm that aggregate borrowings across all RBI-registered P2Ps do not exceed ₹10,00,000.
- Updated validation guard on step progression.

---

## 3. Bank Account & PII Masking Corrections

To prevent accidental visual exposure of sensitive banking details during demonstrations and user operations:
1. `src/components/borrower/BorrowerDashboard.tsx`:
   - Updated mandate bank display from raw `{user?.bankAccount}` to `•••• •••• ${user.bankAccount.slice(-4)}`.
2. `src/components/lender/LenderDashboard.tsx`:
   - Updated withdrawal target account display from raw `{user?.bankAccount}` to `•••• ${user.bankAccount.slice(-4)}`.

---

## 4. Navigation & Layout Integration

Updated `src/components/Navbar.tsx` and `src/app/page.tsx` to surface dedicated servicing portals:
- **Lender Persona:** Added `Servicing & Returns` (`servicing`) tab $\to$ `LenderServicingDashboard`.
- **Borrower Persona:** Added `Repayments & Servicing` (`repayments`) tab $\to$ `BorrowerRepaymentPortal`.
- **Operations Persona:** Added `Loan Servicing Suite` (`servicing_ops`) tab $\to$ `OperationsServicingConsole`.
