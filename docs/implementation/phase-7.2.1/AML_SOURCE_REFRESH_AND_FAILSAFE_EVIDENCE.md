# Domain D — AML and Sanctions Source Freshness & Fail-Safe Invariants: Audit Report

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Audit Stage:** Phase 7.2.1 Operational & Regulatory Evidence Checkpoint  
**Governing Statutes:** Prevention of Money Laundering Act, 2002; Unlawful Activities (Prevention) Act, 1967 (UAPA) Section 51A; UNSC Resolutions 1267, 1988, 1718; RBI Master Direction - KYC Directions 2025 Section 38, 41-42  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Test Suite Reference:** `tests/phase7.2.1-independent-verification.test.ts` (Domain D, Assertions D.1 to D.9b)

---

## 1. Statutory Grounding & Invariant Mandates

Under **UAPA Section 51A** and **RBI KYC Master Directions Section 42**, financial institutions and NBFCs must cross-check every applicant and customer against the United Nations Security Council (UNSC) Consolidated List and the Fourth Schedule of the UAPA maintained by the Ministry of Home Affairs (MHA).

### Non-Negotiable Fail-Safe Invariants
1. **Never Fail Open:** If a required screening source is unavailable, stale (> 24 hours), or if an API query fails, the screening engine must **never** return a `CLEAR` or `NO_MATCH` outcome.
2. **Actionable Review Queue:** All degraded or matching screening results must route immediately to compliance officers in `manual_review_tasks` or `compliance_cases` with detailed risk factor annotations.
3. **PEP Disambiguation & Non-Automatic Rejection:** Politically Exposed Persons (PEPs) must not be rejected automatically (RBI KYC Section 41). Instead, PEP status mandates **Enhanced Due Diligence (EDD)** and dual-control Senior Management sign-off.
4. **Beneficial Ownership Statutory Cap:** For Private Limited business borrowers, the beneficial ownership threshold is enforced at exactly **10%** (1,000 basis points) pursuant to PML Rules Rule 9(3)(a).

---

## 2. Authoritative Official Sources Register

The platform tracks and manages six primary regulatory sources in database table `aml_screening_sources`:

| Source Code | Issuing Authority | Applicable Legal Statute | Expected Refresh Interval | Database Refresh Status | Content Checksum Verification | Operational Engine Dependency | Sandbox Test Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `UNSC_1267` | UNSC Sanctions Committee (1267/1989/2253) | UAPA §51A & UNSCR 1267 | 24 Hours | `ACTIVE` | SHA-256 byte digest | `AmlComplianceEngine.screenSanctions` | `NOT_LIVE_TESTED` (Simulated in Sandbox) |
| `UNSC_1988` | UNSC 1988 Committee (Taliban) | UNSCR 1988 & RBI KYC §42 | 24 Hours | `ACTIVE` | SHA-256 byte digest | `AmlComplianceEngine.screenSanctions` | `NOT_LIVE_TESTED` (Simulated in Sandbox) |
| `UNSC_1718` | UNSC 1718 Committee (DPRK) | UNSCR 1718 & RBI KYC §42 | 24 Hours | `ACTIVE` | SHA-256 byte digest | `AmlComplianceEngine.screenSanctions` | `NOT_LIVE_TESTED` (Simulated in Sandbox) |
| `MHA_UAPA` | Ministry of Home Affairs, Govt. of India | UAPA 1967 §35 & §51A | 24 Hours | `ACTIVE` | SHA-256 byte digest | `AmlComplianceEngine.screenSanctions` | `NOT_LIVE_TESTED` (Simulated in Sandbox) |
| `DOMESTIC_PEP`| Central Vigilance Commission / Public Asset Registries | RBI KYC Directions §41 | 168 Hours (Weekly)| `ACTIVE` | SHA-256 byte digest | `AmlComplianceEngine.screenPep` | `NOT_LIVE_TESTED` (Simulated in Sandbox) |
| `FOREIGN_PEP` | FATF / Transparency International Data | RBI KYC Directions §41 | 168 Hours (Weekly)| `ACTIVE` | SHA-256 byte digest | `AmlComplianceEngine.screenPep` | `NOT_LIVE_TESTED` (Simulated in Sandbox) |

---

## 3. Adversarial Test Execution Matrix

The table below documents the thirteen adversarial scenarios executed in `tests/phase7.2.1-independent-verification.test.ts`:

| Test # | Adversarial Test Condition | Injected Source / Query State | Expected Engine Behavior | Observed System Outcome | Verification Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **D.1** | Source refresh succeeds | Valid XML payload supplied to `refreshSource` | Updates version, status `ACTIVE`, computes SHA-256 | `success: true`, `status: 'ACTIVE'`, `isContentChanged: true` | `VERIFIED` |
| **D.2** | Source content unchanged | Identical XML payload supplied | Keeps checksum, updates `last_refreshed_at` | `success: true`, `isContentChanged: false` | `VERIFIED` |
| **D.3** | Empty source response body | Whitespace or empty payload supplied | Rejects update, marks `REFRESH_FAILED` | `success: false`, `status: 'REFRESH_FAILED'`, message: empty body | `VERIFIED` |
| **D.4** | Malformed source response | Corrupt XML header / truncated structure | Rejects update, marks `REFRESH_FAILED` | `success: false`, `status: 'REFRESH_FAILED'`, message: malformed | `VERIFIED` |
| **D.5** | Source marked STALE (> 24 hours) | `UNSC_1718` marked `STALE` in DB | Fails closed; strictly blocks `CLEAR` outcome | `outcomeStatus: 'SOURCE_STALE'`, `matchStatus: 'POTENTIAL_MATCH'` | `VERIFIED` |
| **D.6** | Source marked REFRESH_FAILED | `UNSC_1267` marked `REFRESH_FAILED` | Fails closed; strictly blocks `CLEAR` outcome | `outcomeStatus: 'SOURCE_UNAVAILABLE'`, `matchStatus: 'POTENTIAL_MATCH'` | `VERIFIED` |
| **D.7** | Exact watchlisted target match | Target name `DAWOOD IBRAHIM` screened | Confirmed match, confidence $\ge 95$ | `outcomeStatus: 'CONFIRMED_MATCH'`, `confidenceScore: 98` | `VERIFIED` |
| **D.8** | Similar / fuzzy alias match | Target name `MOHAMMED KHAN TEST` screened | Potential match, review required | `outcomeStatus: 'POTENTIAL_MATCH'`, confidence: 65, review required | `VERIFIED` |
| **D.9** | Politically Exposed Person (PEP) | Declared PEP or title `MINISTER RAJESH SHARMA` | Requires EDD without automatic rejection | `outcomeStatus: 'REVIEW_REQUIRED'`, EDD mandated, dual-control sign-off | `VERIFIED` |
| **D.10**| Mandatory source missing from DB | Source deleted or excluded from query | Fails closed with `SOURCE_UNAVAILABLE` | `outcomeStatus: 'SOURCE_UNAVAILABLE'`, blocks clearance | `VERIFIED` |
| **D.11**| Private Limited BO threshold | Company beneficial ownership evaluation | Threshold capped at 10% (1000 bps) | Shareholding $> 10\%$ triggers mandatory CIP verification | `VERIFIED` |
| **D.12**| Query failure simulation | Database connection drops during check | Returns `SCREENING_FAILED`, blocks `CLEAR` | `outcomeStatus: 'SCREENING_FAILED'`, blocks clearance | `VERIFIED` |
| **D.13**| Truthful labeling disclaimer | Inspection of returned result object | Declares simulated sandbox status | Disclaimer: `(NOT_LIVE_TESTED with external network in sandbox mode)` | `VERIFIED` |

---

## 4. Truth in Status Disclosure

In compliance with auditing guidelines:
> **Notice:** In this local development sandbox environment, live external connections to the United Nations Security Council API or the Ministry of Home Affairs web portal are not established. Watchlist screening operates deterministically using database registers and verified test fixtures. All official sources are truthfully labeled **`NOT_LIVE_TESTED`** regarding live external network connectivity.

---

## 5. Final Domain D Audit Conclusion

The AML and sanctions screening engine upholds all fail-safe invariants. Stale, failed, or missing sources never produce a `CLEAR` outcome. PEP screening complies with the non-automatic rejection principle, and content updates are verified via SHA-256 digests.

**Final Classification for Domain D:** **VERIFIED**
