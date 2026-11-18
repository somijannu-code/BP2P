# PHASE 12.1.1 — REGULATORY & PRIVACY WORDING CORRECTIONS

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Phase:** Phase 12.1.1 — Authentication Integrity, Defect Traceability & Regulatory Wording Corrections  
**Authoritative RBI Source:** Reserve Bank of India (Non-Banking Financial Company – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`) — https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12934  
**Reference Date for DPDP Commencement Status:** 17 November 2026

---

## 1. Corrections Register

### 1.1 Grievance Redressal Officer (GRO) & Escalation Roles — RBI Paragraphs 51, 52, and 53

| Aspect | Old / Imprecise Wording | Corrected Wording | Authoritative Reference | Files Updated |
| :--- | :--- | :--- | :--- | :--- |
| **Disposal Timeline vs Internal Target** | Conflated internal 48-hour acknowledgement target with statutory timelines, cited "Paragraph 51–53" collectively without distinguishing each paragraph's scope, and mislabelled Business Analytics Grievance Redressal cards as `(§13)`. | **48 hours** is explicitly labelled an **internal non-statutory service target**. **Paragraph 51** mandates a board-approved grievance redressal policy and disposal of complaints within a statutory maximum of **1 month** (30 days) from receipt. Corrected Business Analytics Grievance Redressal cards from `(§13)` to `(§51–53)`. | RBI NBFC-P2P Directions, 2025, **Paragraph 51** | • `src/components/layout/Footer.tsx`<br>• `src/components/compliance/CustomerGrievanceModal.tsx`<br>• `src/components/admin/ComplianceAmlWorkspace.tsx`<br>• `src/components/admin/BusinessAnalyticsView.tsx` |
| **GRO & Regional Office Disclosure** | Grouped RBI Regional Office escalation with Ombudsman wording. | **Paragraph 52** mandates prominent display of Grievance Redressal Officer (GRO) contact details and the applicable **RBI Regional Office / Department of Supervision** escalation details if a complaint is not resolved within 1 month. | RBI NBFC-P2P Directions, 2025, **Paragraph 52** | • `src/components/layout/Footer.tsx`<br>• `src/components/compliance/CustomerGrievanceModal.tsx`<br>• `src/components/admin/ComplianceAmlWorkspace.tsx`<br>• `src/components/admin/BusinessAnalyticsView.tsx` |
| **Reserve Bank – Integrated Ombudsman Scheme (RB-IOS)** | Implied blanket RB-IOS applicability to all NBFC-P2P platforms without stating eligibility criteria. | **Paragraph 53** governs applicability of the Reserve Bank – Integrated Ombudsman Scheme (RB-IOS, 2021) **subject to the RBI's applicability criteria / notification thresholds** (with RBI Regional Office / Supervision escalation available under Paragraph 52 where RB-IOS does not apply). | RBI NBFC-P2P Directions, 2025, **Paragraph 53** & RB-IOS 2021 | • `src/components/layout/Footer.tsx`<br>• `src/components/compliance/CustomerGrievanceModal.tsx`<br>• `src/components/admin/ComplianceAmlWorkspace.tsx`<br>• `src/components/admin/BusinessAnalyticsView.tsx` |

---

### 1.2 Credit Information Company (CIC) Reporting vs Escrow Architecture — RBI Paragraph 39 vs Paragraph 37

| Aspect | Old / Imprecise Wording | Corrected Wording | Authoritative Reference | Files Updated |
| :--- | :--- | :--- | :--- | :--- |
| **CICRA Reporting Citation** | Phase 12.1 completion report and compliance notes erroneously referenced **Paragraph 37** for CICRA credit information reporting. | **Paragraph 37** governs the **Fund Transfer Mechanism (Bank-Operated Trustee Escrow Accounts: Escrow 1 & Escrow 2)**. **Paragraph 39** governs **Credit Information Reporting** to all four RBI-licensed Credit Information Companies (CIBIL, Experian, Equifax, CRIF High Mark) under CICRA, 2005. | RBI NBFC-P2P Directions, 2025, **Paragraph 37** (Escrow) and **Paragraph 39** (Credit Information Reporting) | • `src/components/admin/ComplianceAmlWorkspace.tsx` (Regulatory Source Register)<br>• `docs/phase-12.1.1/PHASE_12.1.1_COMPLETION_REPORT.md` |
| **Staging Status Honesty** | Implied credit bureau reporting was active without marking staging status. | Explicitly labelled in the Regulatory Source Register and reports as **SIMULATED / NOT_TESTED** in non-production staging (live CICRA bureau integrations require production NBFC-P2P membership). | Staging boundary accuracy | • `src/components/admin/ComplianceAmlWorkspace.tsx`<br>• `docs/phase-12.1.1/PHASE_12.1.1_COMPLETION_REPORT.md` |

---

### 1.3 Recovery Conduct vs Fair Practices Code — RBI Paragraph 47 vs Paragraphs 44–46

| Aspect | Old / Imprecise Wording | Corrected Wording | Authoritative Reference | Files Updated |
| :--- | :--- | :--- | :--- | :--- |
| **Fair Practices vs Recovery Conduct** | Modal and register referred to "Fair Practices & Recovery Conduct (§47)" as if Paragraph 47 contained the entire Fair Practices Code. | Separated **Paragraphs 44–46 (Fair Practices Code & Mandatory Risk Disclosures)** from **Paragraph 47 (Code of Conduct for Recovery / Non-Coercive Recovery Practices)** prohibiting harassment, intimidation, abusive language, and odd-hour contact. | RBI NBFC-P2P Directions, 2025, **Paragraphs 44–46** and **Paragraph 47** | • `src/components/compliance/CustomerGrievanceModal.tsx`<br>• `src/components/admin/ComplianceAmlWorkspace.tsx` |

---

### 1.4 Net Owned Fund (NOF) vs Certificate of Registration (CoR) — RBI Paragraph 13 vs Paragraph 12

| Aspect | Old / Imprecise Wording | Corrected Wording | Authoritative Reference | Files Updated |
| :--- | :--- | :--- | :--- | :--- |
| **Registration & Capitalization** | Regulatory register omitted explicit separate entry for Paragraph 13 NOF. | Separately listed **Paragraph 12 (Certificate of Registration — CoR)** and **Paragraph 13 (Minimum Net Owned Fund — ₹2 Crore)** in the Compliance Regulatory Source Register, consistent with Phase 10.1 separate release gates. | RBI NBFC-P2P Directions, 2025, **Paragraph 12** and **Paragraph 13** | • `src/components/admin/ComplianceAmlWorkspace.tsx` |

---

### 1.5 Digital Personal Data Protection (DPDP) Act, 2023 Commencement Status (as of 17 November 2026)

| Aspect | Old / Imprecise Wording | Corrected Wording | Authoritative Reference | Files Updated |
| :--- | :--- | :--- | :--- | :--- |
| **Commencement Timeline** | Generic statements suggesting the entire DPDP Act was uniformly in force or wholly pending without distinguishing phased commencement dates. | Explicitly states commencement status as of **17 November 2026**:<br>• **13 November 2026:** Consent Manager registration and related provisions (**Section 6(9)** and **Section 27(1)(d)**) commenced.<br>• **13 May 2027:** Substantive Data Fiduciary obligations and Data Principal rights (**Sections 3–17**, including erasure/correction workflows) are scheduled to commence.<br>• Platform workflows are implemented proactively in readiness while clearly distinguishing commenced vs scheduled provisions. | DPDP Act, 2023 & DPDP Rules, 2025 phased commencement notifications | • `src/components/compliance/CustomerGrievanceModal.tsx`<br>• `docs/phase-12.1.1/PHASE_12.1.1_COMPLETION_REPORT.md` |

---

### 1.6 Differentiated Statutory Data Retention vs Erasure Rights

| Aspect | Old / Imprecise Wording | Corrected Wording | Authoritative Reference | Files Updated |
| :--- | :--- | :--- | :--- | :--- |
| **Blanket Retention Claim** | Implied a single blanket "5-year" or "8-year" retention rule for all customer data without differentiating record classes or acknowledging deletable data. | Differentiated explicitly into four categories:<br>1. **Transaction records (PMLA Section 12(1)(a)):** Retained for **5 years** from the date of transaction.<br>2. **Identity / KYC records (PMLA Section 12(1)(c) & RBI Master Direction – KYC):** Retained for **5 years** after the business relationship ends or account is closed.<br>3. **Books of account & financial vouchers (Companies Act, 2013 Section 128):** Retained for **8 financial years** immediately preceding the current financial year.<br>4. **Non-statutory personal data** (e.g., optional marketing preferences, non-mandated profile metadata): Eligible for deletion/erasure upon valid request once no statutory retention obligation applies. | • PMLA, 2002 **§12(1)(a)** & **§12(1)(c)**<br>• RBI Master Direction – KYC<br>• Companies Act, 2013 **§128**<br>• DPDP Act, 2023 **§12(3)** (scheduled 13 May 2027) | • `src/components/compliance/CustomerGrievanceModal.tsx`<br>• `docs/phase-12.1.1/PHASE_12.1.1_COMPLETION_REPORT.md` |

---

## 2. Verification of Wording Changes

- All UI changes compiled cleanly (`npm run build`), passed lint (`npm run lint`, 0 errors), and were visually rendered in headless Chromium screenshots (`07_admin_business_analytics.png`, `08_compliance_grievance_queue.png`, `09_public_landing_footer_gro.png`, `10_customer_grievance_modal.png`).
- Zero misleading claims of live RBI licensing, live CICRA reporting, live bank escrow settlement, or blanket statutory retention remain in the updated customer-facing or operations UI.
