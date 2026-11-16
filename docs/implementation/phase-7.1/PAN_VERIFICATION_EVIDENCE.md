# PERMANENT ACCOUNT NUMBER (PAN) VERIFICATION: EVIDENCE ARCHITECTURE & NAME MATCHING

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/kyc/adapters/pan-adapter.ts`, `src/components/onboarding/CustomerVerificationTracker.tsx`  
**Governing Authorities & Regulations:**
1. Income Tax Act, 1961, Section 139A
2. Income Tax Rules, 1962, Rule 114 & 114B
3. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Section 16 & Section 23
**Date:** November 2026  
**Status:** **REMEDIATED & STATUTORILY ALIGNED**

---

## 1. Statutory Role of PAN & The Verification Hierarchy

Under Section 139A of the Income Tax Act, 1961, read with the RBI KYC Master Directions 2025, obtaining and verifying the Permanent Account Number (PAN) or Form 60 is mandatory for opening any lending or borrowing account.

### The Prior Audit Defect (Phase 7)
In the Phase 7 implementation, preliminary syntactic format checks were conflated with official issuing authority verification:
- When a user submitted a valid 10-character alphanumeric PAN string, the system immediately decorated the profile with a green `PAN VERIFIED` badge.
- **The Defect:** Valid syntax (`^[A-Z]{5}[0-9]{4}[A-Z]$`) only proves that a string conforms to the PAN naming convention. It does **not** prove that the PAN exists, is active in the Income Tax Department (ITD) database, belongs to the applicant, or is not inoperative due to lack of Aadhaar linkage.

---

## 2. Remediated Two-Stage Verification Pipeline

The remediated `PanKycAdapter` implements an explicit two-stage pipeline:

```mermaid
flowchart TD
    PAN_IN["Applicant PAN Submission"] --> STAGE1["Stage 1: Preliminary Syntactic & Entity Decoding"]
    
    STAGE1 --> RGX{"Conforms to ^[A-Z]{5}[0-9]{4}[A-Z]$?"}
    RGX -->|"No"| SYNTAX_FAIL["Status: REJECTED (Invalid PAN Format)"]
    RGX -->|"Yes"| ENTITY["Decode 4th Character (Entity Type)"]
    
    ENTITY --> STAGE2["Stage 2: Issuing Authority Verification (Protean / Sandbox)"]
    STAGE2 --> API_CALL{"API Connectivity Status"}
    API_CALL -->|"Timeout / Error"| UNAVAIL["Status: PROVIDER_UNAVAILABLE (Fails Safe)"]
    API_CALL -->|"Success"| NM_ENGINE["Explainable Name Matching Engine"]
    
    NM_ENGINE --> NORM["Step 1: Normalization & Honorific Stripping"]
    NORM --> TOKEN["Step 2: Token Sort Comparison (Transposition Invariant)"]
    TOKEN --> LEV["Step 3: Levenshtein Distance Similarity"]
    
    LEV --> SCORE{"Similarity Score S"}
    SCORE -->|"S >= 85%"| PASS["Status: SANDBOX_SIMULATED / VERIFIED"]
    SCORE -->|"70% <= S < 85%"| MANUAL["Status: REVIEW_REQUIRED (Manual Compliance Queue)"]
    SCORE -->|"S < 70%"| FAIL["Status: REJECTED (Name Mismatch)"]
```

### 2.1 Stage 1: Preliminary Syntactic Decoding
The 10-character alphanumeric structure encodes deterministic entity information:
- **Positions 1–3:** Alphabetic series (`AAA` to `ZZZ`).
- **Position 4 (Entity Classification):**
  - `P` = Individual / Person
  - `C` = Company
  - `H` = Hindu Undivided Family (HUF)
  - `F` = Firm / Limited Liability Partnership (LLP)
  - `A` = Association of Persons (AOP)
  - `T` = Trust
  - `B` = Body of Individuals (BOI)
- **Position 5 (Surname / Name Check):** In an individual PAN (`P`), the 5th character represents the initial letter of the individual's legal surname.
- **Positions 6–9:** Sequential numeric series (`0001` to `9999`).
- **Position 10:** Alphabetic check digit.

### 2.2 Stage 2: Issuing Authority Verification & Timeout Handling
In production, verification calls the Protean (NSDL) or UTIITSL API. In the local sandbox, simulated responses return explicit status metadata:
- If the external API times out or throws a connection reset, the adapter returns `PROVIDER_UNAVAILABLE` rather than silently passing or permanently rejecting the user.

---

## 3. Explainable Name Matching Algorithm

In Indian identity systems, name order inversions and honorific variations are frequent:
- Example: Government PAN record: `"PATEL PRIYA"` vs User Input: `"PRIYA PATEL"`.
- Example: Government record: `"DR. SMT. SUNITA RAO"` vs User Input: `"SUNITA RAO"`.

A naive string equality check (`str1 === str2`) or direct Levenshtein comparison produces a low similarity score ($\approx 40\%$) for transposed names, causing unjustified rejections of legitimate citizens.

### The Three-Step Explainable Matching Pipeline:
1. **Honorific & Title Stripping:**
   Using the regular expression `/\b(SHRI|SMT|KUMARI|MR|MRS|MS|DR|HONORABLE|PROF)\b\.?/gi`, titles and honorifics are excised, and whitespace is normalized.
2. **Token Sort Alignment:**
   Names are tokenized into word lists, converted to uppercase, sorted alphabetically, and re-joined.
   - Input A: `"PATEL PRIYA"` $\rightarrow$ `["PATEL", "PRIYA"]` $\rightarrow$ Sorted: `"PATEL PRIYA"`
   - Input B: `"PRIYA PATEL"` $\rightarrow$ `["PRIYA", "PATEL"]` $\rightarrow$ Sorted: `"PATEL PRIYA"`
   - Result: **100% Token Match**!
3. **Levenshtein Distance Similarity:**
   For names with minor character typos, the normalized Levenshtein ratio is computed:
   $$\text{Similarity}(s_1, s_2) = 1 - \frac{\text{LevenshteinDistance}(s_1, s_2)}{\max(|s_1|, |s_2|)}$$

---

## 4. Truthful Status Classification

The system exposes truthful verification metadata:

| Status Code | Plain-English Description | Audit Implication |
| :--- | :--- | :--- |
| `NOT_SUBMITTED` | *Pending Submission* | PAN has not been provided. |
| `FORMAT_VALIDATED` | *Format Valid (Preliminary)* | Regex matches; authority verification pending. |
| `SANDBOX_SIMULATED` | *Sandbox Verification* | Verified against simulated sandbox authority. |
| `ISSUER_VERIFIED` | *ITD Verified (Production)* | Confirmed active via live Protean/ITD API. |
| `PROVIDER_UNAVAILABLE` | *Provider Offline* | Downstream ITD/Protean gateway timed out. |
| `NAME_MISMATCH` | *Name Mismatch* | Match score below 70% threshold. |

---

## 5. Verification & Test Evidence

Verified in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Entity Type Extraction:** Confirmed 4th character `P` correctly decodes as `INDIVIDUAL`.
- **Transposition Resilience:** Confirmed `"Patel Priya"` vs `"Priya Patel"` evaluates to 100% token sort match.
- **Honorific Stripping:** Confirmed `"Dr. Smt. Sunita Rao"` matches `"Sunita Rao"` with 100% similarity score.
- **Timeout Simulation:** Confirmed simulated gateway timeout returns `PROVIDER_UNAVAILABLE` and prevents progression.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `04_pan_verification_details.png`: Displays PAN preliminary syntax validation, entity decoding, token sort name score (100%), and sandbox simulation indicators.
