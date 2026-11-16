# MASTER REGULATORY & STATUTORY SOURCE REGISTER

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.2 Independent Regulatory Accuracy Audit  
**Scope:** Primary Legislation, Reserve Bank Directions, Gazette Notifications, and Statutory Rules  
**Audit Reference Date:** 16 November 2026  
**Status:** **AUTHORITATIVE & STATUTORILY PINNED**

---

## 1. Primary Parliamentary Legislation

| Statute | Citation | Key Provisions Governing Platform | Regulatory Enforcement Agency |
| :--- | :--- | :--- | :--- |
| **Reserve Bank of India Act, 1934** | Act No. 2 of 1934 | **Section 45-IA:** Requirement of registration and Net Owned Fund (minimum ₹2 Crore).<br>**Section 45-JA:** Power to determine policy and issue directions.<br>**Section 58-B:** Penalties for unauthorized NBFC operations without CoR. | Reserve Bank of India (Department of Non-Banking Supervision) |
| **Digital Personal Data Protection Act, 2023** | Act No. 22 of 2023 | **Section 1(2):** Power to appoint different commencement dates.<br>**Section 6(9):** Right to withdraw consent with equivalent ease.<br>**Section 8:** Security safeguards.<br>**Section 17:** Statutory exemptions. | Ministry of Electronics and Information Technology (MeitY) / Data Protection Board of India |
| **Prevention of Money Laundering Act, 2002** | Act No. 15 of 2003 | **Section 12(1)(a):** 5-year transaction record retention from transaction date.<br>**Section 12(1)(c):** 5-year customer identity retention from account closure or relationship termination.<br>**Section 12(1)(e):** Business correspondence retention. | Financial Intelligence Unit - India (FIU-IND) / Enforcement Directorate (ED) |
| **Aadhaar Act, 2016** | Act No. 18 of 2016 (as amended 2019) | **Section 8A:** Offline verification of Aadhaar number.<br>**Section 8A(3):** Entities cannot require collection or storage of full Aadhaar number.<br>**Section 29:** Restrictions on sharing biometric information and publishing UID numbers. | Unique Identification Authority of India (UIDAI) |
| **Income Tax Act, 1961** | Act No. 43 of 1961 | **Section 139A:** Permanent Account Number (PAN) requirements and verification. | Central Board of Direct Taxes (CBDT) / Income Tax Department |
| **Unlawful Activities (Prevention) Act, 1967** | Act No. 37 of 1967 | **Section 51A:** Prevention of and for coping with terrorist activities (UNSC implementation orders).<br>**Section 35:** Fourth Schedule designated terrorist individuals. | Ministry of Home Affairs (MHA), Government of India |
| **Credit Information Companies (Regulation) Act, 2005** | Act No. 30 of 2005 | **Section 15:** Mandatory membership of all credit institutions with licensed CICs. | Reserve Bank of India |

---

## 2. RBI Master Directions & Regulatory Circulars

```mermaid
graph TD
    RBI["Reserve Bank of India (Governor / DOR)"] --> P2P_DIR["RBI NBFC-P2P Directions 2025 (RBI/DOR/2025-26/370)"]
    RBI --> KYC_DIR["RBI KYC Directions 2025 (RBI/DOR/2025-26/361)"]
    RBI --> OMBUDS["Integrated Ombudsman Scheme 2021 (RB-IOS)"]
    RBI --> IT_DIR["Master Direction - IT Governance & Controls 2023"]

    P2P_DIR --> ESCROW["Paragraph 24: Dual Trustee Escrow"]
    P2P_DIR --> LIMITS["Paragraph 26: Exposure Caps & CA Cert"]
    P2P_DIR --> GRV["Paragraphs 51-53: Grievance Redressal"]

    KYC_DIR --> CKYC["Section 16: Central KYC Registry"]
    KYC_DIR --> BO["Section 34: Beneficial Ownership (10%)"]
    KYC_DIR --> RET["Section 58: 5-Year Record Retention"]
```

### 2.1 RBI NBFC-P2P Master Directions 2025 (`RBI/DOR/2025-26/370`)
- **Paragraph 24 (Escrow Accounts):**
  - Requires two separate escrow accounts: (1) Lender Escrow Account and (2) Borrower Escrow Account.
  - Accounts must be operated directly by an independent Bank Trustee (ICICI Trustee Services).
  - Platform has zero direct debit authority over customer escrow funds.
- **Paragraph 26 (Limits on Exposure):**
  - Aggregate exposure across all P2P platforms capped at **₹50,00,000**.
  - Single borrower exposure capped at **₹50,000**.
  - Exposure exceeding **₹10,00,000** triggers practicing CA certificate certifying minimum net worth of **₹50,00,000**.
- **Paragraphs 51–53 (Grievance Redressal Mechanism):**
  - Grievance Redressal Officer (GRO) appointment and public display.
  - Maximum statutory disposal SLA: **one month** from receipt.
  - Ombudsman escalation governed by RB-IOS 2021.

### 2.2 RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`)
- **Section 16–18 (Offline Verification):** Authorizes DigiLocker XML and offline Aadhaar verification; strictly prohibits non-bank entities from storing unmasked biometric information or full 12-digit numbers.
- **Section 34 (Beneficial Ownership):** Enforces 10% threshold for companies and partnerships, 10% for trusts, and Senior Managing Official fallback.
- **Section 41–42 (Politically Exposed Persons):** Mandates Enhanced Due Diligence (EDD) and Senior Management approval; prohibits automated exclusion.
- **Section 58 (Maintenance of Records):** Enforces 5-year retention post-account closure/relationship termination.

---

## 3. Official Gazette Notifications & Commencement Orders

### 3.1 Digital Personal Data Protection Act, 2023: Gazette Notification `G.S.R. 843(E)`
- **Issuing Authority:** Ministry of Electronics and Information Technology (MeitY).
- **Date of Publication:** 13 November 2025.
- **Statutory Authority:** Section 1(2) of the DPDP Act, 2023.
- **Phased Commencement Schedule:**
  1. *Clause (a) (13 Nov 2025):* Sections 1, 2, 18–26, 40, 42, 43 in force.
  2. *Clause (b) (13 Nov 2026 - 1 Year Post-Publication):* Section 6(9) (Consent Withdrawal) and Section 27(1)(d) (DPBI Undertaking Powers) in force.
  3. *Clause (c) (13 May 2027 - 18 Months Post-Publication):* Sections 3–5, 6(1)-(8), 7–17, 27-39, 41, 44 and Schedule scheduled for commencement.

### 3.2 Prevention of Money-Laundering (Maintenance of Records) Amendment Rules, 2023
- **Issuing Authority:** Department of Revenue, Ministry of Finance.
- **Gazette Notification:** `G.S.R. 163(E)` dated 7 March 2023.
- **Statutory Impact:** Lowered the controlling ownership threshold for corporate beneficial ownership under Rule 9(3)(a) from 25% to **more than 10%**, and under Rule 9(3)(b) for partnerships from 15% to **more than 10%**.

---

## 4. International Sanctions & Screening Standards

1. **UN Security Council Resolution 1267/1989/2253 Committee:** ISIL (Da'esh) & Al-Qaida Sanctions List (`https://www.un.org/securitycouncil/sanctions/1267/aq_sanctions_list`).
2. **UN Security Council Resolution 1988 Committee:** Taliban Sanctions List (`https://www.un.org/securitycouncil/sanctions/1988/materials`).
3. **UN Security Council Resolution 1718 Committee:** DPRK Sanctions List (`https://www.un.org/securitycouncil/sanctions/1718/materials`).
4. **FATF Recommendations 6, 7 & 12:** Targeted financial sanctions related to terrorism and proliferation; standards for Politically Exposed Persons (PEPs).
