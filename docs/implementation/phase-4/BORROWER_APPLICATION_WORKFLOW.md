# Borrower Application Workflow & Origination
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Origination Lifecycle Overview

The borrower origination workflow enables prospective borrowers to configure loan parameters, save incremental progress in draft status, validate compliance against RBI statutory borrowing caps, and submit completed applications for automated underwriting.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Create Draft Application
    DRAFT --> DRAFT: Update Loan / Financial Details
    DRAFT --> SUBMITTED: Submit with Statutory Consents
    SUBMITTED --> IN_UNDERWRITING: Underwriting Evaluation
    IN_UNDERWRITING --> APPROVED: Score >= 700 & No Knockouts
    IN_UNDERWRITING --> MANUAL_REVIEW: Score 600-699 (Maker-Checker)
    IN_UNDERWRITING --> REJECTED: Score < 600 or Knockout Triggered
    MANUAL_REVIEW --> APPROVED: Ops Committee Approval
    MANUAL_REVIEW --> REJECTED: Ops Committee Rejection
    APPROVED --> APPROVED_FOR_LISTING: Core Loan Generated
    APPROVED_FOR_LISTING --> LISTED: Published to Marketplace
```

---

## 2. Multi-Step Wizard Specification

### Step 1: Loan Requirement & Purpose
- **Principal Amount:** ₹5,000 to ₹50,000 (Slider + Numerical input).
  - *Statutory Rule:* Under RBI NBFC-P2P Master Directions, the aggregate borrowing across all P2P platforms for a single borrower must not exceed ₹50,000.
- **Tenure:** 3, 6, 9, 12, 18, 24, 36 months.
- **Purpose Categories:** Medical Emergency, Working Capital, Debt Consolidation, Education, Home Improvement, Vehicle Purchase.

### Step 2: Financial & Employment Profile
- **Employment Status:** `SALARIED`, `SELF_EMPLOYED`, `PROFESSIONAL`.
- **Monthly Net In-Hand Income:** Used for FOIR and disposable income calculations.
- **Existing Obligations / EMIs:** Used to compute Fixed Obligation to Income Ratio (FOIR).
  $$\text{FOIR} = \frac{\text{Existing Monthly EMIs} + \text{Proposed New Loan EMI}}{\text{Net Monthly Income}} \times 100$$
- **Location Tier:** Tier 1 (Metro), Tier 2, Tier 3.

### Step 3: Identity & Regulatory Disclosures
- **PAN:** 10-character alphanumeric format validated with regex (`[A-Z]{5}[0-9]{4}[A-Z]{1}`).
- **Aadhaar Masking:** UIDAI Section 29 compliance—only last 4 digits or Virtual ID (VID) collected. Raw 12-digit numbers are never accepted or stored.
- **Bank Account & IFSC:** Verified for future repayment mandate.
- **Statutory Affirmations:**
  1. Affirmation of ₹50,000 total borrowing cap.
  2. Consent for credit bureau check (CIBIL/Equifax/CRIF).
  3. Acknowledgment of direct P2P borrowing terms.

### Step 4: Key Fact Statement (KFS) & Submission
- Instant KFS calculation: Monthly EMI, APR, Processing Fee, Total Repayment.
- Draft saving option allows resume from any browser session.
- Direct submission triggers automated underwriting.

---

## 3. Database Representation

Applications are stored in `loan_applications` with supporting tables:
- `borrower_profiles`: Financial, demographic, and bureau indicators.
- `in_app_notifications`: Real-time status update notifications.
