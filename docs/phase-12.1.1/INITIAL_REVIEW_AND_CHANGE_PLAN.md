# Phase 12.1.1 — Initial Review and Change Plan

**Project:** LenDenClub — Retail P2P Lending Platform  
**Phase:** 12.1.1 — Authentication Integrity, Defect Traceability & Regulatory Wording Corrections  
**Parent Phase:** Phase 12.1 — Final Corrections & Evidence Verification  
**Base Commit:** `fcf084a` (with `879da5c` recorded in Git object history/reflog)  
**Branch:** `phase-12.1.1/authentication-traceability-regulatory-corrections`  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Environment:** Non-production staging / sandbox only  
**Regulatory Baseline:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Audit Date:** 2026-11-17  

---

## 1. Baseline Audit & Repository Status

### A. Current Git State
- **Current Branch:** `phase-12.1.1/authentication-traceability-regulatory-corrections` (created from `fcf084a`).
- **Parent Commit:** `fcf084a` (`feat(phase-12.1): complete regulatory corrections, api authorization hardening, and evidence verification`).
- **Commit `879da5c` Verification:**
  - Confirmed: Commit `879da5c8c7b860e440389e561ae83959ac747171` exists in the local Git object store and reflog.
  - History: `879da5c` was the initial commit created during Phase 12.1 containing the 30 changed files, which was subsequently amended to `fcf084a` to record its own commit hash within `docs/phase-12.1/PHASE_12.1_COMPLETION_REPORT.md`. Both commit objects are intact and traceable in Git reflog.
- **Initial Working Tree:** Clean (verified prior to executing modifications).

---

## 2. Workstream A — Authentication & Authorization Vulnerability Audit

### A. Critical Vulnerability Identified in Existing Implementation
In `src/lib/auth/rbac.ts`, `RBACGuard.extractAuth(req)` parses authentication credentials as follows:
```typescript
const roleHeader = (req.headers.get('x-user-role') || '').trim().toUpperCase();
const userIdHeader = (req.headers.get('x-user-id') || '').trim();
```
- **The Defect:** Any external HTTP client, web browser, or attacker can attach `x-user-role: ADMIN` and `x-user-id: 1` to any request. `RBACGuard.extractAuth` accepts these client-supplied headers directly without verifying a cryptographic signature, server-issued session, or tamper-proof authentication cookie.
- **The Consequence:** Client-supplied headers bypass role isolation:
  - An unauthenticated user can become `ADMIN` or `OPERATIONS` simply by setting `x-user-role: ADMIN`.
  - An authenticated borrower can access admin analytics or another user's private data by setting `x-user-id: <victim_id>`.
  - A customer can resolve grievances by setting `x-user-role: GRO`.

### B. Mandatory Server-Derived Security Property
To eliminate this vulnerability completely:
1. **Server-Derived Cryptographic Principal:**
   - The platform will implement a cryptographically signed session token mechanism in `src/lib/auth/session.ts` using Node.js `crypto` (HMAC-SHA256).
   - Session tokens contain: `{ userId: string, role: UserRole, iat: number, exp: number, sessionId: string }` signed with a secure server-side secret (`SESSION_SECRET`).
   - Tokens are transported via `HttpOnly`, `SameSite=Lax`, `Path=/` cookie `ldc_session` OR `Authorization: Bearer <token>`.
2. **Untrusted Header Neutralization:**
   - `RBACGuard.extractAuth(req)` will inspect the signed session token as the **sole authoritative source of truth**.
   - If a request lacks a valid signed session token, it evaluates strictly to `ANONYMOUS` (`isAuthenticated: false`, `userId: ''`), regardless of any `x-user-role` or `x-user-id` headers passed by the caller.
   - If an authenticated session has `role: 'BORROWER'`, and the caller passes `x-user-role: 'ADMIN'`, the server will strictly enforce `BORROWER` (or reject the request if spoofing is detected). Client headers can NEVER override the authenticated session principal.
   - Route handlers and database queries will use only `auth.userId` and `auth.role` derived from the verified session token.
3. **Session Issuance & Switching:**
   - In `/api/role/switch`, when a user selects a persona (`BORROWER`, `LENDER`, `ADMIN`, `OPERATIONS`, `GRO`), the server generates the cryptographically signed session token, sets the `ldc_session` cookie in the HTTP response, and returns the token in the response body.
4. **Adversarial Test Suite:**
   - Implement integration tests (`tests/phase-12.1.1/adversarial-authentication.test.ts`) covering all 12 required attack vectors:
     1. Unauthenticated request returns 401.
     2. Authenticated borrower cannot become admin by setting `x-user-role: admin` (returns 403).
     3. Authenticated borrower cannot become another user by setting `x-user-id` (isolated to own data).
     4. Authenticated lender cannot access another lender's notifications.
     5. Authenticated borrower cannot access another borrower's grievances.
     6. Customer cannot resolve a grievance by manipulating role headers.
     7. Customer cannot access admin analytics by setting admin headers.
     8. Changing query parameters cannot change the authenticated principal.
     9. Changing request-body IDs cannot change the authenticated principal.
     10. Legitimate admin can access authorized analytics.
     11. Legitimate GRO can perform authorized resolution actions.
     12. Changing client-side persona dropdown does not bypass server-side token validation.

---

## 3. Workstream B — Defect Traceability Reconciliation

### A. Authoritative Original Defect Mapping
The original definitions from `docs/phase-12/INITIAL_PRODUCT_STABILIZATION_AUDIT.md` will be restored without swapping, renumbering, or reinterpreting IDs:

| Original Defect ID | Original Defect Name & Component | Authoritative Audit Definition |
|---|---|---|
| **DEF-12-01** | **Customer Grievance Portal & Customer-Facing Grievance Access** | Borrowers and lenders lacked UI in their portals to file a complaint, select categories, receive a ticket reference, or track resolution status. |
| **DEF-12-02** | **In-App Notification Disconnect** | Background services record notifications, but there was no public API endpoint (`/api/v1/notifications`) and no Notification Bell / Center in `Header.tsx`. |
| **DEF-12-03** | **Loan Application Draft Save & Resume** | Borrower Dashboard showed draft applications with a "Continue" button, but `LoanApplicationWizard` did not accept an application ID prop to resume drafts. |
| **DEF-12-04** | **Business Analytics** | Platform-wide business indicators (total registered participants, conversion ratios, average ticket size, delinquency distribution) were unaggregated from PostgreSQL. |
| **DEF-12-05** | **Wallet Terminology & Accurate Escrow Balance Presentation** | UI references "Wallet Balance" and "Recent Escrow 1 Wallet Activity", violating RBI rules forbidding closed-loop digital wallets. |
| **DEF-12-06** | **Borrower Marketplace Funding Progress** | When a loan is listed on the marketplace, the borrower dashboard only displayed text "Listed on Marketplace" without showing real-time funding progress bar, committed amount, and remaining principal. |
| **DEF-12-07** | **Responsive Mobile & Tablet Navigation** | On narrow mobile and tablet viewports, the persona switcher and action buttons wrapped and collided with the header. |
| **DEF-12-08** | **Marketplace & Servicing Table Empty States** | Narrow search filter results in Marketplace and Servicing tables displayed unstyled plain text instead of structured `EmptyState` components. |

### B. Traceability Matrix Deliverable
Create `docs/phase-12.1.1/ORIGINAL_DEFECT_TRACEABILITY_MATRIX.md` with every original finding, exact implementation location, verification method, evidence reference, status, and remaining limitations.

---

## 4. Workstream C — Regulatory & Privacy Wording Corrections

### A. Grievance Redressal (RBI NBFC-P2P Directions, 2025)
- **Paragraph 51:** Board-approved grievance redressal policy and mandatory **one-month (30-day) disposal period**.
- **Paragraph 52:** Public display of Grievance Redressal Officer (GRO) contact details, physical address, and RBI escalation information.
- **Paragraph 53:** Reserve Bank – Integrated Ombudsman Scheme (RB-IOS) applicability. (Ombudsman proceedings apply if complaint is rejected or remains unredressed beyond 30 days and falls within Ombudsman jurisdiction).
- **Corrections Needed:**
  - Remove any text attributing the 30-day disposal SLA to Paragraph 52 (it is governed by Paragraph 51).
  - Clearly label the 48-hour acknowledgement as an **internal platform service target**, not an RBI statutory requirement.
  - Distinguish the RBI escalation route under Paragraph 52 from the Integrated Ombudsman Scheme under Paragraph 53.

### B. Credit Information Reporting vs Escrow Accounts
- **Paragraph 39:** Credit information reporting under Credit Information Companies (Regulation) Act, 2005 (CICRA §15(1)) and RBI CIC Directions.
- **Paragraph 37:** Dual escrow accounts (Escrow 1 for lender funds, Escrow 2 for borrower repayments) operated by an independent Bank Trustee.
- **Corrections Needed:**
  - Correct the Phase 12.1 completion report table which mistakenly cited Paragraph 37 for CICRA reporting.
  - Clarify that credit bureau connectivity in staging is **SIMULATED** and not live.

### C. Recovery Conduct vs Fair Practices Code
- **Paragraph 47:** Governs Code of Conduct for Recovery (prohibition of harassment, intimidation, public humiliation, calling hours strictly 08:00 to 19:00 IST).
- **Paragraphs 44, 45 & 46:** Broad Fair Practices Code (transparent loan terms, vernacular Key Fact Statements, schedule of charges, lender risk declarations).
- **Corrections Needed:**
  - Do not label Paragraph 47 as the complete Fair Practices Code; correctly describe Paragraph 47 as the specific Code of Conduct for Recovery.

### D. DPDP Commencement & Privacy Disclosures (As of 17 November 2026)
- **Official Commencement Baseline:**
  - Section 6(9) (Consent Manager registration framework) and Section 27(1)(d) (Data Protection Board inquiry powers) commenced on **13 November 2026** (via Gazette Notification S.O. 5042(E)).
  - Most substantive provisions, including Sections 3–17 (Data Principal rights such as statutory right to erasure, processing grounds, notice requirements), are scheduled for commencement on **13 May 2027**.
- **Corrections Needed:**
  - Remove statements claiming the "underlying Rules notification is pending".
  - Accurately state that substantive Data Principal rights under Sections 3–17 commence on 13 May 2027.
  - Personal data deletion requests are strictly subject to mandatory regulatory retention requirements.

### E. Data Retention Specifications
- Remove blanket statements that all personal and financial data must be retained for the same 5-year period.
- Distinguish statutory categories:
  - **PMLA §12(1)(a) & Rule 3:** Transaction records retained for **5 years from the date of transaction**.
  - **PMLA §12(1)(c) & Rule 5 / RBI KYC Directions:** Customer identity, verification, and KYC records retained for **5 years after the business relationship has ended** or account closed.
  - **Companies Act §128:** Books of account and financial records retained for **8 financial years**.
  - **Deletable Data:** Non-statutory operational telemetry, expired session tokens, and marketing preferences may be deleted once legal basis expires.

---

## 5. Execution Steps

1. **Implement `src/lib/auth/session.ts`:**
   - Cryptographic session generation and verification using HMAC-SHA256.
   - `createSessionToken(userId, role, expiresInSeconds)`
   - `verifySessionToken(token)`
2. **Harden `src/lib/auth/rbac.ts`:**
   - Update `RBACGuard.extractAuth(req)` to derive identity strictly from the verified session token (`ldc_session` cookie or `Authorization: Bearer <token>`).
   - Treat unauthenticated requests as `ANONYMOUS` (no client header trust).
   - Ignore or fail closed if client-supplied headers conflict with the verified session principal.
3. **Update `/api/role/switch` & Staging Login Routes:**
   - Issue cryptographically signed `ldc_session` cookie and return token in JSON response.
4. **Audit & Sanitize Customer-Facing "Wallet" Terminology:**
   - Replace any remaining "Wallet" labels in UI components with "Trustee Escrow Balance" / "Escrow Account".
5. **Update Regulatory Citations in UI & Disclosures:**
   - Update `Footer.tsx`, `CustomerGrievanceModal.tsx`, `ComplianceAmlWorkspace.tsx`, and `BusinessAnalyticsView.tsx` with corrected Paragraph 51/52/53 citations, DPDP commencement dates, and retention rules.
6. **Implement Adversarial Test Suite:**
   - `tests/phase-12.1.1/adversarial-authentication.test.ts` (12 adversarial security scenarios).
   - Integrate into `tests/run-all-tests.ts`.
7. **Create Deliverable Documents:**
   - `docs/phase-12.1.1/ORIGINAL_DEFECT_TRACEABILITY_MATRIX.md`
   - `docs/phase-12.1.1/REGULATORY_WORDING_CORRECTIONS.md`
   - `docs/phase-12.1.1/SCREENSHOT_INDEX.md`
   - `docs/phase-12.1.1/PHASE_12.1.1_COMPLETION_REPORT.md`
8. **Run Verification & Commit:**
   - Full test runner, `tsc`, `lint`, `next build`, git commit.
