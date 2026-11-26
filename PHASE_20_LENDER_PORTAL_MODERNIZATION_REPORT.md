# BANKSCART INSTITUTIONAL P2P LENDING PLATFORM
# PHASE 20 — LENDER PORTAL MODERNIZATION & SECURITY VERIFICATION REPORT

**Project:** Bankscart Institutional P2P Lending Platform  
**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-20-lender-portal-modernization`  
**Base Commit:** `d4865cf47b7241bfa39688f9402b24141c916027`  
**Phase:** Phase 20 — Lender Portal Modernization  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Environment:** Local Sandbox / Pre-Registration Development  
**Status:** **ACCEPTED & VERIFIED IN LOCAL SANDBOX — READY FOR COMMIT (PRODUCTION BLOCKERS RETAINED)**

---

## 1. Executive Summary

Phase 20 designed, implemented, audited, and verified a complete institutional-grade **Lender Portal** across the Next.js App Router (`/lender/*`), dedicated lender BFF endpoints (`/api/v1/lender/*`), shared UI components (`src/components/lender/*`), and existing domain engines (`LenderExposureService`, `DocumentVaultService`, Marketplace Discovery, Commitment Workflow, Loan Agreements, Servicing, and Compliance Grievances).

All implementation and verification fixes have passed:
- **Standalone Phase 20 Suite (`tests/phase-20/phase-20-lender-portal-modernization.test.ts`):** `33 passed, 0 failed`
- **Full Master Test Suite (`npm test` / `tests/run-all-tests.ts`):** `2165 passed, 0 failed` (`15532 ms`)
- **TypeScript Static Verification (`npx tsc --noEmit`):** Exit code `0` (`0` errors)
- **ESLint (`npm run lint`):** Exit code `0` (`0` errors; non-blocking `react-hooks/exhaustive-deps` hook warnings noted)
- **Next.js Production Build (`npm run build`):** Compiled cleanly (`70/70` static pages generated; all `/lender/*` and `/api/v1/lender/*` routes built)

In strict compliance with **Model A** and **RBI Master Direction — Reserve Bank of India (Non-Banking Financial Company – Peer to Peer Lending Platform) Directions**, the Lender Portal enforces explicit individual borrower listing inspection and manual lender selection, blocks algorithmic auto-matching or balance-sheet guarantees, uses integer-paise arithmetic throughout, delegates exposure headroom strictly to `LenderExposureService`, preserves Maker-Checker isolation for CA Net-Worth certification, and honestly labels sandbox integrations and pre-registration blockers.

---

## 2. File & Route Inventory

### 2.1 Modified Existing Files
| File | Change Summary |
|---|---|
| [`src/app/api/v1/servicing/lender/dashboard/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/servicing/lender/dashboard/route.ts) | Scoped SQL lookup strictly to `auth_users WHERE id = $1 AND role = 'LENDER'` prior to servicing aggregation. |
| [`tests/run-all-tests.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/tests/run-all-tests.ts) | Wired `runPhase20LenderPortalTests` into the sequential shared-PGlite master regression runner. |

### 2.2 New Backend Helpers & Lender API Route Handlers
| Component | Purpose & Controls |
|---|---|
| [`src/lib/lender/lender-auth.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/lib/lender/lender-auth.ts) | `LenderAuthHelper.resolveLender` (session + `LENDER` role enforcement + optional profile resolution) and `handleError` (fail-closed `403` CSRF, `401` auth, `400` validation/vault, sanitized server errors). |
| [`src/app/api/v1/lender/dashboard/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/lender/dashboard/route.ts) | Aggregates KPI summary, canonical `lender_commitments` (`commitment_uuid`, `COMMITTED`, `PENDING_CONFIRMATION`, `DRAFT`), and RBI Para 26/28 headroom via `LenderExposureService.calculateLenderExposure`. |
| [`src/app/api/v1/lender/profile/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/lender/profile/route.ts) | `GET` returns lender profile, live `verification_cases` (`verificationPillars`), and `LenderExposureService` CA cert state; `PUT` enforces `RBACGuard.requireCsrfForCookieMutation`, validates `riskToleranceProfile` enum and integer paise (`<= 500000000`). |
| [`src/app/api/v1/lender/limits/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/lender/limits/route.ts) | Returns live RBI Para 26 (`₹10,00,000` uncertified / `₹50,00,000` certified) and Para 28 (`₹50,000` per-borrower) headroom plus `ca_certification_verification_cases` (`caCases`) audit trail. |
| [`src/app/api/v1/lender/documents/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/lender/documents/route.ts) | `GET` lists lender-scoped vault metadata; `POST` enforces CSRF, magic-byte validation (`DocumentVaultService.validateFileSignature`), filename path-traversal rejection, and **Maker-Checker isolation** (`CA_NETWORTH_CERTIFICATE` upload records `ca_cert_document_id` + `ca_cert_verification_status = 'PENDING_REVIEW'` without setting `has_valid_ca_net_worth_cert = TRUE`). |
| [`src/app/api/v1/lender/investments/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/lender/investments/route.ts) | Lists lender's active/historical loan participations with ownership isolation (`lender_id = auth.userId`). |
| [`src/app/api/v1/lender/investments/[id]/route.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/app/api/v1/lender/investments/%5Bid%5D/route.ts) | Returns single investment participation, installment schedule (`scheduled_principal_paise`, `scheduled_interest_paise`, `status`, `last_payment_date`), and payment attributions strictly scoped to authenticated lender (`404`/denied on cross-tenant IDs). |

### 2.3 Existing Canonical Domain Endpoints Integrated (Zero Duplication)
- **Marketplace Discovery:** `GET /api/v1/marketplace/opportunities`, `GET /api/v1/marketplace/opportunities/[id]`
- **Commitments:** `GET/POST /api/v1/lender/commitments`, `GET /api/v1/lender/commitments/[id]`, `POST /api/v1/lender/commitments/[id]/confirm`, `POST /api/v1/lender/commitments/[id]/withdraw`
- **CA Net-Worth Certification (Maker-Checker):** `POST /api/v1/operations/ca-certifications`
- **Agreements & Affirmative Consent:** `GET /api/v1/agreements`, `GET /api/v1/agreements/[id]`, `POST /api/v1/agreements/[id]/accept`
- **Servicing Dashboard:** `GET /api/v1/servicing/lender/dashboard`
- **Compliance Grievances:** `GET/POST /api/v1/compliance/grievances`
- **Notifications, Onboarding & Auth:** `GET/PATCH /api/v1/notifications`, `/api/v1/onboarding/consents`, `/api/v1/auth/session`, `/api/v1/auth/recovery`, `POST /api/v1/auth/logout`

### 2.4 Frontend Portal UI Components & Routes (`15` Pages + Layout + Shared Components)
- **Shared Components:**
  - [`src/components/lender/LenderAppShell.tsx`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/components/lender/LenderAppShell.tsx): Authenticated portal navigation shell with wired `POST /api/v1/auth/logout` handler + CSRF + `/login` redirect.
  - [`src/components/lender/LenderComponents.tsx`](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/components/lender/LenderComponents.tsx): `getLenderCsrfHeaders()`, `StatutoryExposureMeter` (Para 26 `₹10L -> ₹50L` & Para 28 `₹50,000`), canonical `CommitmentStatus` and `GRADE_*` risk badges.
- **App Router Pages under `src/app/lender/`:**
  - `layout.tsx`, `page.tsx` (Overview Dashboard)
  - `marketplace/page.tsx` & `marketplace/[id]/page.tsx` (`MarketplaceOpportunityDiscovery` contract, `GRADE_A`–`D` filters, explicit individual loan inspection & commitment trigger)
  - `commitments/page.tsx` (Commitment lifecycle & withdrawal/confirmation)
  - `investments/page.tsx` & `investments/[id]/page.tsx` (Portfolio holdings & installment/attribution ledger)
  - `repayments/page.tsx` (Repayment tracking with simulated sandbox disclosure)
  - `agreements/page.tsx` (Agreement inspection modal + `expectedContentHash` + `EXPLICIT_AFFIRMATIVE_CLICK` execution)
  - `limits/page.tsx` (RBI Para 26 & 28 headroom breakdown, CA Net-Worth submission form, and `caCases` Maker-Checker queue)
  - `kyc/page.tsx` (Live `verification_cases` pillar status + `Pre-Registration Sandbox Notice` + `Verified (Simulated Sandbox)`)
  - `documents/page.tsx` (Vault upload with `ITR_V` category, MIME/signature validation & CSRF)
  - `profile/page.tsx` (Profile editing with integer `Math.round` paise conversion, real bank verification state, inline errors & CSRF)
  - `analytics/page.tsx` (Portfolio yield/concentration distribution aligned to Para 26 & Para 28)
  - `transactions/page.tsx` (`LenderCommitmentRecord` camelCase mapping + client CSV statement export)
  - `notifications/page.tsx` (`createdAt`/`isRead` camelCase mapping + `PATCH /api/v1/notifications` read marking)
  - `support/page.tsx` (Grievance register backed by `/api/v1/compliance/grievances`, valid `grievance_tickets` categories, Para 51 `30`-day statutory max / `48`-hr target & Para 53 RB-IOS GRO disclosures)
  - `settings/page.tsx` (Session rotation, password recovery, logout, and DPDP consent management)

### 2.5 Test Suite
- [`tests/phase-20/phase-20-lender-portal-modernization.test.ts`](file:///Users/apple/Downloads/lendenclub-p2p-platform/tests/phase-20/phase-20-lender-portal-modernization.test.ts): `33` end-to-end assertions across authentication/CSRF (`SEC-A`), dashboard/SQL alignment (`DASH-B`), profile validation (`PROF-C`), live KYC/sandbox truthfulness (`KYC-D`), marketplace/commitment limits (`MKT-E`, `CMT-F`, `MGT-G`), servicing/repayment schedules (`SRV-I`), analytics/exposures (`ANL-J`), document vault/Maker-Checker (`VAULT-K`), cross-tenant isolation (`TENANT-L`), and financial integer/regulatory invariance (`FIN-M`). Uses explicit non-colliding synthetic ID `920001` with `finally` cleanup for shared PGlite master-runner compatibility.

---

## 3. Security, Regulatory & Architectural Audit Remediations

1. **RBI NBFC-P2P Directions 2025 Regulatory Corrections:**
   - Standardized all backend calculations and frontend disclosures to **Paragraph 26** (`₹10,00,000` uncertified cross-platform aggregate lender cap; up to `₹50,00,000` only upon Maker-Checker verified CA Net-Worth Certificate confirming net worth `>= ₹50,00,000`) and **Paragraph 28** (`₹50,000` single lender-to-same-borrower cap).
   - Remediated stale draft values (`₹50L / ₹1Cr`, `1000000000` paise, `Para 27` misattributions on single-borrower caps); verified zero remaining matches via static `grep` across `src/app/lender/`, `src/components/lender/`, `src/app/api/v1/lender/`, and `src/lib/lender/`.
   - Aligned Grievance Redressal disclosures to **Paragraph 51** (`30`-day statutory resolution max, `48`-hour acknowledgement target) and **Paragraph 53** (RBI Integrated Ombudsman Scheme / RB-IOS escalation details).
2. **Maker-Checker Privilege Escalation Prevention:**
   - Closed the draft bypass in `POST /api/v1/lender/documents` where self-uploading `CA_NETWORTH_CERTIFICATE` risked implying verified cap expansion. Upload now only persists document linkage (`ca_cert_document_id`) with `ca_cert_verification_status = 'PENDING_REVIEW'`; cap elevation awaits independent Operations Checker verification via `/api/v1/operations/ca-certifications`.
3. **Authentication, CSRF & Tenant Isolation:**
   - Enforced `LenderAuthHelper.resolveLender` (`LENDER` role check, session binding) on all new `/api/v1/lender/*` handlers and tightened `/api/v1/servicing/lender/dashboard` role scoping.
   - Enforced `RBACGuard.requireCsrfForCookieMutation` on cookie-authenticated mutations (`POST /api/v1/lender/documents`, `PUT /api/v1/lender/profile`, plus client `getLenderCsrfHeaders()` across portal mutations).
   - Verified zero `localStorage` or `sessionStorage` credential/token usage across all lender portal modules via static search.
4. **Schema & Contract Truthfulness:**
   - Replaced invalid SQL column references (`c.reference_number`, `c.allocated_amount_paise`, `principal_component_paise` aliases) with exact schema columns (`commitment_uuid`, canonical `CommitmentStatus` values, `scheduled_principal_paise`, `scheduled_interest_paise`, `status`, `last_payment_date`).
   - Replaced hardcoded KYC verification labels (`'Validated (Sandbox)'`, hardcoded KINs), broken endpoints (`/api/auth/logout`, `/api/v1/support/tickets`), and invalid enum values (`ITR_ACKNOWLEDGEMENT` -> `ITR_V`) with live backend queries and canonical enum values.

---

## 4. Verification Evidence (Post-Final-Edit Execution)

All checks below ran after the final edit (`tests/phase-20/phase-20-lender-portal-modernization.test.ts` shared-DB isolation fix):

| Check | Command | Observed Result |
|---|---|---|
| Standalone Phase 20 Suite | `npx tsx tests/phase-20/phase-20-lender-portal-modernization.test.ts` | `Phase 20 Lender Portal Test Results: 33 passed, 0 failed` (exit `0`) |
| Full Master Test Suite | `npm test` (`npx tsx tests/run-all-tests.ts`) | `Total Assertions Passed: 2165`, `Total Assertions Failed: 0`, `15532 ms` (exit `0`) |
| TypeScript Check | `npx tsc --noEmit` | Exit code `0` (`0` type errors) |
| ESLint Check | `npm run lint` | Exit code `0` (`0` errors; standard `react-hooks/exhaustive-deps` warnings on `/lender/investments/[id]` and `/lender/marketplace/[id]`, matching sibling portal pages) |
| Production Build | `npm run build` (`next build` Next.js `14.2.15`) | `✓ Compiled successfully`, `✓ Generating static pages (70/70)`, clean compilation of all 16 `/lender/*` pages and all `/api/v1/lender/*` API routes (exit `0`) |

---

## 5. Production Blockers & Sandbox Limitations (`PRODUCTION_BLOCKER` / `NOT_INTEGRATED`)

The following items remain explicitly unintegrated in this local pre-registration sandbox and MUST be completed before production launch:

1. **RBI CoR & Regulated Operating Authority:** Platform remains in Pre-Registration Development; no live NBFC-P2P Certificate of Registration active in sandbox.
2. **Escrow Bank & Payment Rails (`NOT_INTEGRATED`):** Sponsor bank trustee-managed escrow accounts (T+1 nodal fund settlement, UPI/IMPS/NEFT/eNACH) are not connected to live banking rails; funding and repayment cashflows run only in simulated sandbox mode.
3. **External KYC / Verification Providers (`NOT_INTEGRATED`):** PAN/Aadhaar/CKYC/Bank penny-drop/Account Aggregator verifications use simulated sandbox state (`Verified (Simulated Sandbox)`).
4. **Cloud KMS & WORM Document Vault Storage (`NOT_INTEGRATED`):** `DocumentVaultService` validates magic bytes and prevents path traversal locally, while Cloud KMS key rotation and S3 Object Lock WORM persistence remain `NOT_INTEGRATED`.
5. **Regulated e-Sign / e-Stamp (`NOT_INTEGRATED`):** Agreement acceptance records cryptographically hashed `expectedContentHash` + `EXPLICIT_AFFIRMATIVE_CLICK` in PostgreSQL rather than Aadhaar eSign / NSDL TSP certificates.
6. **Live CIC Bureau Membership (`PRODUCTION_BLOCKER`):** Retained from Phase 26.1.4; bureau furnishing/ingestion endpoints are not live-connected.

---

## 6. Model A Conformance Declaration

- **Manual Selection Only:** Lenders browse anonymized/approved individual borrower opportunities and initiate explicit per-loan commitments (`/lender/marketplace/[id]`).
- **Zero Auto-Matching or Pooling:** No automated portfolio allocator, robo-lender, or pooled fund construct exists in Phase 20 UI or API routes.
- **Zero Balance-Sheet Guarantee:** Analytics and repayment screens surface contractual yield ranges, DPD/delinquency indicators, and risk disclosures without principal or return guarantees.
- **Next Phase Gate:** Phase 21 (Admin / Operations Portal) has **not** been started and awaits explicit maintainer approval following this report.
