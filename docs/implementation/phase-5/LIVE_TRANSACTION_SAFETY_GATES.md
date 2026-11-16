# Central Financial Execution Gate & Live-Money Safety Policy

**Module:** `src/lib/safety/execution-gate.ts`  
**Test Suite:** `tests/safety/execution-gate.test.ts` (18 passed assertions)  
**Security Standard:** Strict Fail-Closed Live Money Protection  

---

## 1. Safety Objectives & Authority

In accordance with institutional risk management standards and the strict development requirements of Phase 5, the platform enforces an immutable, fail-closed security perimeter preventing unintentional live monetary transactions.

### Core Policies:
1. **Default Fail-Closed:** If any security environment variable is missing, undefined, malformed, or recognized as invalid, all financial operations are immediately blocked with a `FinancialSecurityException`.
2. **Explicit Whitelisting:** Live execution is only permitted when:
   - `FINANCIAL_ENVIRONMENT === 'production'`
   - AND the specific subsystem gate (e.g., `LIVE_ESCROW_ENABLED`, `LIVE_DISBURSEMENT_ENABLED`, `LIVE_COLLECTIONS_ENABLED`) is explicitly set to the exact string `'true'`.
3. **Sandbox Immunity:** In `sandbox` mode (`FINANCIAL_ENVIRONMENT === 'sandbox'`), simulated operations are safely executed against internal in-memory and database mocks without attempting external provider API requests.

---

## 2. Safety Gate Configuration Matrix

| Subsystem Flag | Phase 5 Default | Allowed Values | Failure Consequence |
| :--- | :--- | :--- | :--- |
| `FINANCIAL_ENVIRONMENT` | `sandbox` | `sandbox` \| `production` | Fail-closed lock (`sandbox`) |
| `LIVE_ESCROW_ENABLED` | `false` | `true` \| `false` | Throws `FinancialSecurityException` |
| `LIVE_DISBURSEMENT_ENABLED` | `false` | `true` \| `false` | Throws `FinancialSecurityException` |
| `LIVE_COLLECTIONS_ENABLED` | `false` | `true` \| `false` | Throws `FinancialSecurityException` |
| `LIVE_ESIGN_ENABLED` | `false` | `true` \| `false` | Throws `FinancialSecurityException` |
| `LIVE_FINERACT_POSTING_ENABLED` | `false` | `true` \| `false` | Throws `FinancialSecurityException` |
| `ALLOW_SYNTHETIC_FINANCIAL_DATA`| `true` | `true` \| `false` | Rejects non-synthetic records |

---

## 3. Exception Semantics

When a live execution is attempted while the gate is locked, the engine throws an immutable `FinancialSecurityException`:

```typescript
export class FinancialSecurityException extends Error {
  public readonly code: string = 'LIVE_FINANCIAL_EXECUTION_BLOCKED';
  public readonly attemptedOperation: FinancialOperation;
  public readonly timestamp: string;

  constructor(operation: FinancialOperation, reason: string) {
    super(`[FINANCIAL_SECURITY_GATE_BREACH] Live operation '${operation}' strictly blocked: ${reason}. Live financial execution is prohibited.`);
    this.name = 'FinancialSecurityException';
    this.attemptedOperation = operation;
    this.timestamp = new Date().toISOString();
  }
}
```

---

## 4. Empirical Verification & Test Evidence

The safety gate is exhaustively validated in `tests/safety/execution-gate.test.ts`:
- **Default Lockout:** 7 assertions proving all 5 operations default to locked when environment variables are unset.
- **Assertion Mechanics:** Proves all 5 operations throw `FinancialSecurityException` with exact error codes.
- **Tampered Values:** Proves values such as `'1'`, `'yes'`, `'TRUE'`, and whitespace strings fail closed to `false`.
- **Production Assertion:** Proves that even in `production`, having a subsystem set to `false` throws a blocking exception.
- **Result:** **18 passed, 0 failed (100% compliance).**
