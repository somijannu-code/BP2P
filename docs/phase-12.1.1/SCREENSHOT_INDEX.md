# PHASE 12.1.1 — BROWSER EVIDENCE SCREENSHOT INDEX

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Phase:** Phase 12.1.1 — Authentication Integrity, Defect Traceability & Regulatory Wording Corrections  
**Capture Tool:** Headless Google Chrome (`--headless=new`) against live production build (`http://127.0.0.1:3000`, `next start`)  
**Capture Script:** `scripts/capture-phase-12.1.1-screenshots.js`  
**Output Directory:** `docs/phase-12.1.1/screenshots/`

Every entry below corresponds strictly to a real PNG file generated during Phase 12.1.1 execution and visually inspected.

---

| # | Filename | Viewport | File Size | Defect / Workstream Verified | Observed Content & Honest Visual Notes |
| :---: | :--- | :---: | :---: | :--- | :--- |
| 1 | `01_borrower_dashboard_funding_progress.png` | 1280×900 | 260.3 KB | **DEF-12-06** (Borrower Funding Progress) | Displays Borrower Dashboard with real PostgreSQL-backed funding bar (`CONFIRMED PRINCIPAL ₹0 / ₹1,50,000`, `0.0% Confirmed Funded`, `Confirmed Lenders: 0`, `Remaining: ₹1,50,000`). Confirms removal of the fabricated `60%` placeholder and explicitly notes unapproved pledges are excluded. |
| 2 | `02_borrower_loan_draft_resume.png` | 1280×900 | 112.6 KB | **DEF-12-03** (Draft Save & Resume) | Displays Loan Application Wizard with statutory borrower cap (₹10,00,000, Para 27) and 36-month tenure cap (Para 29), connected via session-authenticated draft endpoints. |
| 3 | `03_lender_dashboard_escrow_float.png` | 1280×900 | 177.0 KB | **DEF-12-05** (Escrow Terminology) | Displays Lender Dashboard with `ESCROW 1 BALANCE` and `Recent Trustee Escrow 1 Account Activity` — zero "Wallet" terminology anywhere on screen. |
| 4 | `04_lender_marketplace_model_a.png` | 1280×900 | 137.9 KB | **Model A Marketplace** | Displays Manual P2P Marketplace with `Model A Enforced` and `SANDBOX SIMULATION` badges, individual borrower inspection cards, and zero auto-invest / pooling controls. |
| 5 | `05_lender_marketplace_empty_filter.png` | 1280×900 | 101.0 KB | **DEF-12-08** (Marketplace Empty State) | Triggered with `?search=NONEXISTENT_QUERY_999`. Displays structured `<EmptyState>` card: *"No Listings Match Filter Criteria"* with a working **Reset All Filters** button. |
| 6 | `06_lender_servicing_ledger.png` | 1280×900 | 118.5 KB | **DEF-12-08** (Servicing Empty State) | Displays Lender Portfolio Servicing & Returns with structured `<EmptyState>` (*"No Active Servicing Loans"*) and **Refresh Servicing Ledger** action; neutral wording does not imply completed settlement. |
| 7 | `07_admin_business_analytics.png` | 1280×1000 | 189.2 KB | **DEF-12-04** & **Workstream C** | Displays Platform Business Analytics (`PostgreSQL Verified`) with corrected **`GRIEVANCE REDRESSAL (§51–53)`** heading (fixing residual `§13` mislabel caught during visual review), real SQL aggregates (6 Registered, 3 Active Listings, ₹40,000 Funded), and Internal Delinquency Monitoring disclaimer. |
| 8 | `08_compliance_grievance_queue.png` | 1280×900 | 169.5 KB | **DEF-12-01** & **Workstream C** | Displays Compliance, AML Screening & Regulatory Governance cockpit with valid numeric KPIs (`Watchlist Alerts: 0`, fixing `NaN` caught during visual review) and updated Grievance Officer SLA banner distinguishing 48-hour non-statutory internal target, Paragraph 51 (1-month disposal max), Paragraph 52 (RBI Regional Office), and Paragraph 53 (RB-IOS eligibility criteria). |
| 9 | `09_public_landing_footer_gro.png` | 1280×1600 | 312.3 KB | **Public Model A Disclosure** | Displays Public Portal overview comparing Model A (Paragraph 34 / 46 / 28) vs prohibited auto-invest schemes and DPDP Privacy Ledger summary. Note: the full public overview page exceeds 1600px vertical height, so the global `Footer.tsx` sits below the captured fold; Footer wording was verified in `src/components/layout/Footer.tsx` and the identical Paragraphs 51–53 text is visibly confirmed in screenshots #8 and #10. |
| 10 | `10_customer_grievance_modal.png` | 1280×950 | 197.7 KB | **DEF-12-01** & **Workstream C** | Displays `Customer Support & Grievance Redressal Portal` modal with updated Paragraphs 51–53 disclosure banner (48h non-statutory internal target, Para 51 1-month disposal max, Para 52 published escalation details, Para 53 RB-IOS applicability criteria), category selector, and formal GRO submission form. |
| 11 | `11_tablet_responsive_navigation.png` | 768×1024 | 144.2 KB | **DEF-12-07** (Tablet Responsive UI) | Displays 768px tablet layout with compact `Retail Lender` dropdown switcher in header and sidebar persona buttons. Visual note: at exactly 768px with persistent sidebar open, the rightmost header `Statement` button and dashboard action row experience minor horizontal clipping near the right edge. |
| 12 | `12_mobile_responsive_navigation.png` | 390×844 | 61.8 KB | **DEF-12-07** (Mobile Responsive UI) | Displays 390px iPhone-class mobile layout with hamburger menu drawer trigger, single-row header, stacked KPI cards, and full-width Borrower action buttons. Visual note: at 390px the compact persona button text (`Retail Borrow`) clips slightly at the right edge when paired with the `Sandbox` pill. |

---

## Visual Inspection Findings Caught & Fixed During Phase 12.1.1

Inspecting the actual rendered screenshots (rather than assuming build success implied visual correctness) directly surfaced two defects that were immediately fixed, rebuilt, and re-captured:
1. **`07_admin_business_analytics.png`:** Caught stale `(§13)` label on the Grievance Redressal card (Paragraph 13 is NOF, not Grievance Redressal). Corrected to `(§51–53)` in `src/components/admin/BusinessAnalyticsView.tsx` and verified in the updated screenshot.
2. **`08_compliance_grievance_queue.png`:** Caught `Watchlist Alerts: NaN` caused by summing undefined fields prior to metrics hydration. Added nullish coalescing guards (`?? 0`) in `src/components/admin/ComplianceAmlWorkspace.tsx` and verified `0` in the updated screenshot.
