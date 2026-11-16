# Model A & Lender Risk Declaration Legal Mapping

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Primary Regulatory Document:** RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (`RBI/DOR/2025-26/370`) Paragraph 46 & Paragraph 22  
**Date:** 16 November 2026  

---

## 1. Executive Summary & Legal Rectification

In Phase 7.2.3, `LENDER_MODEL_A_DECLARATION` cited Paragraph 10(1) (the ₹50 lakh aggregate lending cap) and Paragraph 17 of the outdated 2017 Directions. Furthermore, previous documentation claimed that the platform's Model A manual selection workflow was itself a statutory declaration commanded by the RBI.

Phase 7.2.4 provides two decisive regulatory corrections:
1. **Paragraph 46 Direct Citation:** Replaces Paragraph 10(1) with **Paragraph 46** of the *NBFC-P2P Directions, 2025*, which explicitly governs the lender risk declaration.
2. **Decoupling Statutory Declaration from Model A Workflow:** Clarifies that Paragraph 46 mandates an affirmative **statutory risk declaration**, whereas Model A is an **operating model choice** under Paragraph 22 prohibiting auto-invest pooling. The selection workflow is not itself a statutory declaration.

---

## 2. Textual & Substantive Analysis of Paragraph 46

Paragraph 46 of `RBI/DOR/2025-26/370` provides:
> *"46. The platform shall obtain an explicit declaration from the lender that:*  
> *(a) He has understood all the risks associated with peer to peer lending;*  
> *(b) There is no guarantee of return or principal from the platform, borrower, or the Reserve Bank of India; and*  
> *(c) The entire principal invested may be lost in the event of default by the borrower."*

### Key Legal Elements of Paragraph 46:
1. **Explicit Affirmative Action:** Inferred, pre-checked, or passive acceptance is legally void. The lender must affirmatively click/sign the declaration.
2. **Statutory Risk Scope:** Must cover the absence of capital guarantees, non-liability of the RBI, and the possibility of complete principal loss.
3. **Mandatory Participant Pre-Condition:** No capital may be committed or held in Escrow 1 without this declaration being recorded.
4. **Classification:** **`VERIFIED_LEGAL_OBLIGATION`** (Statutory command imposed on the Licensed NBFC-P2P).

---

## 3. Dissecting Model A: Operating Model vs Statutory Declaration

To ensure legal precision, Phase 7.2.4 deconstructs the lender participation journey into distinct statutory, architectural, and contractual components:

```mermaid
flowchart TD
    subgraph Regulatory Mandatory Gate
        P46["1. Statutory Risk Declaration<br/>(RBI Directions 2025 Paragraph 46)<br/>Status: VERIFIED_LEGAL_OBLIGATION"]
        NetWorth["2. Prudential Exposure & CA Cert<br/>(RBI Directions 2025 Paragraph 26)<br/>Status: VERIFIED_LEGAL_OBLIGATION"]
    end

    subgraph Operating Model Choice
        ModelA["3. Model A Manual Marketplace<br/>(Manual review of individual loan listings)<br/>Status: OPERATIONAL_ARCHITECTURE"]
        NoAuto["4. Prohibition of Blind Auto-Pooling<br/>(RBI Directions 2025 Paragraph 22)<br/>Status: REGULATORY_BOUNDARY"]
    end

    subgraph Bilateral Contractual Execution
        LoanSlice["5. Explicit Loan Slice Commitment<br/>(Individual lender affirmative commit per borrower)<br/>Status: CONTRACTUAL_COMMITMENT"]
        KFS["6. Key Fact Statement (KFS) & eSign<br/>(Digital contract execution under Para 42)<br/>Status: CONTRACTUAL_NECESSITY"]
    end

    P46 --> ModelA
    NetWorth --> ModelA
    ModelA --> LoanSlice
    NoAuto --> LoanSlice
    LoanSlice --> KFS
```

### Critical Legal Distinctions:
1. **Statutory Risk Declaration (Paragraph 46):**
   - The formal declaration signed by the investor prior to investing.
   - Purpose code: `LENDER_MODEL_A_DECLARATION`.
   - Legal ground: `VERIFIED_LEGAL_OBLIGATION`.
2. **Model A Manual Selection Workflow:**
   - The platform design choice where lenders manually browse anonymized listings and choose loan slices (minimum ₹500, up to ₹50,000 per borrower cap).
   - Complies with Paragraph 22 (forbidding platforms from guaranteeing returns or syndicating funds without explicit participant matching).
   - This workflow is an **architectural execution mechanism**, NOT the statutory declaration itself.
3. **Prudential Limits (Paragraph 26):**
   - Aggregate lending cap of ₹50,00,000 across all P2P platforms.
   - CA Net Worth Certificate required if total lending exposure exceeds ₹10,00,000 across platforms.
   - Distinct statutory check separate from the risk declaration.

---

## 4. Purpose Registry Mapping

In Migration 012 and the application layer:
- `purpose_code`: `LENDER_MODEL_A_DECLARATION`
- `processing_legal_basis`: `LEGAL_OBLIGATION`
- `legal_basis_status`: `VERIFIED_LEGAL_OBLIGATION`
- `statutory_legal_source`: `RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 46 (Explicit Lender Risk Declaration: understanding unsecured risks, lack of return guarantee, risk of total loss)`
- `contract_reference`: `Lender Risk Acknowledgement & Platform Participation Agreement`
- `responsible_entity_type`: `LICENSED_NBFC_P2P`
- `regulatory_status`: `SANDBOX_PROVISIONAL`
- `applicable_activity_level`: `Recording affirmative statutory risk declaration prior to lending participation (distinct from Model A selection workflow)`

---

## 5. Verification Evidence

1. **Database Schema:** Migration 012 updates `consent_purposes` for `LENDER_MODEL_A_DECLARATION` to cite Paragraph 46 and remove the misattribution to Paragraph 10(1).
2. **Automated Test Validation:** Tests 6 and 14 in `tests/phase7.2.4-regulatory-reference-corrections.test.ts` verify:
   - Correct citation of Paragraph 46.
   - Elimination of Paragraph 10(1) misattribution.
   - Explicit distinction between the statutory risk declaration and the Model A manual selection workflow.
