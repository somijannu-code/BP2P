# Loan Servicing & Collections Management Specification

**Document Reference:** `docs/product-spec/phase-2/LOAN_SERVICING_AND_COLLECTIONS_SPECIFICATION.md`  
**Classification:** Post-Disbursement Lifecycle, Loan Accounting & Recovery Policy  
**Governing Standard:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`), Master Direction on Fair Practices Code, and Master Direction on Prudential Norms  
**Design Mandate:** Non-Harassing Collections; Strict DPD/NPA Bucketing; Pro-Rata Realization-Based Distributions

---

## 1. Post-Disbursement State Machine

Following disbursement confirmation from the Bank Trustee, the loan moves through a rigorous operational state machine managed collaboratively by the P2P Gateway and Apache Fineract:

```mermaid
stateDiagram-v2
    [*] --> DISBURSED: Trustee Confirms UTR
    DISBURSED --> ACTIVE: Loan Activated & Schedule Generated
    
    state ACTIVE {
        [*] --> CURRENT: DPD = 0 (Payment On Time)
        CURRENT --> BILLING_GENERATED: T-3 Days Before Due Date
        BILLING_GENERATED --> PRESENTED: T-0 eNACH / AutoPay Debit
        PRESENTED --> SETTLED: Mandate Clears (Escrow 2)
        SETTLED --> CURRENT: Ready for Next Month
        
        PRESENTED --> FAILED: Insufficient Funds / Mandate Decline
        FAILED --> OVERDUE: DPD >= 1
    }

    state OVERDUE {
        OVERDUE --> SMA_0: 1 to 30 DPD
        SMA_0 --> SMA_1: 31 to 60 DPD
        SMA_1 --> SMA_2: 61 to 90 DPD
        SMA_2 --> NPA: > 90 DPD
    }

    OVERDUE --> CURRENT: Overdue Cleared in Full
    NPA --> RECOVERY: Legal Notice / Restructuring
    RECOVERY --> SETTLED_RECOVERY: Full/Partial Compromise Settlement
    RECOVERY --> WRITTEN_OFF: Declared Uncollectible (Audit Committee)
    
    SETTLED --> CLOSED: Final Installment Paid
    SETTLED_RECOVERY --> CLOSED: Final Settlement Paid
    WRITTEN_OFF --> CLOSED: Formal Accounting Write-Off
    CLOSED --> [*]
```

---

## 2. Repayment Schedule & Amortization Invariants

### 2.1 Amortization Schedule Calculation
For every activated loan, Apache Fineract generates an immutable schedule containing $n$ monthly installments:
- Due Date: $D_t$ (e.g., 5th of every calendar month).
- Installment Amount: $E$ (EMI in paise).
- Principal Component: $P_t$ (paise).
- Interest Component: $I_t$ (paise).
- Outstanding Principal Post-Payment: $B_t$ (paise).

Invariant across all schedules:
$$P_t + I_t \equiv E \quad \text{for } 1 \le t < n$$
$$\sum_{t=1}^{n} P_t \equiv \text{OriginalDisbursedPrincipal}$$

### 2.2 Payment Presentation Schedule
- **$T - 3$ Days:** Automated SMS, WhatsApp, and email alerts sent to borrower with repayment link and reminder of upcoming auto-debit.
- **$T - 0$ (Due Date at 04:00 IST):** P2P Gateway batches active NACH/eNACH presentation files and submits to sponsor bank.

---

## 3. Delinquency Classification & Days-Past-Due (DPD)

The daily DPD batch worker executes at **00:05 IST** every night:

$$\text{DPD} = \text{CurrentDate} - \text{OldestUnpaidDueDate}$$

| Delinquency Category | DPD Range | Operational Action & Recovery Strategy | Lender Disclosure Status |
|:---:|:---:|:---|:---|
| **CURRENT** | 0 DPD | Standard servicing; auto-debit active | Marked "On Track" |
| **SMA-0** | 1 to 30 DPD | Gentle digital reminders (SMS/WhatsApp); re-presentation of eNACH at T+3 and T+7 | Marked "Grace Period / Minor Delay" |
| **SMA-1** | 31 to 60 DPD | Telephonic follow-up by internal collections team (08:00 to 19:00 IST); assess income disruption | Marked "SMA-1 (Overdue 30+ Days)" |
| **SMA-2** | 61 to 90 DPD | Field visit by certified internal recovery officer; demand notice issued | Marked "SMA-2 (High Default Risk)" |
| **NPA** | $>90$ DPD | Non-Performing Asset; legal notice under Section 138 of Negotiable Instruments Act / Section 25 of Payments & Settlement Act | Formally classified as NPA; 100% loss provision reported |

---

## 4. Fair Practices Collections Code & Conduct Guardrails

The platform enforces the **RBI Master Direction on Fair Practices Code for NBFCs**:

1. **Permitted Contact Hours:** All telephonic, electronic, or in-person collection contact is strictly prohibited outside **08:00 IST to 19:00 IST**.
2. **Telephony Enforcement:** The platform telephony API (Exotel / Twilio) automatically disables outbound collection dialing at 19:00:01 IST.
3. **Strict Prohibition of Harassment:**
   - Zero use of threatening, abusive, or vulgar language.
   - Zero contact with borrower's family, friends, neighbors, or employer.
   - Zero public shaming or display of default notices on social media.
4. **Agent Training & Certification:** All collection personnel must undergo training on ethical communication and customer dispute escalation.
5. **Call Recording & Audit Trail:** 100% of collection interactions are recorded, indexed by `loan_id` and agent ID, and retained for 5 years.

---

## 5. Pro-Rata Realization-Based Waterfall Distribution

When an EMI or recovery payment is received into **Trustee Escrow 2**:

### 5.1 Waterfall Hierarchy (RBI Mandate)
1. Statutory GST on platform fees.
2. Reasonable late payment penal charges (if applicable).
3. Overdue interest component.
4. Overdue principal component.
5. Future principal prepayment (if surplus received).

### 5.2 Fractional Lender Distribution Formula
For a loan funded by $m$ lenders, each lender $i$ receives:

$$\text{LenderShare}_i = \text{RealizedInstallment} \times \left( \frac{\text{LenderInvestmentAmount}_i}{\text{TotalLoanPrincipal}} \right)$$

- Calculated using 64-bit BigInt paise.
- Fractional paise remainders are distributed using the Largest Remainder Method.
- The P2P Gateway generates an instruction batch to the Bank Trustee:
  `Trustee.BatchTransfer(Escrow2, [ { lender_id: 1, amount: 24750 }, { lender_id: 2, amount: 24750 }, ... ])`.

---

## 6. Write-Off & Legal Recovery Protocol

1. **Write-Off Criterion:** A loan reaches $>180$ DPD with zero recovery and exhausted legal avenues.
2. **Governance Approval:** Formal recommendation by Collections Manager, review by Chief Risk Officer, and approval by the Board Audit Committee.
3. **Accounting Treatment:**
   - In Apache Fineract: Derecognition of loan asset; entry into Recovery Tracking Subledger.
   - In Lender Portfolio: Principal outstanding adjusted to ₹0; formal write-off loss statement generated for income tax capital loss claims.
   - In CIC Bureau: Tradeline updated to `WRITTEN OFF` in monthly TUDF submission.
4. **Post-Write-Off Recovery:** Any subsequent legal recovery is distributed pro-rata to original lenders after deducting direct court filing costs.
