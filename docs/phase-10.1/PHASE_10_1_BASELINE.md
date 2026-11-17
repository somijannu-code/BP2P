# PHASE 10.1: BASELINE & SCOPE GOVERNANCE SPECIFICATION

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Execution Phase:** Phase 10.1 — Release Blocker Reconciliation & Staging Evidence Finalization  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection (RBI NBFC-P2P Directions, 2025)  
**Environment:** Isolated Non-Production Staging (`NODE_ENV=staging`, `PORT=3000`)  
**Git Branch:** `phase-10.1/release-blocker-reconciliation`  
**Baseline Commit:** `cb02eb8` (`feat(phase-10): controlled staging deployment, end-to-end uat, and operational acceptance`)  
**Timestamp:** 2026-11-17T15:15:00+05:30  

---

## 1. Executive Mission & Purpose

Phase 10 successfully demonstrated complete end-to-end User Acceptance Testing (UAT), realistic multi-persona workflows, provider simulator contracts, chaos resilience, and browser visual acceptance in an isolated staging environment.

However, a governance review of the Phase 10 documentation identified specific release governance gaps, evidence inventory omissions, and statutory conflations that must be rectified prior to final sign-off:

1. **Restoration of Missing NOF Blocker:** The minimum Net Owned Fund (NOF) requirement of ₹2 Crore under Paragraph 13 of the RBI NBFC-P2P Directions, 2025 was omitted from the consolidated Phase 10 blocker table. It must be reinstated as an independent, fail-closed release gate decoupled from the Certificate of Registration (CoR) under Paragraph 12.
2. **Reconciliation of All 20 Production Blockers:** A comprehensive traceability matrix must map all 20 previous release blockers (`RB-01` through `RB-20` from Phase 9 and Phase 9.1) to the active release inventory, ensuring zero silent waivers or accidental dropouts.
3. **Correction of FIPS Cryptographic Classification:** Clarify that NIST FIPS 140-2 Level 3 is an internal engineering standard adopted by LenDenClub for defense-in-depth, distinct from the statutory baseline established by Chapter IV of the RBI Master Direction on Information Technology Governance, Risk, Controls and Assurance Practices, 2023.
4. **Separation of Marketplace Anonymity from Statutory Consent:** Explicitly distinguish the platform's product-design choice of anonymous marketplace proposal listing from the statutory disclosure mandates under Paragraph 40(1) (disclosures to lenders with consent) and Paragraph 40(2) (disclosures to borrowers), as well as general DPDP Act lawful processing bases.
5. **Strengthened Staging Evidence Index:** Provide an exhaustive, non-fabricated inventory of all 16 browser evidence screenshots captured during staging UAT, documenting actual execution tasks, viewports, user personas, runtime ports, running services, and simulated adapters.
6. **Strict Distinction Between Internal and External Reviews:** Explicitly label internal agent and engineering assessments as internal audits, maintaining that external VAPT attestations (`RB-14`), statutory auditor NOF certifications (`RB-02`), and signed external legal opinions (`RB-10`) remain active, unfulfilled release blockers.

---

## 2. Baseline Document Audit

Prior to executing any changes, the following baseline documents were inspected in full:

| Document Path | Purpose & Baseline Scope | Key Finding & Audit Action |
|---|---|---|
| [`AGENTS.md`](file:///Users/apple/Downloads/lendenclub-p2p-platform/AGENTS.md) | Permanent engineering rules and statutory mandates | Reaffirms 25 permanent engineering invariants, Model A non-negotiables, paise precision, and fail-closed safety boundaries. |
| [`docs/phase-10/PHASE_10_COMPLETION_REPORT.md`](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/phase-10/PHASE_10_COMPLETION_REPORT.md) | Phase 10 final report | Identified that Section 5 collapsed 20 blockers into 10 items, omitting the NOF ₹2 Cr blocker and conflating third-party dependencies. |
| [`docs/phase-10/RELEASE_GATE_VERIFICATION.md`](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/phase-10/RELEASE_GATE_VERIFICATION.md) | Automated release gate evidence | Verified 7 automated gate assertions; identified need for dedicated automated tests proving CoR and NOF independently block production. |
| [`docs/phase-10/COMPLIANCE_PREFLIGHT.md`](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/phase-10/COMPLIANCE_PREFLIGHT.md) | Stage 0 compliance preflight | Established initial decoupling of Paragraph 40 disclosures from marketplace anonymity. Requires complete formalization in Phase 10.1. |
| [`docs/phase-9/PRODUCTION_RELEASE_BLOCKERS.md`](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/phase-9/PRODUCTION_RELEASE_BLOCKERS.md) | Baseline 20 release blockers | Contains original 20 mandatory checkpoints (`RB-01` to `RB-20`) establishing statutory, contractual, and technical pre-conditions. |
| [`docs/phase-9.1/UPDATED_RELEASE_BLOCKER_REVIEW.md`](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/phase-9.1/UPDATED_RELEASE_BLOCKER_REVIEW.md) | Phase 9.1 refined blocker inventory | Fully articulates the 20-blocker registry with authority sources and owner roles. Serves as the primary source for the traceability matrix. |

---

## 3. Working Tree & Commit Control

- **Branch Created:** `phase-10.1/release-blocker-reconciliation`
- **Initial Commit:** `cb02eb8b917a905ed328e2850c5eb3f078d53e7f`
- **Change Control Rule:** All modifications must be additive, strictly evidenced, and tested via the unified automated test suite without regressions. Existing working features and completed UAT results must not be disturbed.

---

## 4. Phase 10.1 Deliverable Roadmap

The remediation work is structured into seven specialized deliverables in `docs/phase-10.1/`:

1. `PHASE_10_1_BASELINE.md`: This baseline and governance specification document.
2. `PRODUCTION_BLOCKER_TRACEABILITY.md`: 20-item master traceability matrix reconciling Phase 9/9.1 with Phase 10.
3. `NOF_AND_COR_GATE_VERIFICATION.md`: Independent gate architecture, statutory references, and automated proof for NOF and CoR.
4. `SECURITY_STANDARD_CLASSIFICATION.md`: Four-way separation of statutory baseline, internal engineering standards, vendor certifications, and infrastructure dependencies.
5. `ANONYMITY_AND_CONSENT_CLARIFICATION.md`: Rigorous legal decoupling of Paragraph 40 disclosures, marketplace anonymity, and DPDP processing bases.
6. `STAGING_EVIDENCE_INDEX.md`: Complete metadata and execution audit for all 16 staging browser screenshots and runtime environments.
7. `INTERNAL_AND_EXTERNAL_REVIEW_STATUS.md`: Explicit boundary catalog distinguishing internal engineering audits from external third-party certifications.
8. `PHASE_10_1_COMPLETION_REPORT.md`: Comprehensive synthesis with Git evidence, test counts, and official status declaration.
