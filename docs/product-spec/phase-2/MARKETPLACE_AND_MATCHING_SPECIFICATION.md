# Marketplace & Matching Engine Specification

**Document Reference:** `docs/product-spec/phase-2/MARKETPLACE_AND_MATCHING_SPECIFICATION.md`  
**Classification:** Core Algorithm & Business Logic Specification  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** Non-Discriminatory Matching; Individual Lender Affirmative Consent; Complete Abolition of Blind Auto-Pooling

---

## 1. Regulatory Context & The 2025 Matching Paradigm

Prior to the 2024/2025 RBI regulatory interventions, several Indian P2P platforms offered "Fixed Maturity Peer-to-Peer Plans" (FMPP) or automated bots that swept lender funds into opaque, black-box loans without individual lender knowledge or consent. This allowed platforms to act like unchartered banks, matching maturing lenders with new depositors to manufacture synthetic liquidity.

The **Reserve Bank of India Directions, 2025** explicitly ended this practice:
1. **Mandatory Board-Approved Matching Policy:** Every P2P platform must operate under an objective, non-discriminatory, board-approved matching policy.
2. **Prohibition of Blind Discretionary Pooling:** Platforms cannot invest funds on behalf of a lender without presenting the specific recipient details.
3. **Individual Lender Approval for Each Recipient:** Lenders must affirmatively approve each specific borrower to whom their funds are lent.
4. **No Replacement / Liquidity Smoothing:** Funds from one lender cannot be used to pay off or replace another lender's exposure.

---

## 2. Permissible vs. Prohibited Matching Capabilities

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       MATCHING CAPABILITY MATRIX                            │
├─────────────────────────┬─────────────────────────┬─────────────────────────┤
│ PERMISSIBLE             │ PERMISSIBLE WITH        │ STRICTLY PROHIBITED     │
│ (Fully Automated)       │ LENDER AFFIRMATIVE CLICK│ (Unlawful Under RBI)    │
├─────────────────────────┼─────────────────────────┼─────────────────────────┤
│ - Loan discovery filter │ - Diversification basket│ - Blind auto-invest bots│
│ - Statutory cap checks  │   recommendation        │ - Fixed return promises │
│ - Fractional slicing    │ - Loan tranche approval │ - Secondary market buy- │
│   calculation (₹500-₹1K)│ - Contract eSign trigger│   backs by platform     │
│ - Anonymized risk score │ - Reinvestment basket   │ - Replacing maturing    │
│   presentation          │   approval              │   lenders with new funds│
└─────────────────────────┴─────────────────────────┴─────────────────────────┘
```

### Detailed Breakdown of Boundaries:
- **What Can Be Automated:**
  - Automated calculation of optimal diversification slices (e.g., dividing ₹50,000 into 50 slices of ₹1,000 across Grade A/B loans).
  - Validation of statutory concentration limits (verifying that no slice exceeds ₹50,000 and total lender exposure remains $\le ₹50,00,000$).
  - Real-time loan funding progress aggregation.
- **What Requires Explicit Lender Consent:**
  - Every individual loan tranche allocation requires an affirmative user action (click "Approve & Allocate").
  - Digital signature on the multiparty loan contract.
- **What Requires Human Operational Review:**
  - Lenders declaring net worth $> ₹50,00,000 for investments above ₹10,00,000 (manual CA certificate verification by Compliance Officer).
  - Borrower applications flagged for fraud anomalies or address verification discrepancies.
- **What Cannot Be Implemented (Illegal Under 2025 Directions):**
  - "One-click auto-invest" where funds are swept into loans without displaying the borrower risk grades and receiving approval.
  - Guaranteed maturity liquidation dates.
  - Any mechanism where platform funds absorb defaulted principal.

---

## 3. The Fractional Micro-Slicing Algorithm

To protect lenders from single-borrower default while strictly observing statutory exposure limits, the engine uses a **Fractional Diversification Model**.

### 3.1 Input Parameters
- $C$: Capital committed by Lender for allocation (in Paise).
- $R$: Target Risk Grade preference (`GRADE_A`, `GRADE_B`, `GRADE_C`, `GRADE_D`).
- $S_{min}$: Minimum slice size (Default: ₹500 = `50,000 paise`).
- $S_{max}$: Maximum slice size (Statutory Cap: ₹50,000 = `5,000,000 paise`). Default target slice: ₹1,000 (`100,000 paise`).

### 3.2 Allocation Formulation
Let $B = \{b_1, b_2, \dots, b_k\}$ be the set of eligible, verified borrowers in the marketplace whose requested loans are not yet 100% funded.

1. **Borrower Exposure Constraint:**
   For each borrower $b_j$, the allocated slice $s_j$ must satisfy:
   $$s_j \le S_{max} \quad (\text{i.e. } \le ₹50,000)$$
   $$\text{ExistingLenderExposure}(Lender, b_j) + s_j \le 5,000,000 \text{ paise}$$

2. **Lender Exposure Constraint:**
   $$\text{ActiveInvestments}(Lender) + \sum_{j=1}^{k} s_j \le \text{StatutoryLenderLimit}$$
   Where $\text{StatutoryLenderLimit} = ₹10,00,000$ (without CA certificate) or $₹50,00,000$ (with verified CA certificate).

3. **Remainder Allocation (Integer Paise Conservation):**
   When dividing capital $C$ across $k$ slices:
   $$\text{base\_slice} = \lfloor C / k \rfloor$$
   $$\text{remainder} = C \pmod k$$
   The remainder paise are distributed 1-paise-per-slice across the first `remainder` borrowers, ensuring:
   $$\sum_{j=1}^{k} s_j \equiv C$$

---

## 4. Marketplace Lifecycle & Concurrency Control

When multiple lenders concurrently view and fund loans, race conditions can cause over-funding. The platform uses **Redis Distributed Locking (Redlock)** to guarantee atomicity.

```mermaid
sequenceDiagram
    autonumber
    actor Lender as Investor / Lender
    participant UI as Next.js Web/Mobile
    participant API as P2P Gateway
    participant Lock as Redis (Redlock)
    participant DB as PostgreSQL 16
    participant Core as Apache Fineract

    Lender->>UI: Selects Basket (10 loans @ ₹1,000 each)
    UI->>API: POST /api/marketplace/allocate (Idempotency-Key)
    API->>Lock: Acquire distributed locks [loan:101, loan:102, ... loan:110]
    alt Lock Acquired
        API->>DB: Check remaining funding headroom for each loan
        API->>DB: Check lender statutory caps (₹50K borrower / ₹50L lender)
        API->>DB: INSERT INTO loan_allocations (status: PENDING_ESIGN)
        API->>Lock: Release distributed locks
        API-->>UI: 200 OK (Displays Basket Summary for Individual Approval)
    else Lock Failed / Contention
        API-->>UI: 409 Conflict ("Loan tranche currently being booked. Please retry.")
    end
```

---

## 5. Funding Progress & Loan States

A loan moves through the following marketplace lifecycle states:

```
[APPROVED_FOR_LISTING]
         │ Listed on Marketplace
         ▼
[FUNDING_IN_PROGRESS] ──(Lenders commit slices up to 100%)
         │
         ├── Funding < 100% after 15 Days ──▶ [FUNDING_EXPIRED] ──▶ Cancelled / Re-evaluated
         │
         ▼ (100% Slices Allocated)
[FULLY_COMMITTED]
         │ All multiparty eSigns executed & Cooling-off period expires
         ▼
[DISBURSED] ──▶ Moved to Active Servicing
```

---

## 6. Fairness & Non-Discrimination Invariants

Under the Board-Approved Matching Policy mandated by RBI:
1. **FIFO Queue for Borrowers:** Eligible borrowers of identical risk grades are queued strictly First-In, First-Out for inclusion in recommendation baskets.
2. **Zero Internal Preferencing:** No preferential allocation to platform insiders, employees, or institutional lenders over retail participants.
3. **Open Audit Trail:** The matching algorithm outputs structured audit logs containing the seed state, candidate pool, and selection criteria for every generated recommendation.
