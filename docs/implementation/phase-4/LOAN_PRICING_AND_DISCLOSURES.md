# Loan Pricing, KFS & Statutory Disclosures
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Financial Math Formulation

All calculations are executed using 64-bit integer paise precision (`BIGINT`) to prevent floating-point rounding drifts.

### 1.1 Reducing Balance Monthly EMI Formula
The Equated Monthly Installment ($E$) is computed as:
$$E = P \cdot \frac{r(1 + r)^n}{(1 + r)^n - 1}$$
Where:
- $P$ = Principal amount in paise.
- $r$ = Monthly interest rate $= \frac{\text{Annual Interest Rate Bps}}{100 \times 12 \times 100}$.
- $n$ = Loan tenure in months.

### 1.2 Upfront Platform Processing Fee
$$\text{Base Fee} = \text{round}\left(P \times \frac{\text{Origination Fee Bps}}{10,000}\right)$$
$$\text{GST (18\%)} = \text{round}(\text{Base Fee} \times 0.18)$$
$$\text{Total Fee Deducted} = \text{Base Fee} + \text{GST}$$
$$\text{Net Disbursal Amount} = P - \text{Total Fee Deducted}$$

### 1.3 Annual Percentage Rate (APR)
The true annualized cost of credit taking into account upfront processing fees:
$$\text{APR} = \left(\frac{\text{Total Interest Payable} + \text{Total Processing Fee}}{P}\right) \times \left(\frac{12}{n}\right) \times 100$$

---

## 2. Key Fact Statement (KFS) Standard

In compliance with the RBI standardized KFS format:
1. **Loan Principal:** Amount sanctioned in ₹ and paise.
2. **Tenure:** Exact number of monthly installments.
3. **Interest Rate Type:** Strictly reducing balance (flat rate quoting is prohibited).
4. **Monthly EMI:** Exact installment due on the 5th of every calendar month.
5. **Fee Breakdown:** Explicit itemization of origination fee and 18% GST.
6. **Total Borrowing Cost:** Sum of total interest and upfront platform charges.
7. **Net Disbursal Amount:** Actual amount that will be credited to the borrower's bank account in Phase 5.

---

## 3. Statutory Risk Warnings (Non-Dismissible)

Every borrower and lender disclosure must prominently state:
> [!WARNING]
> **Statutory RBI Risk Notice:** Peer-to-Peer lending involves risk of borrower default. Investments and loans are uncollateralized. Returns are not guaranteed by the Reserve Bank of India, LenDenClub, or ICICI Trusteeship Services Limited. Past performance is not an indicator of future returns.
