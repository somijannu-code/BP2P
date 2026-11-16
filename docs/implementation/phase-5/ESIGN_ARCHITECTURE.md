# Digital Loan Agreements & eSign Architecture

**Target Provider:** NeSL (National E-Governance Services Ltd) / Aadhaar OTP eSign  
**Statutory Framework:** Information Technology Act, 2000 (Section 10A - Validity of contracts formed through electronic means)  
**Regulatory Directives:** RBI Digital Lending Guidelines (DLG), 2022 §4 (Key Fact Statement & Contract Execution)  
**Implementation Modules:** `src/lib/esign/types.ts`, `src/lib/esign/agreement.ts`, `src/lib/esign/sandbox-provider.ts`  

---

## 1. Statutory Compliance & Legal Framework

Under Section 10A of the Information Technology Act, 2000, digital contracts formed and signed electronically are fully valid and enforceable in courts of law in India.

In peer-to-peer lending:
- Every loan agreement is executed directly between the borrower and the co-funding lenders (facilitated by the platform as an intermediary).
- The contract must explicitly incorporate the Key Fact Statement (KFS) including Annual Percentage Rate (APR), recovery mechanisms, and grievance redressal channels.
- Digital execution is completed via Aadhaar eSign (UIDAI electronic signature service) or NeSL digital documentation service.

---

## 2. eSign State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> GENERATED: Loan Approved & KFS Compiled
    GENERATED --> SENT_FOR_SIGNATURE: eSign Session Created (Signing URL Issued)
    SENT_FOR_SIGNATURE --> FULLY_SIGNED: Aadhaar OTP / NeSL Webhook Verified
    SENT_FOR_SIGNATURE --> REJECTED: Signer Declined Contract
    SENT_FOR_SIGNATURE --> EXPIRED: 24-Hour Signing TTL Elapsed
    FULLY_SIGNED --> [*]: Ready for Escrow Disbursal
```

---

## 3. Provider Contract (`IESignProvider`)

```typescript
export interface IESignProvider {
  createSigningRequest(request: SigningRequest): Promise<SigningResult>;
  verifyWebhookEvent(payload: string, signature: string, timestamp: string): Promise<boolean>;
  processWebhookCallback(payload: any): Promise<{ agreementUuid: string; status: AgreementStatus; signedHash?: string }>;
  getSigningStatus(providerReference: string): Promise<SigningResult>;
}
```

### Security & Integrity Controls:
1. **SHA-256 Document Hashing:** The compiled contract payload is hashed using SHA-256 before signing. The resulting 64-character hexadecimal digest is recorded in `loan_agreements.document_hash`.
2. **Signed Document Digest:** Upon signature completion, the provider returns the signed document hash (`signed_document_hash`), ensuring complete tamper-evident auditability.
3. **Webhook HMAC Signatures:** Callbacks must pass cryptographic HMAC-SHA256 signature verification with a shared secret.
4. **Timestamp Drift Tolerance:** Callbacks with timestamps drifting more than 5 minutes ($300\text{ seconds}$) from server clock are rejected to eliminate replay attacks.
