# Trustee Escrow Provider Architecture

**Target Trustee:** ICICI Trusteeship Services Limited / ICICI Bank  
**Regulatory Basis:** RBI Master Directions - Non-Banking Financial Company - Peer to Peer Lending Platform (Reserve Bank) Directions, 2017 (Updated 2019), Section 9.  
**Implementation Modules:** `src/lib/escrow/types.ts`, `src/lib/escrow/sandbox-provider.ts`  

---

## 1. Statutory Mandate & Dual Escrow Principles

Under Section 9 of the RBI NBFC-P2P Directions, a peer-to-peer lending platform is strictly prohibited from holding customer funds on its own balance sheet. All funds must flow directly through a dual escrow mechanism maintained with an independent bank trustee.

### Dual Escrow Separation:
1. **Disbursement Escrow Account (`ESC_DISB_01`):**
   - Maintained exclusively for receiving funds from lenders for co-funding verified borrower loans.
   - Outflows permitted exclusively for:
     a) Disbursal to borrower verified bank accounts upon 100% funding and agreement execution.
     b) Refund to lender original accounts if a loan fails to complete funding or is cancelled.
2. **Collection Escrow Account (`ESC_COLL_01`):**
   - Maintained exclusively for receiving repayment EMIs from borrowers via automated eNACH/NACH debits.
   - Outflows permitted exclusively for:
     a) Distribution of realized principal and interest to respective co-funding lenders.
     b) Sweeping platform earned facilitation fee revenue to the platform corporate operational account.

---

## 2. Escrow Account Specifications

```
Disbursement Escrow Account:
├── Account Number: 999000111222
├── IFSC Code:      ICIC0000011
├── Account Type:   DISBURSEMENT
├── Trustee:        ICICI Trusteeship Services Limited
├── Bank:           ICICI Bank Limited
└── Currency:       INR (Indian Rupee)

Collection Escrow Account:
├── Account Number: 999000333444
├── IFSC Code:      ICIC0000011
├── Account Type:   COLLECTION
├── Trustee:        ICICI Trusteeship Services Limited
├── Bank:           ICICI Bank Limited
└── Currency:       INR (Indian Rupee)
```

---

## 3. Provider Adapter Contract (`IEscrowProvider`)

The platform interfaces with the trustee banking infrastructure via the strongly-typed `IEscrowProvider` contract:

```typescript
export interface IEscrowProvider {
  getAccountInfo(accountUuid: string): Promise<EscrowAccountInfo>;
  initiateTransfer(instruction: EscrowTransferInstruction): Promise<EscrowTransferResult>;
  getTransactionStatus(requestUuid: string): Promise<EscrowTransferResult>;
  fetchStatement(accountUuid: string, date: string): Promise<EscrowStatementLine[]>;
  reconcileDailyBatch(reconciliationDate: string): Promise<ReconciliationBatchSummary>;
}
```

### Safety & Idempotency Rules:
- Every transfer instruction requires an immutable `idempotencyKey`. If a duplicate request is received, the provider returns the cached result with identical UTR without initiating a secondary transfer.
- Prior to transfer dispatch, `FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER')` is verified.
