# Security Architecture & Defense-in-Depth Specification

**Document Reference:** `docs/architecture/phase-2/SECURITY_ARCHITECTURE.md`  
**Classification:** Enterprise Cyber Security, Cryptography & Threat Modeling  
**Governing Standard:** RBI Master Direction on IT Governance (2023), DPDP Act 2023, Aadhaar Act Sec 29, OWASP ASVS Level 3  
**Design Mandate:** Zero-Trust Perimeter; Envelope Encryption; Strict India Data Sovereignty; Complete Audit Immutability

---

## 1. Defense-in-Depth Architecture Layers

The platform protects financial transactions and sensitive identity data across six concentric security layers:

```mermaid
flowchart TD
    subgraph "Layer 1: Edge & Perimeter Defense"
        Edge["Cloudflare Enterprise WAF<br/>TLS 1.3 Strict, DDoS Mitigation, Geo-IP Fencing (India Only for Admin)"]
    end

    subgraph "Layer 2: Network & Ingress Security"
        VPC["AWS VPC (Mumbai ap-south-1)<br/>Private Subnets, Zero Public Database IP, Security Groups, ALB"]
    end

    subgraph "Layer 3: Gateway & API Security"
        GW["P2P Gateway<br/>JOSE/JWT Asymmetric Verification, Redis Token Bucket Rate Limiting, Zod Schema Validation"]
    end

    subgraph "Layer 4: Application & Business Logic Security"
        App["Business Services<br/>RBAC/ABAC Enforcement, Strict Maker-Checker Dual-Key Authorization, Zero PII Leakage"]
    end

    subgraph "Layer 5: Data & Cryptographic Security"
        Crypto["Persistence Layer<br/>AES-256-GCM Envelope Encryption (KMS), Blind Index Hashing, Aadhaar Masking"]
    end

    subgraph "Layer 6: Security Governance & Monitoring"
        Ops["Security Operations<br/>Centralized WORM SIEM, OpenTelemetry, CERT-In Incident Response, Bi-Annual VAPT"]
    end

    Edge --> VPC
    VPC --> GW
    GW --> App
    App --> Crypto
    Crypto --> Ops
```

---

## 2. Cryptographic Architecture & Key Management

### 2.1 Envelope Encryption for Sensitive PII
Sensitive financial personal data (PAN, Bank Account Numbers, Income Documents) is encrypted using **Two-Tier Envelope Encryption**:

```mermaid
flowchart LR
    KMS["AWS KMS / Vault (India)<br/>Key Encryption Key (KEK)"] -->|Generate & Wrap| DEK["Data Encryption Key (DEK)<br/>Unique per Customer Record"]
    DEK -->|AES-256-GCM Encrypt| Plaintext["Plaintext PAN / Bank Account"]
    Plaintext --> Ciphertext["Encrypted Ciphertext + Auth Tag"]
    Ciphertext --> DB["PostgreSQL Database"]
    DEK -->|Store Encrypted DEK| DB
```

### 2.2 Blind Indexing for High-Performance Querying
To query encrypted fields (such as searching if a PAN is already registered) without decrypting every database row:
$$\text{BlindIndex} = \text{HMAC-SHA256}(\text{NormalizedPAN}, \text{SecretSalt})$$
- The `pan_blind_index` column is indexed with a `UNIQUE` B-Tree index in PostgreSQL.
- The platform queries `WHERE pan_blind_index = ?` achieving sub-millisecond lookup times while keeping the actual PAN ciphertext fully encrypted.

---

## 3. Identity, Authentication & Session Security

1. **Asymmetric Token Architecture:**
   - Auth tokens are signed using private asymmetric keys (RS256 or Ed25519) stored in secure hardware security modules (HSM).
   - Downstream micro-services verify signatures using cached public keys (`/.well-known/jwks.json`) with zero database round-trips.
2. **Session Security Invariants:**
   - Access tokens have a strict **15-minute expiration**.
   - Refresh tokens are bound to device fingerprints, stored in secure `HttpOnly`, `SameSite=Strict` cookies, and rotated on every issuance.
   - Any password change or suspicious IP shift immediately revokes all active refresh tokens in Redis.

---

## 4. Internal Microservice Communication Security (mTLS)

Communication between the P2P Orchestration Gateway, Apache Fineract, and Background Workers executes within a private AWS VPC and is secured via **Mutual TLS (mTLS)**:
- Every container possesses a cryptographically verified X.509 certificate issued by an internal private Certificate Authority (AWS Private CA).
- Traffic is mutually authenticated: the client verifies the server certificate, and the server verifies the client certificate before establishing the TLS 1.3 socket.
- Plaintext HTTP communication is strictly blocked at the infrastructure level.

---

## 5. Vulnerability Management & Incident Response Protocol

1. **Continuous SAST & Secret Scanning:**
   - Pre-commit Git hooks and GitHub Actions CI execute automated code scanning to detect hardcoded secrets, SQL injection vectors, or unmasked Aadhaar patterns.
2. **Bi-Annual Third-Party VAPT:**
   - An independent, CERT-In empaneled security auditing firm conducts black-box and white-box Vulnerability Assessment and Penetration Testing (VAPT) every six months.
3. **Mandatory CERT-In & DPDP Incident Reporting:**
   - Under the CERT-In Cyber Security Directions of April 28, 2022, any confirmed cybersecurity incident (e.g., unauthorized access, ransomware, data leak) must be formally reported to CERT-In within **6 hours** of detection.
   - Under the DPDP Act 2023, data breaches must be notified to the Data Protection Board of India and affected Data Principals without undue delay.
