# Domain C — DPDP Complete Commencement Schedule: Gazette Provision-by-Provision Verification Report

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Audit Stage:** Phase 7.2.1 Statutory Evidence Checkpoint  
**Primary Statutory Source:** Ministry of Electronics and Information Technology (MeitY) Gazette Notification G.S.R. 843(E), dated 13 November 2025; Digital Personal Data Protection Act, 2023 (Act No. 22 of 2023) Section 1(2)  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Reference Benchmark Fixture:** `tests/fixtures/dpdp-gazette-gsr-843e-reference.ts`  
**Test Suite Reference:** `tests/phase7.2.1-independent-verification.test.ts` (Domain C, Assertions C.1 to C.5e)

---

## 1. Statutory Background: MeitY Notification G.S.R. 843(E)

Under **Section 1(2) of the Digital Personal Data Protection Act, 2023**, the Act comes into force on such date as the Central Government may, by notification in the Official Gazette, appoint; and different dates may be appointed for different provisions.

On **13 November 2025**, the Central Government published **Gazette Notification G.S.R. 843(E)** establishing a three-phase commencement structure:

```mermaid
timeline
    title DPDP Act 2023 Phased Commencement Under Gazette Notification G.S.R. 843(E)
    2025-11-13 : Phase 1 Commenced (Clause a) : Sec 1, 2 (Definitions) : Sec 18-26 (DPBI Setup) : Sec 40, 42, 43 (Rule-Making)
    2026-11-13 : Phase 2 Commenced (Clause b - Exactly 1 Year) : Sec 6(9) (Consent Withdrawal) : Sec 27(1)(d) (DPBI Inquiries)
    2027-05-13 : Phase 3 Scheduled (Clause c - 18 Months) : Sec 3-5, 6(1)-(8), 7-17 (Fiduciary Duties & DSAR) : Sec 33-34 (Penalties) : Sec 44 & Schedule (Repeals)
```

1. **Clause (a) — Date of Publication (13 November 2025):** Preliminary provisions, definitions, Data Protection Board of India (DPBI) constitution, and Government rule-making powers.
2. **Clause (b) — Expiry of 1 Year from Publication (13 November 2026):** Section 6(9) (Right of Data Principal to withdraw consent with ease comparable to giving consent) and Section 27(1)(d) (DPBI power to call for info and accept voluntary undertakings).
3. **Clause (c) — Expiry of 18 Months from Publication (13 May 2027):** General obligations of Data Fiduciaries, Data Principal rights (access, correction, erasure, grievance, nomination), exemptions, cross-border transfers, penalties, and repeal of IT Act Section 43A.

---

## 2. Provision-by-Provision Audit Against Independent Statutory Fixture

Every provision group was tested against an independently authored reference fixture (`GAZETTE_GSR_843E_STATUTORY_REFERENCE`). The evaluation date is pinned to **16 November 2026** (the current audit date):

| Provision Group | Section Reference | Gazette G.S.R. 843(E) Clause | Statutory Effective Date | Current Status (as of 16 Nov 2026) | Legally Enforceable Now? | Platform Implementation Mode | Statutory & Verification Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Group 1** | Sec 1 & 2 | Clause (a) | `2025-11-13` | `IN_FORCE` | **YES** | `IMPLEMENTED` | Short title, commencement, application, and statutory definitions |
| **Group 2** | Sec 18–26 | Clause (a) | `2025-11-13` | `IN_FORCE` | **YES** | `IMPLEMENTED` | DPBI establishment, composition, qualification, disqualification, proceedings |
| **Group 3** | Sec 40, 42, 43 | Clause (a) | `2025-11-13` | `IN_FORCE` | **YES** | `IMPLEMENTED` | Central Government rule-making, Schedule amendments, removing difficulties |
| **Group 4** | Sec 6(9) | Clause (b) | `2026-11-13` | `IN_FORCE` | **YES** | `IMPLEMENTED` | Data Principal right to withdraw consent with equivalent ease |
| **Group 5** | Sec 27(1)(d) | Clause (b) | `2026-11-13` | `IN_FORCE` | **YES** | `IMPLEMENTED` | DPBI powers to call for information and accept voluntary undertakings |
| **Group 6** | Sec 3 & 4 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | General application and grounds for processing personal data |
| **Group 7** | Sec 5 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Notice requirements preceding or accompanying consent |
| **Group 8** | Sec 6(1)–(8) | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Valid affirmative consent, unbundling, registered Consent Managers |
| **Group 9** | Sec 7 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Certain legitimate uses for processing without consent |
| **Group 10** | Sec 8 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | General obligations of Data Fiduciary (accuracy, security, breach reporting) |
| **Group 11** | Sec 9 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `IMPLEMENTED` | Processing personal data of children (platform strictly enforces 18+ limit) |
| **Group 12** | Sec 10 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PLANNED` | Additional obligations of Significant Data Fiduciaries (DPO, DPIA) |
| **Group 13** | Sec 11 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Right of Data Principal to access information (DSAR) |
| **Group 14** | Sec 12 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Right to correction and erasure (subordinated to PMLA Section 12) |
| **Group 15** | Sec 13 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Grievance redressal against Data Fiduciary (enforced via RBI directions) |
| **Group 16** | Sec 14 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Right to nominate representative upon death or incapacity |
| **Group 17** | Sec 15 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PROACTIVE_ADOPTION` | Duties of Data Principal (furnishing authentic information) |
| **Group 18** | Sec 16 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `IMPLEMENTED` | Cross-border data transfers (platform enforces strict local India storage) |
| **Group 19** | Sec 17 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `IMPLEMENTED` | Statutory Exemptions (basis for refusing unlawful erasure requests) |
| **Group 20** | Sec 27(rest) & 28 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PLANNED` | Full powers, functions, and complaint inquiry procedures of DPBI |
| **Group 21** | Sec 29–32 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PLANNED` | Appeals to TDSAT, ADR, voluntary undertakings enforcement |
| **Group 22** | Sec 33 & 34 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PLANNED` | Statutory penalties and crediting to Consolidated Fund of India |
| **Group 23** | Sec 35–39 | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `IMPLEMENTED` | Powers of Central Government (directions, blocking orders, overriding effect)|
| **Group 24** | Sec 44 & Schedule | Clause (c) | `2027-05-13` | `FUTURE_COMMENCEMENT` | **NO** | `PLANNED` | Repeal of IT Act §43A & Schedule of monetary penalties (up to ₹250 Crores)|

---

## 3. Crucial Compliance Truth: Proactive Adoption vs Statutory Liability

The independent audit confirms that the platform does **NOT** claim blanket DPDP compliance today.

### Key Audit Findings
1. **Notice & Fiduciary Duties (Sections 5 & 8):** These sections are scheduled for commencement on **13 May 2027**. The platform implements them as a matter of proactive architectural foresight, but truthfully declares them as `FUTURE_COMMENCEMENT` without claiming current statutory enforceability.
2. **Consent Withdrawal (Section 6(9)):** Commenced on **13 November 2026** (1 year post-notification). This is in force today and is enforced as a live statutory duty.
3. **No Blanket Compliance Claims:** The user interface and regulatory reporting dashboards truthfully distinguish provisions that are in force today from those scheduled for May 2027.

---

## 4. Final Domain C Audit Conclusion

All 24 statutory provision groups in `src/lib/compliance/dpdp-commencement.ts` match the MeitY Gazette Notification G.S.R. 843(E) dates and clauses with 100% precision. The platform correctly calculates current enforceability based on the 16 November 2026 reference date.

**Final Classification for Domain C:** **VERIFIED**
