# DPDP Section 6 Corrected Legal Mapping

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Statutory Source:** Digital Personal Data Protection Act, 2023 (Act 22 of 2023)  
**Executive Notification:** Ministry of Electronics and Information Technology (MeitY) Gazette Notification G.S.R. 843(E) dated 13 November 2025  
**Audit Milestone:** Phase 7.2.2  
**Date of Ratification:** 16 November 2026  

---

## 1. Statutory Context & Legal Provisions Analysis

Sub-section (2) of Section 1 of the DPDP Act, 2023 empowers the Central Government to appoint different dates for different provisions of the Act coming into force. Pursuant to this authority, MeitY issued Gazette Notification **G.S.R. 843(E)** on 13 November 2025 establishing a three-tier phased commencement schedule.

A detailed analysis of Section 6 of the DPDP Act reveals two distinct regulatory frameworks embedded within the same section:

| Section & Sub-Section | Statutory Subject Matter | Gazette Clause | Commencement Date | Legal Enforceability Status (as of 16 Nov 2026) |
|---|---|---|---|---|
| **Section 6(9)** | Registration and operational conditions of **Consent Managers** with the Data Protection Board of India (DPBI) | **Clause (b)** | **13 November 2026** (1 Year post-publication) | **`IN_FORCE`** (Legally enforceable against Consent Managers) |
| **Section 6(4)** | Right of Data Principal to **withdraw consent** with ease comparable to giving consent | **Clause (c)** | **13 May 2027** (18 Months post-publication) | **`FUTURE_COMMENCEMENT`** (Statutory right not yet in force) |
| **Section 6(5)** | Legal consequences: Withdrawal does not affect legality of processing prior to withdrawal | **Clause (c)** | **13 May 2027** (18 Months post-publication) | **`FUTURE_COMMENCEMENT`** |
| **Section 6(6)** | Duty of Data Fiduciary to **cease processing** and ensure data processors cease processing | **Clause (c)** | **13 May 2027** (18 Months post-publication) | **`FUTURE_COMMENCEMENT`** |
| **Sections 6(1)–(3), 6(7)–(8), 6(10)** | General consent validity, notice unbundling, and technical consent interoperability | **Clause (c)** | **13 May 2027** (18 Months post-publication) | **`FUTURE_COMMENCEMENT`** |

---

## 2. Text of Statutory Provisions

### 2.1 Section 6(9): Registration of Consent Managers (In Force 13 Nov 2026)
> *"Every Consent Manager shall be registered with the Board in such manner and subject to such technical, operational, financial and other conditions as may be prescribed."*

**Analysis:**
- Section 6(9) is exclusively an institutional and regulatory mandate directed at **Consent Managers** (entities registered with the DPBI to manage consent on behalf of Data Principals).
- It does **not** grant the Data Principal the substantive right to withdraw consent from a Data Fiduciary.
- It was brought into force early (13 November 2026 under Clause (b)) to allow Consent Managers to seek registration and establish interoperability before the primary fiduciary obligations commence.

### 2.2 Section 6(4): The Right of Withdrawal (Commencing 13 May 2027)
> *"The Data Principal shall have the right to withdraw her consent at any time, with the ease of doing so being comparable to the ease with which such consent was given."*

### 2.3 Section 6(5): Pre-Withdrawal Legality (Commencing 13 May 2027)
> *"The withdrawal of consent shall not affect the legality of processing of the personal data based on consent before its withdrawal."*

### 2.4 Section 6(6): Cessation and Processor Propagation (Commencing 13 May 2027)
> *"Where a Data Principal withdraws her consent to the processing of any personal data under sub-section (4), the Data Fiduciary shall, within a reasonable time, cease and cause its Data Processors to cease processing the personal data, unless such processing is required or authorised under the provisions of this Act or any other law for the time being in force."*

---

## 3. Platform Legal Position: Proactive Internal Privacy Control

Because Sections 6(4), 6(5), and 6(6) are scheduled for statutory commencement on **13 May 2027**, a Data Fiduciary is not currently under a live statutory command to provide DPDP Section 6(4) withdrawal in November 2026.

However, the LenDenClub platform has deliberately adopted consent withdrawal as an **internal privacy control (`INTERNAL_PRIVACY_CONTROL`)**:
1. **Substantive Behavior:** The platform provides self-service withdrawal for optional consent-based processing (`MARKETING_OPT_IN`) with ease comparable to giving consent (one-click portal action).
2. **Pre-Withdrawal Legality:** Data processed prior to withdrawal remains lawful under Section 6(5) and IT Act SPDI Rules 2011.
3. **Cessation & Outbox Propagation:** Upon withdrawal, `isConsentActive` immediately returns `false`, suppressing communications, and a durable event is published to `transactional_outbox` to propagate cessation to downstream microservices and processors.
4. **Accurate Legal Characterization:** The platform's API responses, audit logs, and UI disclosures explicitly state that withdrawal operates under platform internal privacy controls (proactively anticipating DPDP Section 6(4)), avoiding false claims of compliance with a provision not yet in force.

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Data Principal (Borrower/Lender)
    participant UI as Platform DSAR Portal
    participant CMS as ConsentManagementService
    participant DB as PostgreSQL (customer_consent_records)
    participant Outbox as transactional_outbox
    participant Downstream as Notification & Email Services

    Customer->>UI: Request Withdrawal for MARKETING_OPT_IN
    UI->>CMS: withdrawConsent(participantId, 'MARKETING_OPT_IN')
    CMS->>DB: Check purpose_code & legal_basis
    Note over CMS,DB: processing_legal_basis = 'CONSENT_BASED'<br/>withdrawal_behavior = 'ALLOW_SELF_SERVICE'
    CMS->>DB: UPDATE status='WITHDRAWN', withdrawn_at=NOW()
    CMS->>Outbox: INSERT CONSENT_WITHDRAWN (notes: 'INTERNAL_PRIVACY_CONTROL')
    CMS-->>UI: 200 OK: "Consent withdrawn under platform internal privacy controls (anticipating DPDP §6(4))"
    UI-->>Customer: Withdrawal Confirmation Displayed
    Downstream->>CMS: isConsentActive(participantId, 'MARKETING_OPT_IN')
    CMS-->>Downstream: false (Processing Suppressed)
```

---

## 4. Statutory Exemption Analysis: Section 6(6) Carve-Out

The closing phrase of Section 6(6) provides a critical statutory carve-out:
> *"...unless such processing is required or authorised under the provisions of this Act or any other law for the time being in force."*

This confirms the core architecture implemented in Phase 7.2.2:
- When processing is required by law (e.g. KYC collection under PMLA Section 12 or RBI KYC Directions Section 16), it falls squarely within the statutory exception.
- Personal data processing mandated by independent statute cannot be unilaterally halted by a Data Principal under the guise of consent withdrawal.
