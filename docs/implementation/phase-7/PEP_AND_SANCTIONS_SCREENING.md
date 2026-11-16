# POLITICALLY EXPOSED PERSONS (PEP) & SANCTIONS SCREENING SPECIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/compliance/screening.ts`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Statutory Authorities & Sanctions Regimes

The screening engine operates against mandatory domestic and international watchlists pursuant to:
1. **United Nations Security Council (UNSC) Sanctions Committees**:
   - **UNSC 1267/1989/2253 Committee**: Al-Qaida / ISIL (Da'esh) Sanctions List.
   - **UNSC 1988 Committee**: Taliban Sanctions List.
   - **UNSC 1718 Committee**: DPRK Sanctions List.
2. **Ministry of Home Affairs (MHA), Government of India**:
   - **Unlawful Activities (Prevention) Act, 1967 (UAPA) Section 51A**: Freezing of assets of individuals and entities listed under the First and Fourth Schedules.
   - Central Government notifications and designated terrorist organizations list.
3. **Reserve Bank of India (RBI) KYC Master Directions §41 & §42**:
   - Mandatory PEP screening and prohibition on dealing with designated terrorist individuals or entities.

---

## 2. PEP Policy: The Non-Automatic Rejection Principle

> **Crucial Regulatory Principle (RBI KYC Directions §41):**  
> Being a Politically Exposed Person (PEP) is **NOT** a crime, nor is it a legal ground for automatic rejection of customer onboarding.  
> PEPs are individuals who are or have been entrusted with prominent public functions in India or foreign countries, including:
> - Heads of State or Governments.
> - Senior politicians and legislators.
> - Senior government, judicial, or military officers.
> - Senior executives of state-owned corporations.
> - Important political party officials.
> - Family members and close associates of the above.

### Institutional Policy Rules
1. **Zero Automatic Exclusion**: A PEP match strictly flags the customer for **Enhanced Due Diligence (EDD)**; it does not trigger an immediate rejection.
2. **Mandatory Senior Management Approval**: No relationship with a PEP may be established without prior approval of senior management / Principal Compliance Officer.
3. **Source of Wealth / Funds Corroboration**: The customer must provide documented verification of legitimate wealth and funds.
4. **Enhanced Ongoing Surveillance**: PEP accounts are subject to continuous transaction monitoring and a 2-year KYC renewal cycle.

---

## 3. Screening Engine Architecture & Matching Algorithm

The screening engine (`src/lib/compliance/screening.ts`) evaluates every applicant against maintained watchlists:

```mermaid
flowchart TD
    A[Customer Name & DOB] --> B[String Normalization & Phonetic Preprocessing]
    B --> C[Exact Name Match Evaluation]
    C -- Exact Hit --> D[Score: 100% | Status: CONFIRMED_MATCH]
    C -- No Exact Hit --> E[Fuzzy Levenshtein & Jaro-Winkler Metric]
    E --> F{Match Score}
    F -- Score >= 85% --> G[Status: POTENTIAL_MATCH | Alert Level: HIGH]
    F -- 70% <= Score < 85% --> H[Status: POTENTIAL_MATCH | Alert Level: MEDIUM]
    F -- Score < 70% --> I[Status: NO_MATCH | Cleared]
    D --> J[Raise Compliance Case: SANCTIONS_HIT]
    G --> K[Raise Compliance Case: POTENTIAL_MATCH]
    H --> K
    I --> L[Proceed to Standard Onboarding]
```

### 3.1 Normalization & Tokenization
- Strips honorifics and titles (`Mr`, `Mrs`, `Dr`, `Shri`, `Smt`, `Honorable`).
- Converts all text to uppercase, removes punctuation, and collapses multiple whitespace characters.
- Token-sort algorithm handles transposed names (e.g., `Singh, Gurpreet` vs `Gurpreet Singh`).

### 3.2 Matching Metrics
$$\text{MatchScore}(S_1, S_2) = \left(1 - \frac{\text{LevenshteinDistance}(S_1, S_2)}{\max(\text{len}(S_1), \text{len}(S_2))}\right) \times 100$$
- **Thresholds**:
  - $\ge 90\%$: High-confidence match $\to$ Instant compliance freeze.
  - $75\% - 89\%$: Moderate-confidence match $\to$ Maker review for false-positive disambiguation.
  - $< 75\%$: Discarded as distinct entity.

---

## 4. False-Positive Resolution Workflow

To prevent customer friction from common Indian names matching watchlist aliases:
1. **Secondary Identifiers Comparison**:
   - Date of Birth (DOB).
   - Nationality and Country of Residence.
   - Father's / Mother's Name.
   - National Identification (PAN format, Passport details).
2. **Resolution Documentation**:
   - If secondary identifiers differ conclusively (e.g. watchlist subject born in 1955, applicant born in 1994), the Compliance Maker logs a **False-Positive Resolution**.
   - Requires documented evidence attached to the compliance case.
   - Sign-off by Compliance Checker before releasing the onboarding freeze.

---

## 5. Audit Logging & Regulatory Traceability

Every screening execution produces an immutable row in `aml_screening_logs`:
- `screening_id`: UUIDv4.
- `participant_id`: Foreign key to `participants`.
- `search_query_name`: Raw input name searched.
- `list_source`: `UNSC_CONSOLIDATED`, `MHA_UAPA_SCHEDULE_IV`, or `PEP_DOMESTIC_FOREIGN`.
- `match_status`: `NO_MATCH`, `POTENTIAL_MATCH`, `CONFIRMED_MATCH`, `FALSE_POSITIVE`.
- `confidence_score`: Integer (0–100).
- `matched_entity_data`: JSONB containing list record reference and aliases.
- `created_at`: Timestamp with timezone (UTC).
