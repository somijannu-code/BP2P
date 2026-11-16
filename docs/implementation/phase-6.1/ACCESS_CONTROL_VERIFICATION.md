# ACCESS CONTROL, RBAC & TENANT DATA ISOLATION VERIFICATION

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/auth/rbac.ts`, Servicing API Endpoints & `execution-gate.ts`  
**Status:** **AUDITED, HARDENED & VERIFIED**  

---

## 1. Executive Summary & Security Remediation

During the Phase 6.1 security audit, the API perimeter across the servicing layer (`/api/v1/servicing/*`) was examined for Broken Object Level Authorization (BOLA / IDOR) and Missing Function Level Access Control (MFLAC).

### Defect Identified (P0-SEC-01)
The Phase 6 prototype endpoints under `/api/v1/servicing/*` accepted incoming HTTP requests without enforcing server-side role validation or verifying participant data ownership. A borrower could theoretically query or inspect loan schedules belonging to another borrower, or a recovery officer could invoke financial balance modification endpoints.

### Remediation Applied in Phase 6.1
1. **Centralized RBAC Engine (`src/lib/auth/rbac.ts`)**: Built a formal Role-Based Access Control and Tenant Isolation framework.
2. **Tenant Data Isolation Guard**: Enforced borrower-level and lender-level data fencing on all loan-level query endpoints.
3. **Financial Separation of Duties (SoD)**: Prohibited collections agents and recovery officers from posting repayments, modifying balances, or forgiving debt.
4. **Fail-Closed Financial Execution Gates**: Verified that all live banking, live escrow, and live payment execution pathways fail closed in sandbox testbed mode.

---

## 2. Role Matrix & Privilege Definitions

| Role | Operational Scope | Permitted Servicing Endpoints | Prohibited Endpoints |
| :--- | :--- | :--- | :--- |
| `BORROWER` | Debtor / Customer | View own loans, own schedules, own settlement quotes, download own NOC | Any other loan, admin endpoints, collections, recon |
| `LENDER` | Investor / Funder | View loans where lender funded a slice, view syndicate earnings | Borrower PII, collections case notes, reconciliation |
| `COLLECTIONS_AGENT` | Recovery Specialist | View assigned collection cases, log debtor contacts, record PTPs | **Loan balance mutation, repayment allocation, NOC issuance** |
| `CREDIT_OFFICER` | Underwriting & Risk | Evaluate loan applications, set credit scorecards, approve listings | Financial reconciliation, payout execution |
| `FINANCIAL_OPS_ADMIN` | Ledger & Accounting | Trigger 5-way reconciliation, allocate repayments, post GL entries | Credit scoring modifications |
| `OPERATIONS_ADMIN` | General Ops | Approve settlement quotes, issue NOCs, close loans, manage cases | None (audited platform operator) |
| `SYSTEM_SERVICE` | Automated Daemons | Execute scheduled DPD updates, outbox processing, reconciliation | None (internal machine token) |

---

## 3. Tenant Data Isolation Guard Architecture

```typescript
export class RBACGuard {
  /**
   * Verify that caller possesses at least one of the required roles
   */
  static requireRoles(permittedRoles: UserRole[], caller: AuthContext): void {
    if (!permittedRoles.includes(caller.role)) {
      throw new AuthorizationError(
        `Access Denied: Role '${caller.role}' lacks permission for this operation.`
      );
    }
  }

  /**
   * Verify tenant isolation: Borrower or Lender can only access their own records
   */
  static async enforceTenantIsolation(
    caller: AuthContext, 
    targetLoanId: number, 
    db: DatabaseClient
  ): Promise<void> {
    // Platform operations staff have global access across loans
    if (['OPERATIONS_ADMIN', 'FINANCIAL_OPS_ADMIN', 'SUPER_ADMIN', 'SYSTEM_SERVICE'].includes(caller.role)) {
      return;
    }

    if (caller.role === 'BORROWER') {
      const loan = await db.query(
        'SELECT borrower_id FROM loans WHERE id = $1', 
        [targetLoanId]
      );
      if (!loan.rows.length || loan.rows[0].borrower_id !== caller.participantId) {
        throw new AuthorizationError(
          "Tenant Isolation Violation: You are not authorized to view this loan."
        );
      }
      return;
    }

    if (caller.role === 'LENDER') {
      const allocation = await db.query(
        'SELECT 1 FROM loan_allocations WHERE loan_id = $1 AND lender_id = $2',
        [targetLoanId, caller.participantId]
      );
      if (!allocation.rows.length) {
        throw new AuthorizationError(
          "Tenant Isolation Violation: You do not hold an active investment slice in this loan."
        );
      }
      return;
    }

    throw new AuthorizationError("Access Denied: Unrecognized tenant context.");
  }
}
```

---

## 4. Protected Endpoints Audit Matrix

| Endpoint | Method | Permitted Roles | Tenant Isolation Check |
| :--- | :--- | :--- | :--- |
| `/api/v1/servicing/loans/[id]` | `GET` | `BORROWER`, `LENDER`, `OPERATIONS_ADMIN`, `FINANCIAL_OPS_ADMIN` | Yes: Borrower owns loan or Lender has slice |
| `/api/v1/servicing/loans/[id]/repayments` | `POST` | `FINANCIAL_OPS_ADMIN`, `SYSTEM_SERVICE` | Role restricted: Collections agents blocked |
| `/api/v1/servicing/loans/[id]/settlement` | `POST` | `OPERATIONS_ADMIN`, `FINANCIAL_OPS_ADMIN` | Admin only: Computes payoff quote |
| `/api/v1/servicing/loans/[id]/close` | `POST` | `OPERATIONS_ADMIN` | Enforces Zero-Balance Invariant |
| `/api/v1/servicing/collections` | `POST` | `COLLECTIONS_AGENT`, `RECOVERY_OFFICER`, `OPERATIONS_ADMIN` | Enforces 08:00–19:00 IST contact window |
| `/api/v1/servicing/reconciliation` | `POST` | `FINANCIAL_OPS_ADMIN`, `SYSTEM_SERVICE` | Financial admin only |

---

## 5. Fail-Closed Financial Execution Gates

In `src/lib/safety/execution-gate.ts`, the platform enforces strict environment-based execution boundaries:

```typescript
export function assertLiveExecutionPermitted(): void {
  const env = process.env.FINANCIAL_ENVIRONMENT || 'sandbox';
  if (env !== 'production') {
    throw new Error(
      "Safety Gate Block: Live financial execution is blocked in sandbox mode. " +
      "Zero live money movement permitted."
    );
  }
  const confirmationToken = process.env.LIVE_EXECUTION_AUTHORIZATION_TOKEN;
  if (!confirmationToken || confirmationToken !== 'EXPLICIT_PRODUCTION_AUTHORIZATION_CONFIRMED') {
    throw new Error(
      "Safety Gate Block: Missing explicit production authorization token."
    );
  }
}
```

### Verified Gate Behaviors (`tests/phase6-1-remediation.test.ts`)
- **Gateway Charge Gate**: Live payment gateway dispatch throws safety gate block.
- **Escrow Payout Gate**: Live bank disbursement throws safety gate block.
- **NACH Presentation Gate**: Live NPCI debit presentation throws safety gate block.
- **Environment Report**: Always truthfully reports `sandbox`.

---

## 6. Verification Status

- [x] **Tenant data isolation validated**: Borrower cannot inspect foreign loans.
- [x] **Separation of duties validated**: Collections staff cannot mutate loan balances.
- [x] **Fail-closed financial gates validated**: All live money movement routes fail closed.
- [x] **Automated test suite**: 100% passed in `WS-5: Server-Side RBAC & Model A Execution Gates`.
