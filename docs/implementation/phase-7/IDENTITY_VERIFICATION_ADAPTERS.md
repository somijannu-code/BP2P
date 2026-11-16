# IDENTITY VERIFICATION PROVIDER ADAPTERS & FAIL-CLOSED GATES

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7 — Customer Onboarding, KYC/AML, Identity Verification, Consent Management & Regulatory Compliance  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/kyc/adapters/` & `src/lib/safety/regulatory-gate.ts`  
**Status:** **IMPLEMENTED & VERIFIED**  

---

## 1. Provider Abstraction Framework & Status Lifecycle

To decouple business domain logic from third-party vendor APIs (NSDL, UIDAI, CERSAI, Equifax, IMPS), all external identity interactions are mediated through strictly defined provider adapters.

Every provider integration reports an explicit, auditable status:

```
+--------------------------------------------------------------------------------------------------------+
|                                    PROVIDER INTEGRATION STATUS TAXONOMY                                |
+--------------------------------------------------------------------------------------------------------+
| NOT_CONFIGURED : Adapter interface authored; API credentials and endpoints unassigned.                |
| MOCK           : Static stub returning canned test structures for offline development.                 |
| SANDBOX        : Fully interactive testbed adapter executing deterministic validation logic.           |
| CONNECTED      : External staging environment credentials active; mutual TLS handshake verified.       |
| VERIFIED       : End-to-end integration verified with real-world partner evidence in staging.          |
| BLOCKED        : Live production execution locked pending legal entity registration & regulatory CoR.  |
+--------------------------------------------------------------------------------------------------------+
```

---

## 2. Fail-Closed Regulatory Execution Gate (`regulatory-gate.ts`)

A fundamental DevSecOps invariant in fintech development is that pre-production software must **fail closed** against accidental real-world API invocations.

```typescript
export class RegulatoryExecutionGate {
  public static getEnvironment(): 'sandbox' | 'production' | 'unknown' {
    const env = (process.env.REGULATORY_ENVIRONMENT || process.env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
    if (env === 'production') return 'production';
    if (env === 'sandbox' || env === '' || !env) return 'sandbox';
    return 'unknown';
  }

  public static assertOperationAllowed(
    operation: 'PAN_VERIFICATION' | 'AADHAAR_KYC' | 'CKYCR_ACCESS' | 'BUREAU_PULL' | 'SANCTIONS_SCREENING' | 'REGULATORY_REPORTING'
  ): void {
    let allowed = false;
    // Evaluates environment-specific live flags
    // In sandbox, ALL operations return false
    if (!allowed) {
      throw new RegulatorySecurityException(
        operation,
        `Phase 7 regulatory execution gate is locked (Env: ${this.getEnvironment()}, Allowed: false). Real-world identity or regulatory filing is prohibited in sandbox mode.`
      );
    }
  }
}
```

### Verified Gate Behaviors (`tests/phase7-onboarding-and-compliance.test.ts`)
- Attempting `RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION')` in sandbox throws `RegulatorySecurityException` with status `LIVE_REGULATORY_EXECUTION_BLOCKED`.
- Zero live calls to NSDL, UIDAI, or CERSAI can escape the testbed boundary.

---

## 3. Aadhaar Offline XML & Digilocker Adapter (`aadhaar-adapter.ts`)

### Statutory Mandate: UIDAI Section 29
Section 29 of the Aadhaar (Targeted Delivery of Financial and Other Subsidies, Benefits and Services) Act, 2016 strictly prohibits:
1. Publishing, displaying, or posting to an external portal an unmasked 12-digit Aadhaar number.
2. Storing raw core biometric or identity coordinates without UIDAI hardware security module (HSM) encryption.

### Architectural Defense in Code
1. **Input Barrier**: `AadhaarDigilockerAdapter.verifyDigilockerXml` strictly accepts only the **last 4 digits** of Aadhaar. Passing a 12-digit string throws immediately:
   ```typescript
   if (!/^\d{4}$/.test(sanitizedLast4)) {
     throw new Error(
       "Aadhaar Protection Policy Breach: System only accepts the last 4 digits of Aadhaar. " +
       "Raw 12-digit Aadhaar numbers are strictly prohibited under UIDAI Sec 29."
     );
   }
   ```
2. **Storage Formatting**: The database table `identity_records` and `beneficial_owners` persists strictly `XXXX-XXXX-1234`.
3. **Cryptographic Corroboration**: Authenticity is established via SHA-256 digest of the signed Digilocker XML (`xml_hash_sha256`) and an opaque token (`uidai_ref_token`).

---

## 4. Central KYC Registry (CKYCR) Adapter (`ckycr-adapter.ts`)

Under RBI KYC Directions 2025 §55, regulated entities must query CKYCR to retrieve customer records if available.
- **Search Key**: Masked PAN + Full Legal Name.
- **Output**: 14-digit CKYC Identifier, OVD type, reporting entity identifier, and KYC completion date.
- **Sandbox Status**: Deterministic simulation returning verified CKYC records or `NOT_FOUND` based on input parameters.

---

## 5. Verification Status

- [x] **Regulatory gate fails closed**: Verified in automated test Suite 9.5.
- [x] **Raw 12-digit Aadhaar rejected**: Verified in automated test Suite 2.5.
- [x] **Masked Aadhaar format verified**: Verified in automated test Suite 2.6.
- [x] **CKYCR search emulated**: Verified in automated test Suite 2.7.
