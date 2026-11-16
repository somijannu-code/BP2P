# Security Review, RBAC & PII Masking
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)

---

## 1. Role-Based Access Control (RBAC) Matrix

| Endpoint / Operation | Borrower | Lender | Operations / Admin | Automated System |
| :--- | :---: | :---: | :---: | :---: |
| Create / Edit Application Draft | ALLOW (Own) | DENY | DENY | DENY |
| Submit Application | ALLOW (Own) | DENY | DENY | DENY |
| Trigger Underwriting | DENY | DENY | ALLOW | ALLOW |
| Operations Maker-Checker Resolution | DENY | DENY | ALLOW | DENY |
| Publish / Pause Marketplace Listing | DENY | DENY | ALLOW | DENY |
| Browse Marketplace Listings | DENY | ALLOW | ALLOW | ALLOW |
| Investment Preview | DENY | ALLOW | ALLOW | DENY |
| Affirmative Consent Commitment | DENY | ALLOW | DENY | DENY |

---

## 2. Privacy & PII Protection Standards

### 2.1 UIDAI Section 29 Aadhaar Compliance
- **Rule:** Full 12-digit Aadhaar numbers must NEVER be collected, transmitted in unmasked form, or stored in any database table.
- **Implementation:** Only last 4 digits (`aadhaarLast4`) or 16-digit Virtual ID (VID) are permitted. Schema contains zero raw Aadhaar fields.

### 2.2 Marketplace Anonymization (Anti-Harassment Invariant)
- **Rule:** Under RBI NBFC-P2P Directions, lenders must not know the personal identity, residence address, or contact coordinates of borrowers to prevent extra-judicial harassment or coercive collections.
- **Implementation:** Listings expose only `anonymized_borrower_code` (`BL-XXXX`), risk grade, employment sector, and city tier. All real personal data is strictly stripped at the API serialization boundary.

### 2.3 Horizontal & Vertical Privilege Protection
- Applications and drafts can only be modified by the owning `borrowerId`.
- Lender commitments can only allocate float belonging to the authenticated `lenderId`.
