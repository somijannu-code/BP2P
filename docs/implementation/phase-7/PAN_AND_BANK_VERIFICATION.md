# PAN AND BANK ACCOUNT VERIFICATION ADAPTERS

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/kyc/adapters/pan-adapter.ts` & `src/lib/kyc/adapters/bank-adapter.ts`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Permanent Account Number (PAN) Verification Mechanics

Under Section 139A of the Income-tax Act, 1961 read with RBI KYC Directions 2025 §15(a), verification of PAN against the issuing authority database (NSDL / Income Tax Department) is mandatory for both borrowers and lenders.

### PAN Structural Syntax
A valid PAN consists of exactly 10 alphanumeric characters:
$$\underbrace{[A-Z]_1 [A-Z]_2 [A-Z]_3}_{\text{Random 3-letter sequence}} \quad \underbrace{[A-Z]_4}_{\text{Entity Category}} \quad \underbrace{[A-Z]_5}_{\text{First letter of Last Name}} \quad \underbrace{[0-9]_6 [0-9]_7 [0-9]_8 [0-9]_9}_{\text{Sequential digits}} \quad \underbrace{[A-Z]_{10}}_{\text{Check Digit}}$$

### 4th Character Entity Category Decoding
- `P`: Individual (Natural Person)
- `C`: Company (Private / Public Limited)
- `F`: Partnership Firm / LLP
- `H`: Hindu Undivided Family (HUF)
- `T`: Trust
- `A`: Association of Persons (AOP)
- `B`: Body of Individuals (BOI)
- `L`: Local Authority
- `J`: Artificial Juridical Person
- `G`: Government Agency

### Fuzzy Name Matching Algorithm (Levenshtein Distance)
To accommodate minor typographical differences (e.g. `RAHUL SHARMA` vs `SHARMA RAHUL`), `PanVerificationAdapter` calculates normalized Levenshtein similarity:

$$\text{Score} = \left\lfloor \frac{\max(|S_1|, |S_2|) - \text{Levenshtein}(S_1, S_2)}{\max(|S_1|, |S_2|)} \times 100 \right\rceil$$

- **Score $\ge 70\%$**: Status $\to$ `SUCCESS`. Automatic clearance.
- **Score $< 70\%$**: Status $\to$ `NAME_MISMATCH`. Escalated to Maker-Checker queue (`KYC_REVIEW_REQUIRED`).

---

## 2. Bank Account Ownership & Penny-Drop Verification

Under the RBI Digital Lending Guidelines 2022 §5 and Dual-Escrow P2P operating directions:
1. Loan funds can only be disbursed to a bank account owned by the verified borrower.
2. Repayment proceeds can only be returned to a bank account owned by the verified lender.

### Penny-Drop Protocol Simulation
The `BankAccountVerificationAdapter` executes a simulated IMPS credit of ₹1.00:
1. **IFSC Syntax Verification**: Validates 11-character regex `^[A-Z]{4}0[A-Z0-9]{6}$`.
2. **Account Number Validation**: Checks integer length (9 to 18 digits).
3. **IMPS Dispatch**: Emulates NPCI beneficiary name lookup and returns a simulated Unique Transaction Reference (`CMS${timestamp}`).
4. **Name Corroboration**: Measures fuzzy name match between declared customer name and bank-registered account holder name.
5. **Mandate Distinction**: A successful penny drop establishes **ownership verification**, but does **NOT** constitute an active NACH repayment mandate.

---

## 3. Masking & Sensitive Data Protection Standards

In compliance with the DPDP Act 2023 and RBI consumer privacy rules:
- **PAN Masking**: First 5 characters and last character visible; middle 4 digits masked:
  $$\text{Format: } \texttt{ABCDE****F}$$
- **Bank Account Masking**: Only the final 4 digits visible:
  $$\text{Format: } \texttt{XXXXXXXXXXXX1234}$$
- **Database Encryption**: Full unmasked PAN and bank account numbers are stored exclusively in AES-256-GCM encrypted bytea columns (`pan_encrypted`, `account_number_encrypted`) with HMAC-SHA256 blind indexes for exact query lookups.

---

## 4. Verification Status

- [x] **Valid PAN syntax and entity decoding verified**: Verified in automated test Suite 2.1.
- [x] **Malformed PAN rejected**: Verified in automated test Suite 2.2.
- [x] **Penny-drop UTR and name match score verified**: Verified in automated test Suite 2.3.
- [x] **Malformed IFSC rejected**: Verified in automated test Suite 2.4.
- [x] **Masking verified across all endpoints**: Zero plaintext unmasked coordinates exposed in API responses.
