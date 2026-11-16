# C4 System Context Model Specification

**Document Reference:** `docs/architecture/phase-2/C4_SYSTEM_CONTEXT.md`  
**Classification:** Enterprise System Architecture (C4 Model – Level 1: System Context)  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** Clear Delineation of Actors, Regulated Boundaries & External Infrastructure  

---

## 1. System Context Overview

The Level 1 C4 System Context diagram illustrates the platform within its operating environment. It identifies human user personas, internal institutional operators, and external sovereign/commercial fintech systems interacting across defined trust boundaries.

---

## 2. C4 System Context Diagram

```mermaid
flowchart TD
    subgraph "Human Actors & Personas"
        Lender["Retail & Institutional Lender<br/>[Person]<br/>Discovers loans, approves allocations,<br/>monitors returns, declares exposure"]
        Borrower["Prime / Near-Prime Borrower<br/>[Person]<br/>Submits application, completes KYC,<br/>eSigns KFS/contract, repays EMI"]
        Employee["Internal Operations & Risk Team<br/>[Person]<br/>Credit Analysts, KYC Officers,<br/>Finance Checkers, Recovery Agents"]
        Auditor["Regulatory & Statutory Auditor<br/>[Person]<br/>RBI Inspectors, Statutory Auditors,<br/>Internal Compliance Officers"]
    end

    subgraph "The Core System Under Design"
        P2P_Platform["Indian P2P Lending Platform<br/>[Software System]<br/>Provides marketplace discovery, credit scoring,<br/>fractional micro-slicing, double-entry ledger,<br/>and escrow orchestration under RBI 2025 Rules"]
    end

    subgraph "External Sovereign & Banking Infrastructure"
        Trustee["Bank-Promoted Trustee System<br/>[External System]<br/>Maintains Escrow 1 (Lender) & Escrow 2 (Borrower);<br/>executes disbursements and investor payouts"]
        NPCI["NPCI Payment Rails<br/>[External System]<br/>Processes eNACH & UPI AutoPay 2.0<br/>automated monthly recurring EMI debits"]
        CIC["Credit Information Companies (CICs)<br/>[External System]<br/>CIBIL, Experian, CRIF High Mark, Equifax;<br/>provides scores and ingests monthly TUDF data"]
        Gov_ID["Government Identity Infrastructure<br/>[External System]<br/>Digilocker (Aadhaar eKYC) & NSDL (PAN)<br/>validates legal identity and tax status"]
        eSign_ESP["eSign Service Provider (ESP)<br/>[External System]<br/>Digio / Leegality;<br/>facilitates Aadhaar OTP electronic signing"]
        DLT_SMS["TRAI DLT SMS & Telephony<br/>[External System]<br/>Gupshup / Exotel;<br/>sends transactional OTPs & records ethical calls"]
        RBI_Portal["RBI Regulatory Portals (COSMOS / CMS)<br/>[External System]<br/>Receives quarterly SBR returns & escalations"]
    end

    Lender -->|Deposits funds, approves loans, views returns via HTTPS| P2P_Platform
    Borrower -->|Applies for loan, completes KYC, eSigns contract via HTTPS| P2P_Platform
    Employee -->|Underwriting, maker-checker disbursements, collections via HTTPS| P2P_Platform
    Auditor -->|Inspects immutable general ledger & audit trails via HTTPS| P2P_Platform

    P2P_Platform -->|Instructs disbursement & payouts via mTLS REST API| Trustee
    Trustee -->|Disburses funds to verified account| Borrower
    Trustee -->|Distributes realized returns to verified account| Lender
    Trustee -->|Transfers platform fee to operational account| P2P_Platform

    Borrower -->|Authorizes eNACH / UPI mandate| NPCI
    NPCI -->|Debits EMI on due date & credits Escrow 2| Trustee
    NPCI -->|Pushes settlement status webhooks| P2P_Platform

    P2P_Platform -->|Queries real-time credit reports & submits TUDF batches| CIC
    P2P_Platform -->|Authenticates applicant via OAuth 2.0 & verifies PAN| Gov_ID
    P2P_Platform -->|Dispatches multiparty loan pack for Aadhaar OTP eSign| eSign_ESP
    P2P_Platform -->|Sends transactional OTPs & records ethical collection calls| DLT_SMS
    P2P_Platform -->|Submits quarterly Base-Layer returns & COSMOS data| RBI_Portal
```

---

## 3. External System Responsibilities & Trust Boundaries

| External Entity | System Type | Regulatory Basis | Trust Boundary & Security Protocol | Primary Data Exchanged |
|:---|:---|:---|:---|:---|
| **Bank-Promoted Trustee** | Commercial Bank Trustee | Section 8, RBI Directions 2025 | **Dedicated mTLS / IPsec VPN**; zero debit authority for platform | Virtual account IDs, disbursement instructions, bank UTR references |
| **NPCI Rails (eNACH / UPI AutoPay)**| Clearing Corporation | Payment & Settlement Systems Act | **Signed REST / SFTP** via Sponsor Bank API | Recurring debit mandates, mandate presentation batches, bounce reason codes |
| **Credit Information Companies (CICs)**| Regulated Bureaus | CICRA 2005 & Master Directions 2025 | **Encrypted mTLS REST & SFTP** | Consumer credit history queries, monthly TUDF batch tradeline submissions |
| **Government Identity (Digilocker / NSDL)**| Sovereign / Statutory | Aadhaar Act & IT Act | **OAuth 2.0 + HMAC Signature** | Masked Aadhaar XML, legal name, DOB, address, PAN validity status |
| **eSign Service Provider (ESP)** | Licensed ESP (CDAC/NSDL) | IT Act 2000 (Section 10A) | **Server-to-Server API Key + RSA-SHA256** | Multiparty loan contract PDF, signer coordinates, Aadhaar OTP audit trails |
| **RBI Portals (COSMOS / CMS)** | Sovereign Regulator | Reserve Bank of India Act, 1934 | **Authenticated Web Portal / API Upload** | Quarterly Base Layer returns, leverage ratio, delinquency aging metrics |

---

## 4. Key Cross-Boundary Security Invariants

1. **No Outbound Plaintext PII:** Communication across external boundaries encrypts all payloads via TLS 1.3 in transit.
2. **Aadhaar Act Isolation:** The platform receives Aadhaar data strictly from Digilocker, instantly extracts name/address, masks the Aadhaar number to last 4 digits (`XXXX-XXXX-1234`), and discards the 12-digit number before writing to disk.
3. **Fiduciary Cash Boundary:** Under no circumstances do funds from the Trustee Escrow system enter or cross into the platform's operational infrastructure.
