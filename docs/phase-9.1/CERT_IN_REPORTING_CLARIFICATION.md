# CERT-In Incident Reporting Protocol Clarification
## Operational Preparedness Blueprint vs. Historical Filing Status

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Parent Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Remediation Phase:** Phase 9.1 — Regulatory Accuracy & Final Evidence Corrections  
**Date:** 2026-11-17T13:31:00+05:30  
**Statutory Authority:** CERT-In Cyber Security Directions (No. 20(3)/2022-CERT-In, dated 28 April 2022) issued under Section 70B of the Information Technology Act, 2000.  
**Target Subject:** Release Blocker `RB-15` (CERT-In Incident Response SLA Protocol) & Incident Response Plan  

---

## 1. Statutory Context & Legal Obligation

Under Section 70B of the **Information Technology Act, 2000** and the **CERT-In Cyber Security Directions of 28 April 2022**:
- Any service provider, intermediary, data center, body corporate, or NBFC operating digital financial infrastructure in India is legally mandated to report specified cybersecurity incidents to CERT-In within **6 hours** of noticing the incident or being brought to notice of such incident.
- Reportable incident types (Annexure I) include targeted intrusion, compromise of critical systems, unauthorized access to databases, ransomware attacks, identity theft or breach of customer financial records, and denial-of-service attacks.
- Non-compliance with the 6-hour reporting mandate carries statutory penalties under Section 70B(7) of the IT Act.

---

## 2. Platform Documentation in Phase 9

In Phase 9, an operational Incident Response Plan was codified in `docs/phase-9/INCIDENT_RESPONSE_PLAN.md`. 
Section 3 of that document established the end-to-end operational protocol:
1. **6-Hour Escalation SLA:** Dedicated timeline dividing the 6-hour window into triage (0-15m), technical containment (15m-1h), incident payload drafting (1h-3h), CISO executive sign-off (3h-4h), and transmission to CERT-In (within 6 hours).
2. **Authorized Reporting Channels:** Designated transmission via secure email (`incident@cert-in.org.in`) and 24x7 phone reporting (`1800-11-4949`).
3. **Structured Incident Payload:** Standardized reporting format capturing timestamps (IST), affected hostnames, IP addresses, attack vectors, impacted customer counts, and remedial actions taken.
4. **RBI Notification Alignment:** Concurrent 24-hour notification protocol to the RBI Department of Supervision as required by the RBI Cyber Security Framework.

---

## 3. Explicit Operational Clarification

To prevent any regulatory misinterpretation during independent audits, the operational reality of this protocol is confirmed:

```
+----------------------------------------------------------------------------------------------------+
|                               CERT-IN REPORTING REALITY MATRIX                                     |
+-------------------------------------------------+--------------------------------------------------+
| What This Protocol Represents                   | What This Protocol Does NOT Represent            |
+-------------------------------------------------+--------------------------------------------------+
| • A verified operational blueprint and          | • NOT an actual incident report filed with       |
|   procedural runbook for production operations. |   CERT-In.                                       |
| • A codified 6-hour escalation SLA for SecOps   | • NOT an admission or indication that any cyber  |
|   and Incident Response teams.                  |   breach, intrusion, or data leak has occurred.  |
| • Alignment with IT Act Section 70B mandates.   | • NOT a substitute for formal registration of    |
| • Prerequisite for resolving Blocker RB-15.     |   a 24x7 Point of Contact (PoC) with CERT-In.    |
+-------------------------------------------------+--------------------------------------------------+
```

### Key Clarification Statements:
1. **Zero Incidents:** The platform currently runs in a secure, local development sandbox. Zero security breaches, unauthorized intrusions, data exfiltration events, or cyber incidents have occurred.
2. **Zero Historical Reports Filed:** LenDenClub has not filed any incident report with CERT-In or the Reserve Bank of India in connection with this codebase or sandbox deployment.
3. **Simulated Governance Architecture:** The protocol exists as an architectural and governance safeguard to ensure that when the platform transitions to commercial production, operational teams are legally and procedurally equipped to execute the mandatory 6-hour reporting without delay.

---

## 4. Current Status of Release Blocker RB-15

In `PRODUCTION_RELEASE_BLOCKERS.md`:

| Field | Detail |
| :--- | :--- |
| **Blocker ID** | `RB-15` |
| **Description** | CERT-In Incident Response SLA Protocol |
| **Statutory Authority** | CERT-In Cyber Security Directions (28 April 2022 §70B IT Act 2000) |
| **Responsible Role** | Incident Commander & CISO |
| **Required Pre-Production Evidence** | 1. Formal registration of LenDenClub 24x7 Point of Contact (PoC) with CERT-In.<br>2. Documented completion of a simulated 6-hour tabletop incident drill signed by CISO. |
| **Current Status** | **`PENDING`** |
| **Production Blocking?** | **YES** |
| **Waiver Permitted?** | NO |

---

## 5. Audit Conclusion

The CERT-In 6-hour reporting workflow documented in `docs/phase-9/INCIDENT_RESPONSE_PLAN.md` is an **operational preparedness protocol and regulatory runbook**. 
No real incident has occurred, no live filing has been submitted, and full clearance of `RB-15` remains pending production PoC registration and a signed tabletop exercise.
