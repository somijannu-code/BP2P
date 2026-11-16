# DPDP Commencement Correction & Gazette G.S.R. 843(E) Register

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Statutory Instrument:** Ministry of Electronics and Information Technology (MeitY) Gazette Notification G.S.R. 843(E)  
**Publication Date:** 13 November 2025  
**Evaluation Reference Date:** 16 November 2026  
**Audit Milestone:** Phase 7.2.2  

---

## 1. Gazette Notification Structure & Phased Timeline

Gazette Notification G.S.R. 843(E) divides the DPDP Act into three discrete commencement clauses:

```mermaid
timeline
    title DPDP Act 2023 Statutory Phased Commencement Schedule
    13 November 2025 : Clause (a) Immediate
                     : Sec 1, 2 (Definitions)
                     : Sec 18-26 (Board Setup)
                     : Sec 40, 42, 43 (Rule-Making)
    13 November 2026 : Clause (b) 1-Year
                     : Sec 6(9) (Consent Managers)
                     : Sec 27(1)(d) (Voluntary Undertakings)
    13 May 2027      : Clause (c) 18-Months
                     : Sec 3-5, 6(1)-(8) [Consent & Withdrawal]
                     : Sec 7-17 [Fiduciary Duties & Rights]
                     : Sec 27(rest)-34, 44 [Penalties & Repeals]
```

---

## 2. Comprehensive 25-Provision Commencement Register

The table below reflects the corrected statutory register maintained in `dpdp_commencement_register` and verified against `tests/fixtures/dpdp-gazette-gsr-843e-reference.ts`:

| # | Provision Key | Section(s) Covered | Provision Title / Subject | Gazette Clause | Scheduled Date | Evaluated Status (as of 16 Nov 2026) | Platform Status |
|---|---|---|---|---|---|---|---|
| 1 | `Sec_1_2` | 1, 2 | Short title, extent, commencement, application and definitions | Clause (a) | 2025-11-13 | **`IN_FORCE`** | `IMPLEMENTED` |
| 2 | `Sec_18_26` | 18–26 | DPBI establishment, composition, qualifications, terms, proceedings | Clause (a) | 2025-11-13 | **`IN_FORCE`** | `IMPLEMENTED` |
| 3 | `Sec_40_42_43` | 40, 42, 43 | Rule-making powers, Schedule amendments, removing difficulties | Clause (a) | 2025-11-13 | **`IN_FORCE`** | `IMPLEMENTED` |
| 4 | `Sec_6_9` | 6(9) | **Registration of Consent Managers with Data Protection Board** | Clause (b) | 2026-11-13 | **`IN_FORCE`** | `IMPLEMENTED` |
| 5 | `Sec_27_1_d` | 27(1)(d) | Powers of DPBI to call for info and accept voluntary undertakings | Clause (b) | 2026-11-13 | **`IN_FORCE`** | `IMPLEMENTED` |
| 6 | `Sec_3_4` | 3, 4 | Application of Act and grounds for processing digital personal data | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 7 | `Sec_5` | 5 | Notice requirements preceding or accompanying request for consent | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 8 | `Sec_6_4_6` | **6(4), 6(5), 6(6)** | **Data Principal right to withdraw consent, consequences, and processing cessation** | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | **`PROACTIVE_ADOPTION`** |
| 9 | `Sec_6_1_8` | 6(1)–(3), 6(7)–(8), 6(10) | Consent validity, unbundling, and registered Consent Manager framework | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 10 | `Sec_7` | 7 | Certain legitimate uses for processing personal data without consent | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 11 | `Sec_8` | 8 | General obligations of Data Fiduciary (security, breach reporting, accuracy, erasure) | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 12 | `Sec_9` | 9 | Processing personal data of children and persons with disabilities | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `IMPLEMENTED` (18+ only) |
| 13 | `Sec_10` | 10 | Additional obligations of Significant Data Fiduciaries | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PLANNED` |
| 14 | `Sec_11` | 11 | Right to access information about personal data (DSAR access) | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 15 | `Sec_12` | 12 | Right to correction and erasure of personal data | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 16 | `Sec_13` | 13 | Right of grievance redressal against Data Fiduciary | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 17 | `Sec_14` | 14 | Right to nominate representative in event of death or incapacity | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 18 | `Sec_15` | 15 | Duties of Data Principal (furnishing authentic info, no frivolous complaints) | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PROACTIVE_ADOPTION` |
| 19 | `Sec_16` | 16 | Processing personal data outside India (cross-border transfers) | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `IMPLEMENTED` (Local India) |
| 20 | `Sec_17` | 17 | Statutory Exemptions (legal claims, court orders, preventing financial crime) | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `IMPLEMENTED` |
| 21 | `Sec_27_28` | 27(rest), 28 | Powers, functions, and inquiry procedures of Data Protection Board | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PLANNED` |
| 22 | `Sec_29_32` | 29–32 | Appeals to TDSAT, Alternative Dispute Resolution, voluntary undertakings | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PLANNED` |
| 23 | `Sec_33_34` | 33, 34 | Penalties for statutory breaches and crediting to Consolidated Fund of India | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PLANNED` |
| 24 | `Sec_35_39` | 35–39 | Powers of Central Government (calling info, directions, blocking orders) | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `IMPLEMENTED` |
| 25 | `Sec_44_Schedule` | 44, Schedule | Consequential amendments (repeal of IT Act Section 43A) & monetary penalties | Clause (c) | 2027-05-13 | `FUTURE_COMMENCEMENT` | `PLANNED` |

---

## 3. Database Migration 010 Application & Audit Evidence

Migration `010_dpdp_consent_legal_correction.sql` was executed to synchronize the persistent database state with the corrected statutory reality:

```sql
-- 1. Correct dpdp_commencement_register for Section 6(9)
UPDATE dpdp_commencement_register
SET
  provision_title = 'Registration of Consent Managers with Data Protection Board under Section 6(9)',
  interim_legal_basis = 'DPDP Act 2023 Gazette Notification G.S.R. 843(E) Clause (b)',
  enforceability_notes = 'In force since 13 November 2026. Mandates registration and technical/operational conditions for Consent Managers with the Board under Section 6(9).'
WHERE provision_section = 'Sec_6_9';

-- 2. Insert explicit provision record for Section 6(4)-(6)
INSERT INTO dpdp_commencement_register (
  provision_section,
  provision_title,
  gazette_notification_ref,
  notification_date,
  scheduled_commencement_date,
  commencement_status,
  interim_legal_basis,
  platform_implementation_status,
  enforceability_notes
) VALUES (
  'Sec_6_4_6',
  'Data Principal right to withdraw consent (Sec 6(4)), consequences (Sec 6(5)), and cessation of processing (Sec 6(6))',
  'G.S.R. 843(E) Clause (c)',
  '2025-11-13',
  '2027-05-13',
  'FUTURE_COMMENCEMENT',
  'Internal Privacy Control & Proactive Implementation (IT Act SPDI Rules 2011)',
  'PROACTIVE_ADOPTION',
  'Scheduled to commence 18 months post-publication on 13 May 2027 under Clause (c). Operates proactively on the platform as an internal privacy control.'
)
ON CONFLICT (provision_section) DO UPDATE SET ...;
```

**Verification Invariant:**
- Evaluating `Sec_6_9` as of 16 November 2026 yields `currentStatus = 'IN_FORCE'` and `isLegallyEnforceableNow = true`.
- Evaluating `Sec_6_4_6` as of 16 November 2026 yields `currentStatus = 'FUTURE_COMMENCEMENT'` and `isLegallyEnforceableNow = false`.
- The engine function `getLegalContextForFeature('CONSENT_WITHDRAWAL')` returns `dpdpStatus: 'FUTURE_COMMENCEMENT'` with `isProactiveAdoption: true`.
- The engine function `getLegalContextForFeature('CONSENT_MANAGER_REGISTRATION')` returns `dpdpStatus: 'IN_FORCE'` with `isProactiveAdoption: false`.
