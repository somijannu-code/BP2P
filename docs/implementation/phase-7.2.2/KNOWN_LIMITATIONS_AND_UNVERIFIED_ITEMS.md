# Known Limitations and Unverified Items

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.2  
**Date:** 16 November 2026  
**Status:** FORMAL RECORD OF SYSTEM BOUNDARIES & UNVERIFIED EXTERNAL ITEMS  

---

## 1. Operating Boundaries & Sandbox Constraints

In strict accordance with repo guidelines and financial dev boundaries, the following operational limits are declared:

1. **Local Sandbox Environment:**
   - The platform executes exclusively with `FINANCIAL_ENVIRONMENT=sandbox` and `LIVE_ESCROW_ENABLED=false`.
   - No live banking networks, real rupee fund movements, or live ICICI/Yes Bank trustee escrow accounts are connected.
   - All financial settlements operate against the embedded double-entry financial ledger and PGlite database.

2. **Model A Manual Marketplace Invariant:**
   - The platform strictly enforces **Model A** (Manual Marketplace & Explicit Individual Lender Selection).
   - Zero auto-investment, auto-allocation algorithms, syndication pools, or fractional blind baskets exist in code or database tables.
   - Every individual allocation requires an explicit, affirmative confirmation from an authenticated lender.

---

## 2. Unverified Items (Third-Party External Integration Boundaries)

The following capabilities are verified against local production-grade mocks, synthetic fixtures, and protocol specifications, but cannot be verified against live government/statutory production endpoints in a local development sandbox:

| Subsystem / Protocol | Local Sandbox Status | Production Requirement | Unverified Live Scope |
|---|---|---|---|
| **Data Protection Board of India (DPBI) Registry** | Synthetic engine verification (`DpdpCommencementEngine`) | Live DPBI Portal API | Live registration of Consent Managers with DPBI under Section 6(9) is subject to central government gazetting of DPBI technical portal endpoints (pending). |
| **DigiLocker / UIDAI Aadhaar XML** | Offline e-Aadhaar XML parsing & SHA-256 validation verified | UIDAI AUA/KUA production license | Live XML gateway requests require signed XML tokens from live UIDAI servers. |
| **Protean / NSDL PAN Verification** | Formats, checksums, and provider adapter verified | Live Protean PAN API credentials | Live API calls to NSDL/Income Tax database. |
| **C-KYC (CERSAI)** | Record generation, hashing, and adapter verified | CERSAI SFTP / API batch connection | Direct batch upload to CERSAI production servers. |
| **NeSL eSign Gateway** | Bi-party loan agreement SHA-256 digest signing verified | NeSL ASP / ESP HSM production bridge | Live NeSL eSign redirect and Aadhaar OTP signing. |
| **Credit Information Companies (CICs)** | Bureau inquiry adapter & parser verified | Experian/CIBIL/Equifax/CRIF B2B VPN | Real-time bureau pull from live credit bureau servers. |

---

## 3. DPDP Act 2023 Statutory Commencement Limitations

1. **Future Commencement of Section 6(4)–(6):**
   - As established in Phase 7.2.2, Sections 6(4), 6(5), and 6(6) do not possess statutory force until **13 May 2027**.
   - Current consent withdrawal on LenDenClub operates as a **voluntary internal privacy control**.
   - If the Central Government publishes a subsequent Gazette Notification amending or deferring the commencement date beyond 13 May 2027, the database record in `dpdp_commencement_register` will require administrative update.

2. **Consent Manager Interoperability Standards:**
   - Under Section 6(9), Consent Managers are required to be registered with the DPBI. Detailed technical standards for consent artifact exchange between Consent Managers and Data Fiduciaries are expected under subsequent DPDP Rules.
   - The platform's consent engine is built around granular, SHA-256 hashed consent artifacts ready for API bridge export once Consent Manager technical specifications are gazetted.
